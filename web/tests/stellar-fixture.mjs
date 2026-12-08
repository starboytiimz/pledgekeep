// Browser-only test transports. No keys or requests leave the test process.
import {
  Keypair, Networks, SorobanDataBuilder, StrKey, TransactionBuilder, nativeToScVal, scValToNative, xdr,
} from "@stellar/stellar-sdk";
import { USDC_ID } from "../src/lib/soroban.ts";

export const contractId = StrKey.encodeContract(Buffer.alloc(32, 9));
export const wasmHash = "05".repeat(32);
export const endpoint = "https://stellar-rpc.invalid/";
const val = (value, type) => nativeToScVal(value, { type });
const base64 = (value) => value.toXdr("base64");

function accountEntry(key) {
  const ledgerKey = xdr.LedgerKey.fromXdr(key, "base64");
  if (ledgerKey.type === "contractData") {
    const executable = xdr.ContractExecutable.contractExecutableWasm(new xdr.Hash(Buffer.from(wasmHash, "hex")));
    return base64(xdr.LedgerEntryData.contractData(new xdr.ContractDataEntry({
      ...ledgerKey.value, ext: xdr.ExtensionPoint.v0(),
      val: xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable, storage: null })),
    })));
  }
  const accountId = ledgerKey.value.accountId;
  return base64(xdr.LedgerEntryData.account(new xdr.AccountEntry({
    accountId, balance: 1000000000n, seqNum: 123n, numSubEntries: 0, inflationDest: null,
    flags: 0, homeDomain: "", thresholds: new Uint8Array(4), signers: [], ext: xdr.AccountEntryExt.v0(),
  })));
}

function transfer(from, to, amount) {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(), type: xdr.ContractEventType.contract,
    contractId: new xdr.ContractId(StrKey.decodeContract(USDC_ID)),
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({
      topics: [val("transfer", "symbol"), val(from, "address"), val(to, "address")],
      data: val(amount, "i128"),
    })),
  });
}

export function attestation({ contract = contractId, id, referee, count, time, proof }) {
  const fields = [
    ["completed_checkins", val(count, "u32")],
    ...(proof ? [["proof_hash", xdr.ScVal.scvBytes(proof)]] : []),
    ["referee", val(referee, "address")],
    ["timestamp", val(BigInt(time), "u64")],
  ];
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(), type: xdr.ContractEventType.contract,
    contractId: new xdr.ContractId(StrKey.decodeContract(contract)),
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({
      topics: [val(proof ? "proof_checkin_recorded" : "checkin_recorded", "symbol"), val(id, "u64")],
      data: xdr.ScVal.scvMap(fields.map(([key, value]) => new xdr.ScMapEntry({ key: val(key, "symbol"), val: value }))),
    })),
  });
}

function view(pledge, now) {
  const fields = {
    id: "u64", owner: "address", referee: "address", forfeit_recipient: "address", token: "address",
    stake: "i128", title: "string", required_checkins: "u32", completed_checkins: "u32", deadline: "u64", status: "u32",
  };
  const entries = Object.keys(fields).sort().map(name =>
    new xdr.ScMapEntry({ key: val(name, "symbol"), val: val(pledge[name], fields[name]) }));
  return xdr.ScVal.scvVec([xdr.ScVal.scvMap(entries), val(now, "u64")]);
}

export function fixture() {
  const parties = Array.from({ length: 4 }, () => Keypair.random());
  const state = {
    parties, wallet: parties[0], network: Networks.TESTNET, installed: true, decline: "",
    offline: false, pending: false, fail: false, sends: 0, signatures: 0, now: 1800000000n,
    pledges: new Map(), receipts: [], waitForSignature: null,
  };
  const history = new Map();
  function invokeAction(tx, apply = false) {
    const call = tx.operations[0].func.value;
    const name = call.functionName.toString();
    const args = call.args.map(scValToNative);
    const pledge = state.pledges.get(args[0]);
    if (name === "settings") return { value: xdr.ScVal.scvVec([val(USDC_ID, "address"), val(state.now, "u64"), val(604800n, "u64")]) };
    if (name === "list_owner_pledges") {
      const owned = [...state.pledges.values()].filter(p => p.owner === args[0]);
      return { value: xdr.ScVal.scvVec(owned.map(p => val(p.id, "u64"))) };
    }
    if (name === "get_pledge_view") return { value: view(pledge, state.now) };
    if (name === "create_pledge") {
      const [owner, referee, forfeit_recipient, token, stake, title, required_checkins, deadline] = args;
      const id = BigInt(state.pledges.size + 1);
      if (apply) state.pledges.set(id, { id, owner, referee, forfeit_recipient, token, stake, title, required_checkins, deadline, status: 0, completed_checkins: 0 });
      return { value: val(id, "u64"), event: transfer(owner, contractId, stake) };
    }
    if (name === "record_checkin" || name === "record_checkin_with_proof") {
      const count = pledge.completed_checkins + 1;
      if (args[1] !== count) throw new Error("Incorrect check-in sequence");
      if (apply) pledge.completed_checkins = count;
      return { value: val(count, "u32"),
        event: attestation({ id: args[0], count, referee: tx.source, time: state.now, proof: args[2] }) };
    }
    if (name !== "claim_refund" && name !== "settle_forfeit") throw new Error("Unexpected method " + name);
    const refund = name === "claim_refund";
    if (apply) pledge.status = refund ? 1 : 2;
    return { value: val(pledge.stake, "i128"), event: transfer(contractId, refund ? pledge.owner : pledge.forfeit_recipient, pledge.stake) };
  }

  function handle(method, params) {
    if (method === "getNetwork") return { passphrase: Networks.TESTNET };
    if (method === "getLedgerEntries") return { latestLedger: 42, entries: params.keys.map(key => ({ key, xdr: accountEntry(key), lastModifiedLedgerSeq: 41 })) };
    if (method === "simulateTransaction") {
      const tx = TransactionBuilder.fromXDR(params.transaction, Networks.TESTNET);
      const { value } = invokeAction(tx);
      return { latestLedger: 42, transactionData: base64(new SorobanDataBuilder().build()), minResourceFee: "100", results: [{ xdr: base64(value), auth: [] }] };
    }
    if (method === "sendTransaction") {
      const tx = TransactionBuilder.fromXDR(params.transaction, Networks.TESTNET);
      const hash = Buffer.from(tx.hash()).toString("hex");
      history.set(hash, { tx });
      state.sends++;
      return { status: "PENDING", hash };
    }
    if (method !== "getTransaction") throw new Error("Unexpected RPC call " + method);
    const entry = history.get(params.hash);
    if (state.pending || !entry) return { status: "NOT_FOUND", latestLedgerCloseTime: String(state.now), oldestLedgerCloseTime: "1" };
    if (!entry.result) {
      const { value, event } = invokeAction(entry.tx, !state.fail);
      const events = event && !state.fail ? [event] : [];
      const meta = xdr.TransactionMeta.v3(new xdr.TransactionMetaV3({
        ext: xdr.ExtensionPoint.v0(), txChangesBefore: [], operations: [], txChangesAfter: [],
        sorobanMeta: new xdr.SorobanTransactionMeta({ ext: xdr.SorobanTransactionMetaExt.v0(), events, returnValue: value, diagnosticEvents: [] }),
      }));
      const result = new xdr.TransactionResult({ feeCharged: 200n, result: state.fail ? xdr.TransactionResultResult.txFailed([]) : xdr.TransactionResultResult.txSuccess([]), ext: xdr.TransactionResultExt.v0() });
      entry.result = { status: state.fail ? "FAILED" : "SUCCESS", txHash: params.hash, ledger: 42, createdAt: String(state.now), applicationOrder: state.receipts.length + 1,
        resultMetaXdr: base64(meta), resultXdr: base64(result), envelopeXdr: entry.tx.toXdr(), events: { contractEventsXdr: [events.map(base64)] } };
      state.receipts.push({ hash: params.hash, result: entry.result });
    }
    return entry.result;
  }

  async function attach(context) {
    await context.route(endpoint, async route => {
      if (state.offline) return route.abort();
      const { id, method, params } = route.request().postDataJSON();
      await route.fulfill({ json: { id, jsonrpc: "2.0", result: handle(method, params) } });
    });
    await context.exposeBinding("fixtureFreighter", async (_, request) => {
      const publicKey = state.wallet.publicKey();
      const networkDetails = { network: "TESTNET", networkPassphrase: state.network };
      if (request.type === state.decline) return { apiError: { code: -4, message: "The user rejected this request." } };
      if (request.type === "SUBMIT_TRANSACTION") {
        if (request.accountToSign !== publicKey || request.networkPassphrase !== state.network) throw Error("Wrong signer or network");
        await state.waitForSignature;
        const tx = TransactionBuilder.fromXDR(request.transactionXdr, state.network);
        tx.sign(state.wallet);
        state.signatures++;
        return { signedTransaction: tx.toXdr(), signerAddress: publicKey };
      }
      return { publicKey, networkDetails, isConnected: state.installed };
    });
    await context.addInitScript(() => {
      window.addEventListener("message", async event => {
        const request = event.data;
        if (request?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
        const reply = await window.fixtureFreighter(request);
        window.postMessage({ ...reply, source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: request.messageId }, location.origin);
      });
    });
  }
  return { state, attach };
}
