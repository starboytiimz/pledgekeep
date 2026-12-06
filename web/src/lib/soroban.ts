import {
  Address, Asset, BASE_FEE, Contract, Keypair, Networks, StrKey, Transaction, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { MAX_STAKE, availableActions, type PledgeStatus, type PledgeView } from "./pledgekeep";

export const NETWORK = Networks.TESTNET;
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const USDC_ID = new Asset("USDC", USDC_ISSUER).contractId(NETWORK);

export interface Config {
  contractId: string;
  rpcUrl: string;
  wasmHash: string;
}

export function configuration(): Config {
  const contractId = process.env.NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID?.trim() ?? "";
  if (!StrKey.isValidContract(contractId)) {
    throw new Error("Set NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID to a valid Testnet contract address.");
  }
  const wasmHash = process.env.NEXT_PUBLIC_PLEDGEKEEP_WASM_HASH?.trim().toLowerCase() ?? "";
  if (!/^[0-9a-f]{64}$/.test(wasmHash)) {
    throw new Error("Set NEXT_PUBLIC_PLEDGEKEEP_WASM_HASH to the SHA-256 of the reviewed contract build.");
  }
  const url = new URL(process.env.NEXT_PUBLIC_STELLAR_RPC_URL || "https://soroban-testnet.stellar.org");
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Set NEXT_PUBLIC_STELLAR_RPC_URL to an HTTPS Testnet RPC endpoint without credentials.");
  }
  return { contractId, wasmHash, rpcUrl: url.toString() };
}

type Create = {
  method: "create_pledge";
  owner: string;
  referee: string;
  recipient: string;
  stake: bigint;
  title: string;
  checkins: number;
  deadline: number;
};
type Checkin = { method: "record_checkin"; id: bigint; previous: number; proof?: string };
type Payout = { method: "claim_refund" | "settle_forfeit"; id: bigint; stake: bigint };

export type Action = Create | Checkin | Payout;
type PendingAction =
  | Pick<Create, "method" | "owner" | "referee" | "recipient" | "title" | "checkins" | "deadline"> & { stake: string }
  | { method: Checkin["method"]; id: string; previous: number; proof?: string }
  | { method: Payout["method"]; id: string; stake: string };

export interface Pending {
  hash: string;
  minTime: number;
  maxTime: number;
  action: PendingAction;
}

export type Progress = "IDLE" | "SIMULATING" | "PREPARED" | "AWAITING_SIGNATURE"
  | "SUBMITTING" | "PENDING" | "SUCCESS" | "FAILED" | "EXPIRED";
export type Sign = (xdr: string, passphrase: string, source: string) => Promise<string>;
export interface PledgeRead {
  pledge: PledgeView;
  ledgerTime: number;
  ledger: number;
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function address(value: string): xdr.ScVal {
  return Address.fromString(value).toScVal();
}

export function encodeAction(action: Action, source: string, ledgerTime: number, maxDuration: number) {
  const id = (value: bigint) => nativeToScVal(value, { type: "u64" });
  if (action.method === "create_pledge") {
    const { owner, referee, recipient, stake, title, checkins, deadline } = action;
    if (owner === USDC_ISSUER) throw new Error("Use a USDC holder account to lock a stake.");
    if (recipient === USDC_ISSUER) throw new Error("Use a recipient account with a USDC trustline. Transfers to the issuer burn USDC.");
    if (owner !== source || ![owner, referee, recipient].every(StrKey.isValidEd25519PublicKey)
      || new Set([owner, referee, recipient]).size !== 3) {
      throw new Error("Use three distinct Stellar account addresses. The owner must be the connected wallet.");
    }
    if (stake < 1n || stake > MAX_STAKE) throw new Error("Stake is outside the supported range.");
    if (!title.trim() || new TextEncoder().encode(title).length > 120) throw new Error("Enter a goal of up to 120 UTF-8 bytes.");
    if (!Number.isInteger(checkins) || checkins < 1 || checkins > 100) throw new Error("Require between 1 and 100 check-ins.");
    if (!Number.isSafeInteger(deadline) || deadline <= ledgerTime || deadline - ledgerTime > maxDuration) {
      throw new Error("Set a deadline within the next seven days.");
    }
    return {
      method: action.method,
      args: [
        address(owner), address(referee), address(recipient), address(USDC_ID),
        nativeToScVal(stake, { type: "i128" }), nativeToScVal(title, { type: "string" }),
        nativeToScVal(checkins, { type: "u32" }), id(BigInt(deadline)),
      ],
    };
  }
  if (action.method === "record_checkin" && action.proof) {
    if (!/^[a-f0-9]{64}$/i.test(action.proof)) throw new Error("A proof commitment must be a 64-digit SHA-256 hex string.");
    return {
      method: "record_checkin_with_proof",
      args: [id(action.id), nativeToScVal(Uint8Array.from(action.proof.match(/../g)!, (byte) => Number.parseInt(byte, 16)))],
    };
  }
  return { method: action.method, args: [id(action.id)] };
}

function decodePledge(value: xdr.ScVal, id: bigint): PledgeView {
  const raw = scValToNative(value);
  const statuses: PledgeStatus[] = ["Active", "Completed", "Forfeited", "Canceled"];
  if (!raw || raw.id !== id || !statuses[raw.status] || raw.token !== USDC_ID
    || !Number.isSafeInteger(Number(raw.deadline)) || typeof raw.stake !== "bigint"
    || raw.stake <= 0n || !Number.isInteger(raw.required_checkins) || raw.required_checkins < 1
    || !Number.isInteger(raw.completed_checkins) || raw.completed_checkins > raw.required_checkins
    || raw.completed_checkins < 0 || typeof raw.title !== "string"
    || ![raw.owner, raw.referee, raw.forfeit_recipient].every((party) => typeof party === "string")) {
    throw new Error("The configured contract returned an unexpected pledge or asset.");
  }
  return {
    id, owner: raw.owner, referee: raw.referee, forfeitRecipient: raw.forfeit_recipient,
    token: raw.token, stake: raw.stake, title: raw.title, deadline: Number(raw.deadline),
    requiredCheckins: raw.required_checkins, completedCheckins: raw.completed_checkins,
    status: statuses[raw.status],
  };
}

function remember(action: Action): PendingAction {
  if (action.method === "create_pledge") return { ...action, stake: String(action.stake) };
  if (action.method === "record_checkin") return { method: action.method, id: String(action.id), previous: action.previous, proof: action.proof ?? "" };
  return { ...action, id: String(action.id), stake: String(action.stake) };
}

export type Confirmation =
  | { outcome: "executed"; result: rpc.Api.GetSuccessfulTransactionResponse }
  | { outcome: "failed" | "expired" | "unknown"; message: string };

export async function confirmTransaction(
  server: Pick<rpc.Server, "getTransaction">,
  pending: Pending,
  attempts = 36,
  delay: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 2_000)),
): Promise<Confirmation> {
  let reason = "RPC has not reported inclusion yet.";
  const stopAt = Date.now() + 90_000;
  for (let attempt = 0; attempt < attempts && Date.now() < stopAt; attempt++) {
    if (attempt) await delay();
    try {
      const result = await server.getTransaction(pending.hash);
      if (result.txHash !== pending.hash) throw new Error("Unexpected RPC transaction hash.");
      reason = "RPC has not reported inclusion yet.";
      if (result.status === rpc.Api.GetTransactionStatus.SUCCESS) return { outcome: "executed", result };
      if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
        return { outcome: "failed", message: `Included in ledger ${result.ledger}. Execution failed (${result.resultXdr.result.type}).` };
      }
      const oldest = Number(result.oldestLedgerCloseTime);
      const latest = Number(result.latestLedgerCloseTime);
      if (!Number.isSafeInteger(oldest) || !Number.isSafeInteger(latest) || oldest <= 0 || latest < oldest) {
        throw new Error("Invalid RPC ledger window.");
      }
      if (oldest > pending.minTime) {
        return { outcome: "unknown", message: "RPC history no longer covers the full signing window. Verify this hash with an archival provider before retrying." };
      }
      if (latest > pending.maxTime) {
        return { outcome: "expired", message: "The last ledger closed after the transaction deadline. The transaction was not included." };
      }
    } catch {
      reason = "RPC confirmation is unavailable.";
    }
  }
  return { outcome: "unknown", message: `${reason} Check the same transaction again before retrying.` };
}

async function simulate(
  server: rpc.Server, tx: Transaction,
): Promise<rpc.Api.SimulateTransactionSuccessResponse> {
  const response = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(response)) throw new Error(`Simulation failed: ${response.error}`);
  if (rpc.Api.isSimulationRestore(response)) throw new Error("Restore the archived entries before retrying this operation.");
  if (!response.result) throw new Error("RPC simulation returned no invocation result.");
  return response;
}

export class PledgeClient {
  private readonly contract: Contract;
  private readonly server: rpc.Server;

  constructor(private readonly config: Config, server = new rpc.Server(config.rpcUrl, { timeout: 7_000 })) {
    this.contract = new Contract(config.contractId);
    this.server = server;
  }

  async settings(source: string) {
    const network = await this.server.getNetwork();
    if (network.passphrase !== NETWORK) throw new Error("The configured RPC is not on Stellar Testnet.");
    const instance = await this.server.getContractInstance(this.config.contractId).catch(() => {
      throw new Error("Cannot read the contract instance. Check the deployment ID, RPC availability and archival status.");
    });
    if (instance.executable.type !== "contractExecutableWasm" || instance.executable.value.toString() !== this.config.wasmHash) {
      throw new Error("The deployed contract code differs from the configured WASM hash.");
    }
    const { value } = await this.read(source, "settings");
    const [token, ledgerTime, maxDuration] = scValToNative(value);
    if (token !== USDC_ID || !Number.isSafeInteger(Number(ledgerTime)) || Number(maxDuration) !== 604_800) {
      throw new Error("This deployment does not match the supported PledgeKeep Testnet configuration.");
    }
    return { ledgerTime: Number(ledgerTime), maxDuration: Number(maxDuration) };
  }

  async getPledge(source: string, id: bigint): Promise<PledgeRead> {
    const read = await this.read(source, "get_pledge_view", nativeToScVal(id, { type: "u64" }));
    const values = read.value.type === "scvVec" ? read.value.value : null;
    if (!values || values.length !== 2 || values[1].type !== "scvU64") {
      throw new Error("RPC returned an invalid pledge view.");
    }
    const ledgerTime = Number(scValToNative(values[1]));
    if (!Number.isSafeInteger(ledgerTime)) throw new Error("RPC returned an invalid ledger time.");
    return { pledge: decodePledge(values[0], id), ledgerTime, ledger: read.ledger };
  }

  async ownerPledges(source: string): Promise<bigint[]> {
    const { value } = await this.read(source, "list_owner_pledges", address(source));
    const ids = scValToNative(value);
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === "bigint" && id > 0n)) {
      throw new Error("RPC returned an invalid owner index.");
    }
    return ids;
  }

  async submit(
    source: string, action: Action, sign: Sign, persist: (record: Pending) => void, progress: (stage: Progress) => void,
  ): Promise<{ pending: Pending; rejection?: string }> {
    progress("SIMULATING");
    const { ledgerTime, maxDuration } = await this.settings(source);
    if (action.method !== "create_pledge") {
      const current = await this.getPledge(source, action.id);
      const allowed = availableActions(current.pledge, source, current.ledgerTime);
      const permitted = action.method === "record_checkin"
        ? allowed.checkin && action.previous === current.pledge.completedCheckins
        : action.stake === current.pledge.stake && (action.method === "claim_refund" ? allowed.refund : allowed.forfeit);
      if (!permitted) throw new Error("This action is unavailable for this account or pledge state. Refresh the pledge.");
    }
    const { method, args } = encodeAction(action, source, ledgerTime, maxDuration);
    const account = await this.server.getAccount(source);
    const maxTime = ledgerTime + 180;
    const unsigned = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK })
      .addOperation(this.contract.call(method, ...args))
      .setTimebounds(ledgerTime, maxTime)
      .build();
    const simulation = await simulate(this.server, unsigned);
    // All flagship actions authorize only the transaction source, or require no account authorization.
    if (simulation.result?.auth.some((entry) =>
      entry.credentials.type !== "sorobanCredentialsSourceAccount",
    )) throw new Error("This invocation requires authorization beyond the connected transaction source.");
    const prepared = rpc.assembleTransaction(unsigned, simulation).build();
    progress("PREPARED");
    progress("AWAITING_SIGNATURE");
    const signed = TransactionBuilder.fromXDR(await sign(prepared.toXdr(), NETWORK, source), NETWORK);
    const hash = signed.hash();
    const expectedHash = prepared.hash();
    const key = Keypair.fromPublicKey(source);
    if (!(signed instanceof Transaction) || hash.length !== expectedHash.length
      || !hash.every((byte, index) => byte === expectedHash[index])
      || !signed.signatures.some((sig) => key.verify(hash, sig.signature.value))) {
      throw new Error("Wallet signature does not authorize the prepared transaction.");
    }
    const pending = { hash: hex(hash), minTime: ledgerTime, maxTime, action: remember(action) };
    // Save before sending: a disconnected submission can still have reached Core.
    persist(pending);
    progress("SUBMITTING");
    try {
      const sent = await this.server.sendTransaction(signed);
      if (sent.hash !== pending.hash) throw new Error("RPC returned a different hash.");
      if (sent.status === "ERROR" && sent.errorResult) {
        const code = sent.errorResult.result.type;
        // A bad sequence can also occur after this exact envelope was already included.
        if (code !== "txBadSeq") return { pending, rejection: `Submission rejected (${code}).` };
      }
    } catch {
      // Keep the hash and confirm by lookup after a transport failure.
    }
    progress("PENDING");
    return { pending };
  }

  async verify(
    source: string, pending: Pending, progress: (stage: Progress) => void,
  ): Promise<Exclude<Confirmation, { outcome: "executed" }> | { outcome: "confirmed"; read: PledgeRead }> {
    progress("PENDING");
    const network = await this.server.getNetwork();
    if (network.passphrase !== NETWORK) throw new Error("The configured RPC is not on Stellar Testnet.");
    const confirmation = await confirmTransaction(this.server, pending);
    if (confirmation.outcome !== "executed") {
      if (confirmation.outcome === "failed") progress("FAILED");
      if (confirmation.outcome === "expired") progress("EXPIRED");
      return confirmation;
    }
    try {
      const result = confirmation.result;
      const envelope = TransactionBuilder.fromXDR(result.envelopeXdr, NETWORK);
      if (!(envelope instanceof Transaction) || hex(envelope.hash()) !== pending.hash) {
        throw new Error("The included envelope does not match the signed transaction.");
      }
      if (!result.returnValue) throw new Error("RPC did not return the contract result.");
      const output = scValToNative(result.returnValue);
      const action = pending.action;
      const id = action.method === "create_pledge" ? output : BigInt(action.id);
      if (typeof id !== "bigint" || id < 1n) throw new Error("Invalid pledge ID in execution result.");
      const read = await this.getPledge(source, id);
      if (read.ledger < result.ledger) throw new Error("The state read is older than the inclusion ledger.");
      verifyInvocation(envelope, this.contract.contractId(), pending, read.pledge);
      assertOutcome(action, read.pledge, output);
      if (action.method !== "record_checkin") {
        const custody = this.contract.contractId();
        const from = action.method === "create_pledge" ? read.pledge.owner : custody;
        const to = action.method === "create_pledge" ? custody
          : action.method === "claim_refund" ? read.pledge.owner : read.pledge.forfeitRecipient;
        const transfers = result.events.contractEventsXdr.flat().filter(event => {
          if (event.type.name !== "contract" || !event.contractId
            || StrKey.encodeContract(event.contractId.value) !== USDC_ID) return false;
          const { topics, data } = event.body.value;
          return topics.length >= 3 && scValToNative(topics[0]) === "transfer"
            && scValToNative(topics[1]) === from && scValToNative(topics[2]) === to
            && scValToNative(data) === read.pledge.stake;
        });
        if (transfers.length !== 1) throw new Error("Expected USDC transfer missing or ambiguous in the receipt.");
      }
      progress("SUCCESS");
      return { outcome: "confirmed", read };
    } catch (error) {
      return { outcome: "unknown", message: `Transaction executed in ledger ${confirmation.result.ledger}. State verification needs a retry. ${error instanceof Error ? error.message : ""}` };
    }
  }

  private async read(source: string, method: string, ...args: xdr.ScVal[]) {
    const account = await this.server.getAccount(source);
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: NETWORK })
      .addOperation(this.contract.call(method, ...args)).setTimeout(30).build();
    const result = await simulate(this.server, tx);
    return { value: result.result!.retval, ledger: result.latestLedger };
  }
}

function verifyInvocation(tx: Transaction, contractId: string, record: Pending, pledge: PledgeView) {
  const [op] = tx.operations;
  if (tx.operations.length !== 1 || op.type !== "invokeHostFunction" || (op.source && op.source !== tx.source)
    || op.func.type !== "hostFunctionTypeInvokeContract"
    || Address.fromScAddress(op.func.value.contractAddress).toString() !== contractId) {
    throw new Error("Receipt does not invoke the configured pledge contract.");
  }
  const call = op.func.value;
  const action = record.action;
  let original: Action;
  if (action.method === "create_pledge") {
    original = { ...action, stake: BigInt(action.stake) };
  } else if (action.method === "record_checkin") {
    if (tx.source !== pledge.referee) throw new Error("Check-in signer differs from the referee.");
    // Older records saved the envelope hash but omitted the optional proof.
    const bytes = call.args[1];
    const proof = action.proof ?? (bytes?.type === "scvBytes" ? hex(bytes.value.value) : "");
    original = { ...action, id: BigInt(action.id), proof };
  } else {
    if (action.method === "claim_refund" && tx.source !== pledge.owner) throw new Error("Refund signer differs from the owner.");
    original = { ...action, id: BigInt(action.id), stake: BigInt(action.stake) };
  }
  const expected = encodeAction(original, tx.source, record.minTime, 604_800);
  if (call.functionName.toString() !== expected.method || call.args.length !== expected.args.length
    || !call.args.every((arg, i) => arg.toXdr("base64") === expected.args[i].toXdr("base64"))) {
    throw new Error("The signed invocation differs from the recorded pledge action.");
  }
}

function assertOutcome(action: PendingAction, pledge: PledgeView, output: unknown) {
  switch (action.method) {
    case "create_pledge":
      // The signed call proves the original terms. Joint amendments can precede a later read.
      if (pledge.owner === action.owner && pledge.stake === BigInt(action.stake)
        && pledge.title === action.title && pledge.requiredCheckins === action.checkins) return;
      break;
    case "record_checkin":
      if (typeof output === "number" && Number.isInteger(output) && output > action.previous
        && pledge.completedCheckins >= output) return;
      break;
    case "claim_refund":
    case "settle_forfeit":
      if (output === BigInt(action.stake) && pledge.stake === output
        && pledge.status === (action.method === "claim_refund" ? "Completed" : "Forfeited")) return;
      break;
  }
  throw new Error("The on-chain pledge does not match the expected outcome.");
}
