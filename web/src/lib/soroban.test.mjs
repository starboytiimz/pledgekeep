import assert from "node:assert/strict";
import test from "node:test";
import {
  Account, StrKey, Keypair, Networks, SorobanDataBuilder, TransactionBuilder, nativeToScVal, scValToNative, rpc, xdr,
} from "@stellar/stellar-sdk";
import { configuration, confirmTransaction, encodeAction, PledgeClient, USDC_ID } from "./soroban.ts";
import { attestation } from "../../tests/stellar-fixture.mjs";

const alice = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1));
const bob = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey();
const caller = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 4));
const config = { contractId: StrKey.encodeContract(Buffer.alloc(32, 8)), rpcUrl: "https://example.invalid", wasmHash: "05".repeat(32) };
const stake = 10_000_001n;
const id = 9_007_199_254_740_993n;
const action = {
  method: "create_pledge", owner: alice.publicKey(), referee: bob.publicKey(), recipient,
  title: "Study goal", checkins: 2, deadline: 200, stake,
};

const val = (v, type) => nativeToScVal(v, { type });
const settings = xdr.ScVal.scvVec([val(USDC_ID, "address"), val(100n, "u64"), val(604800n, "u64")]);
function pledgeValue(status, completed, asset = USDC_ID, time = 201, deadline = 200n) {
  const values = {
    id: val(id, "u64"), owner: val(action.owner, "address"),
    referee: val(action.referee, "address"), forfeit_recipient: val(recipient, "address"),
    token: val(asset, "address"), stake: val(stake, "i128"),
    title: val(action.title, "string"), required_checkins: val(2, "u32"),
    completed_checkins: val(completed, "u32"), deadline: val(deadline, "u64"), status: val(status, "u32"),
  };
  return xdr.ScVal.scvVec([
    xdr.ScVal.scvMap(Object.entries(values).sort(([a], [b]) => a < b ? -1 : 1)
      .map(([key, v]) => new xdr.ScMapEntry({ key: val(key, "symbol"), val: v }))),
    val(BigInt(time), "u64"),
  ]);
}

const missing = (time, oldestLedgerCloseTime = 90) => ({
  txHash: "hash",
  status: rpc.Api.GetTransactionStatus.NOT_FOUND, latestLedgerCloseTime: time, oldestLedgerCloseTime,
});
const resultCode = (name) => ({ result: { type: name } });
const failed = { txHash: "hash", status: rpc.Api.GetTransactionStatus.FAILED, ledger: 41, resultXdr: resultCode("txFailed") };

function transferEvent(from, to, amount) {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(), type: xdr.ContractEventType.contract,
    contractId: new xdr.ContractId(StrKey.decodeContract(USDC_ID)),
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({
      topics: [val("transfer", "symbol"), val(from, "address"), val(to, "address")],
      data: val(amount, "i128"),
    })),
  });
}

function fakeRpc({ output = val(id, "u64"), view = pledgeValue(0, 0), readLedger = 42, sendStatus = "PENDING",
  before = pledgeValue(0, 2), events, sendError, simulationError, extraAuth = [], execution = "SUCCESS" } = {}) {
  const stages = [];
  let transaction;
  let envelope;
  let stored;
  const response = (retval, auth = [], latestLedger = 42) => ({
    _parsed: true, latestLedger, minResourceFee: "100",
    transactionData: new SorobanDataBuilder(), result: { retval, auth },
  });
  const server = {
    getContractInstance: async () => ({ executable: { type: "contractExecutableWasm", value: config.wasmHash } }),
    getNetwork: async () => ({ passphrase: Networks.TESTNET }),
    getAccount: async (account) => new Account(account, "123"),
    simulateTransaction: async (tx) => {
      const call = tx.operations[0].func.value;
      const method = call.functionName.toString();
      if (method === "settings") return response(settings);
      if (method === "get_pledge_view") {
        assert.equal(scValToNative(call.args[0]), id);
        return response(stored ? view : before, [], readLedger);
      }
      transaction = { method, args: call.args.map(scValToNative), source: tx.source };
      if (simulationError) return { _parsed: true, error: simulationError };
      return response(output, extraAuth);
    },
    sendTransaction: async (signed) => {
      assert.equal(stored.hash, Buffer.from(signed.hash()).toString("hex"));
      envelope = signed.toEnvelope();
      stages.push("send");
      if (sendError) throw new Error("timeout");
      return { status: sendStatus, hash: stored.hash, errorResult: sendStatus === "ERROR" ? resultCode("txBadAuth") : undefined };
    },
    getTransaction: async (hash) => {
      assert.equal(stored.hash, hash);
      const from = transaction.method === "create_pledge" ? action.owner : config.contractId;
      const to = transaction.method === "create_pledge" ? config.contractId
        : transaction.method === "claim_refund" ? action.owner : recipient;
      const isCheckin = transaction.method.startsWith("record_checkin");
      return execution === "SUCCESS" ? {
        txHash: hash, status: execution, ledger: 41, createdAt: 199, returnValue: output, envelopeXdr: envelope,
        events: { contractEventsXdr: [events ?? (isCheckin ? [attestation({
          contract: config.contractId, id, referee: transaction.source, count: transaction.args[1],
          time: 199, proof: transaction.args[2],
        })] : [transferEvent(from, to, stake)])] },
      } : { ...failed, txHash: hash };
    },
  };
  return {
    stages, server, transaction: () => transaction,
    api: new PledgeClient(config, server),
    persist: (record) => { stored = record; stages.push("persist"); },
    progress: (stage) => stages.push(stage),
  };
}

function keySigner(key) {
  return async (unsigned, passphrase, source) => {
    assert.equal(source, key.publicKey());
    assert.equal(passphrase, Networks.TESTNET);
    const tx = TransactionBuilder.fromXDR(unsigned, passphrase);
    tx.sign(key);
    return tx.toXdr();
  };
}

test("the USDC SAC derives from Circle's Testnet issuer and network", () => {
  assert.equal(USDC_ID, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  assert.throws(() => encodeAction({ ...action, recipient: action.owner }, action.owner, 100, 604800));
  assert.throws(() => encodeAction({ ...action, checkins: 0 }, action.owner, 100, 604800));
  assert.throws(() => encodeAction({ ...action, deadline: 100 }, action.owner, 100, 604800));
  assert.throws(() => encodeAction({ ...action, title: "🍋".repeat(31) }, action.owner, 100, 604800));
  assert.throws(() => encodeAction({ method: "record_checkin", id, previous: 0, proof: "abcd" }, action.referee, 100, 604800));
});

for (const scenario of [
  { name: "stake custody", key: alice, action, output: val(id, "u64"), status: 0, completed: 0, method: "create_pledge" },
  { name: "referee proof check-in", key: bob, action: { method: "record_checkin", id, previous: 0, proof: "ab".repeat(32) }, output: val(1, "u32"), status: 0, completed: 1, method: "record_checkin_with_proof" },
  { name: "refund", key: alice, action: { method: "claim_refund", id, stake }, output: val(stake, "i128"), status: 1, completed: 2, method: "claim_refund" },
  { name: "third-party forfeit", key: caller, action: { method: "settle_forfeit", id, stake }, output: val(stake, "i128"), status: 2, completed: 1, method: "settle_forfeit" },
]) {
  test(`signs and verifies ${scenario.name} through the Stellar SDK and an RPC test double`, async () => {
    const { api, stages, persist, progress, transaction } = fakeRpc({
      before: pledgeValue(0, scenario.method === "claim_refund" ? 2 : 0, USDC_ID, scenario.method === "settle_forfeit" ? 201 : 199),
      output: scenario.output, view: pledgeValue(scenario.status, scenario.completed),
    });
    const source = scenario.key.publicKey();
    const { pending } = await api.submit(source, scenario.action, keySigner(scenario.key), persist, progress);
    assert.deepEqual(stages, ["SIMULATING", "PREPARED", "AWAITING_SIGNATURE", "persist", "SUBMITTING", "send", "PENDING"]);
    assert.equal(transaction().source, source);
    assert.equal(transaction().method, scenario.method);
    if (scenario.method === "create_pledge") {
      assert.deepEqual(transaction().args, [source, action.referee, recipient, USDC_ID, stake, action.title, 2, 200n]);
    } else {
      assert.equal(transaction().args[0], id);
      if (scenario.action.method === "record_checkin") assert.equal(transaction().args[1], 1);
    }
    const verified = await api.verify(source, pending, progress);
    assert.equal(verified.outcome, "confirmed");
    assert.equal(stages.at(-1), "SUCCESS");
    assert.equal(verified.read.pledge.stake, stake);
    assert.equal(verified.read.pledge.completedCheckins, scenario.completed);
  });
}

test("a check-in requires the matching event as well as the signed sequence and return count", async () => {
  for (const events of [[], [attestation({ contract: config.contractId, id, referee: bob.publicKey(),
    count: 1, time: 199, proof: Buffer.alloc(32, 0x22) })]]) {
    const checkin = { method: "record_checkin", id, previous: 0, proof: "11".repeat(32) };
    const { api, progress, persist } = fakeRpc({
      output: val(1, "u32"), before: pledgeValue(0, 0, USDC_ID, 199), view: pledgeValue(0, 1), events,
    });
    const { pending } = await api.submit(bob.publicKey(), checkin, keySigner(bob), persist, progress);
    const verified = await api.verify(bob.publicKey(), pending, progress);
    assert.equal(verified.outcome, "unknown");
    assert.match(verified.message, /check-in event/);
  }
});

test("nonterminal send status or a send timeout is resolved by the persisted hash", async () => {
  for (const options of [{ sendStatus: "DUPLICATE" }, { sendStatus: "TRY_AGAIN_LATER" }, { sendError: true }]) {
    const { api, persist, progress } = fakeRpc(options);
    const source = alice.publicKey();
    const { pending, rejection } = await api.submit(source, action, keySigner(alice), persist, progress);
    assert.equal(rejection, undefined);
    assert.equal((await api.verify(source, pending, progress)).outcome, "confirmed");
  }
});

test("preflight or signing errors leave no signed submission to retry", async () => {
  const source = alice.publicKey();
  for (const [options, sign, expected] of [
    [{ simulationError: "unauthorized" }, keySigner(alice), /Simulation failed/],
    [{}, async () => { throw new Error("rejected signature"); }, /rejected signature/],
    [{}, async (unsigned, passphrase) => {
      const tx = TransactionBuilder.fromXDR(unsigned, passphrase);
      tx.sign(bob);
      return tx.toXdr();
    }, /does not authorize/],
  ]) {
    const { api, persist, progress, stages } = fakeRpc(options);
    await assert.rejects(api.submit(source, action, sign, persist, progress), expected);
    assert.equal(stages.includes("send"), false);
    assert.equal(stages.includes("persist"), false);
  }
});

test("submission rejection has its own failure outcome", async () => {
  const { api, persist, progress } = fakeRpc({ sendStatus: "ERROR" });
  const response = await api.submit(alice.publicKey(), action, keySigner(alice), persist, progress);
  assert.match(response.rejection, /txBadAuth/);
});

test("included failure, stale reads, wrong amounts and wrong asset never verify", async () => {
  for (const options of [
    { events: [] }, { events: [transferEvent(action.owner, recipient, stake)] },
    { events: [transferEvent(action.owner, config.contractId, stake - 1n)] },
    { execution: "FAILED" }, { readLedger: 40 }, { view: pledgeValue(0, 0, alice.publicKey()) },
  ]) {
    const { api, persist, progress } = fakeRpc(options);
    const { pending } = await api.submit(alice.publicKey(), action, keySigner(alice), persist, progress);
    const result = await api.verify(alice.publicKey(), pending, progress);
    assert.equal(result.outcome, options.execution ? "failed" : "unknown");
  }
  const { api, persist, progress } = fakeRpc({ output: val(stake - 1n, "i128"), view: pledgeValue(1, 2) });
  const { pending } = await api.submit(alice.publicKey(), { method: "claim_refund", id, stake }, keySigner(alice), persist, progress);
  assert.equal((await api.verify(alice.publicKey(), pending, progress)).outcome, "unknown");
});

test("polls missing and temporary failures until execution", async () => {
  const success = { txHash: "hash", status: rpc.Api.GetTransactionStatus.SUCCESS, ledger: 41 };
  const sequence = [missing(100), Error("network unavailable"), missing(119), success];
  const result = await confirmTransaction({ getTransaction: async () => {
    const next = sequence.shift();
    if (next instanceof Error) throw next;
    return next;
  } }, { hash: "hash", minTime: 100, maxTime: 120 }, 4, async () => {});
  assert.deepEqual(result, { outcome: "executed", result: success });
});

test("sends no success for missing, expired, disconnected or unobservable transactions", async () => {
  const pending = { hash: "hash", minTime: 100, maxTime: 120 };
  for (const [response, outcome] of [
    [missing(120), "unknown"],
    [missing(121), "expired"],
    [missing(121, 105), "unknown"],
    [Error("unreachable"), "unknown"],
    [failed, "failed"],
    [{ ...missing(140), txHash: "different hash" }, "unknown"],
  ]) {
    const result = await confirmTransaction({ getTransaction: async () => {
      if (response instanceof Error) throw response;
      return response;
    } }, pending, 1);
    assert.equal(result.outcome, outcome);
  }
});

test("configuration and deployment identity must be verified before signing", async () => {
  const saved = process.env.NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID;
  try {
    delete process.env.NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID;
    assert.throws(configuration, /valid Testnet contract address/);
  } finally {
    if (saved !== undefined) process.env.NEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID = saved;
  }
  const { api, server, stages, persist, progress } = fakeRpc();
  for (const instance of [{ type: "contractExecutableStellarAsset" }, { type: "contractExecutableWasm", value: "ab".repeat(32) }]) {
    server.getContractInstance = async () => ({ executable: instance });
    await assert.rejects(api.submit(action.owner, action, keySigner(alice), persist, progress), /differs/);
    assert.equal(stages.includes("AWAITING_SIGNATURE"), false);
  }
});

test("execution failure and proven expiration report distinct terminal phases", async () => {
  for (const [stage, response, outcome] of [
    ["FAILED", failed, "failed"],
    ["EXPIRED", missing(121), "expired"],
    ["PENDING", missing(121, 105), "unknown"],
  ]) {
    const { api, server, progress, stages } = fakeRpc();
    server.getTransaction = async () => response;
    const result = await api.verify(action.owner, { hash: "hash", minTime: 100, maxTime: 120 }, progress);
    assert.equal(result.outcome, outcome);
    assert.equal(stages.at(-1), stage);
    assert.equal(stages.includes("SUCCESS"), false);
  }
});

test("late creation recovery checks original signed terms even after a consensual amendment", async () => {
  const { api, persist, progress } = fakeRpc({ view: pledgeValue(0, 0, USDC_ID, 205, 240n) });
  const { pending } = await api.submit(action.owner, action, keySigner(alice), persist, progress);
  const verified = await api.verify(action.owner, pending, progress);
  assert.equal(verified.outcome, "confirmed");
  assert.equal(verified.read.pledge.deadline, 240);
  const altered = { ...pending, action: { ...pending.action, deadline: 240 } };
  assert.equal((await api.verify(action.owner, altered, progress)).outcome, "unknown");
});
