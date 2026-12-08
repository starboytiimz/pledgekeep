import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { Address, Asset, Keypair, Networks, StrKey, Transaction, TransactionBuilder, scValToNative, xdr } from "@stellar/stellar-sdk";
import { verifyAttestation, verifyTransfer } from "../src/lib/receipt-events.mjs";

const usdc = new Asset("USDC", "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5").contractId(Networks.TESTNET);

export function verifyReceipts({ scenario, id, stake, contract, owner, referee, recipient, caller }, receipts) {
  assert.ok(scenario === "refund" || scenario === "forfeit", "Choose refund or forfeit");
  assert.ok(id > 0n && stake > 0n && StrKey.isValidContract(contract), "Invalid pledge, stake or deployment");
  assert.ok([owner, referee, recipient, caller].every(StrKey.isValidEd25519PublicKey), "Supply four public account addresses");
  assert.equal(new Set([owner, referee, recipient, caller]).size, 4, "Use four distinct role accounts");
  const refund = scenario === "refund";
  assert.ok(refund ? receipts.length >= 3 : receipts.length === 2, "Supply the complete scenario in execution order");
  let deadline;
  let previousLedger = 0;
  let previousOrder = 0;
  for (const [index, { hash, result }] of receipts.entries()) {
    assert.equal(result?.status, "SUCCESS", "Receipt unavailable or execution failed");
    assert.equal(result.txHash, hash);
    assert.ok(Number.isSafeInteger(result.ledger) && Number.isSafeInteger(result.applicationOrder)
      && (result.ledger > previousLedger || (result.ledger === previousLedger && result.applicationOrder > previousOrder)), "Invalid inclusion order");
    previousLedger = result.ledger;
    previousOrder = result.applicationOrder;
    const tx = TransactionBuilder.fromXDR(result.envelopeXdr, Networks.TESTNET);
    assert.ok(tx instanceof Transaction && tx.operations.length === 1, "Expected one signed invocation");
    assert.equal(Buffer.from(tx.hash()).toString("hex"), hash, "Envelope hash does not match");
    const first = index === 0;
    const last = index === receipts.length - 1;
    const signer = first ? owner : last ? (refund ? owner : caller) : referee;
    assert.equal(tx.source, signer, "Unexpected transaction source");
    assert.ok(tx.signatures.some(sig => Keypair.fromPublicKey(signer).verify(tx.hash(), sig.signature.value)), "Role signature missing");
    const op = tx.operations[0];
    assert.ok(!op.source || op.source === signer);
    assert.equal(op.type, "invokeHostFunction");
    assert.equal(op.func.type, "hostFunctionTypeInvokeContract");
    const invocation = op.func.value;
    assert.equal(Address.fromScAddress(invocation.contractAddress).toString(), contract, "Wrong deployment");
    const method = invocation.functionName.toString();
    const args = invocation.args.map(scValToNative);
    const resultCode = xdr.TransactionResult.fromXdr(result.resultXdr, "base64").result.type;
    assert.equal(resultCode, "txSuccess", "Transaction result XDR disagrees with RPC status");
    const meta = xdr.TransactionMeta.fromXdr(result.resultMetaXdr, "base64");
    const output = scValToNative(meta.value.sorobanMeta.returnValue);
    const time = BigInt(result.createdAt);
    const events = result.events.contractEventsXdr.flat().map(raw => xdr.ContractEvent.fromXdr(raw, "base64"));
    if (first) {
      assert.equal(method, "create_pledge");
      assert.deepEqual(args.slice(0, 5), [owner, referee, recipient, usdc, stake]);
      assert.equal(output, id);
      assert.ok(args[6] > 0);
      if (refund) assert.equal(args[6], receipts.length - 2, "Missing referee receipts");
      deadline = args[7];
      assert.ok(time < deadline);
    } else {
      assert.equal(args[0], id, "Receipt belongs to a different pledge");
      if (!last) {
        assert.ok(["record_checkin", "record_checkin_with_proof"].includes(method));
        const hasProof = method === "record_checkin_with_proof";
        assert.equal(args.length, hasProof ? 3 : 2);
        assert.equal(args[1], index);
        assert.equal(output, index);
        assert.ok(time <= deadline);
        if (hasProof) assert.ok(args[2] instanceof Uint8Array && args[2].length === 32, "Incorrect proof bytes");
        verifyAttestation(events, contract, id, referee, index, Number(time),
          hasProof ? Buffer.from(args[2]).toString("hex") : "");
        continue;
      }
      assert.equal(method, refund ? "claim_refund" : "settle_forfeit");
      assert.equal(output, stake);
      if (!refund) assert.ok(time > deadline, "Forfeiture must follow the deadline");
    }
    const from = first ? owner : contract;
    const to = first ? contract : refund ? owner : recipient;
    verifyTransfer(events, usdc, from, to, stake);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [scenario, id, stake, ...hashes] = process.argv.slice(2);
  const receipts = hashes.map(hash => {
    assert.match(hash, /^[0-9a-f]{64}$/);
    const path = new URL("../../target/testnet-" + hash + ".json", import.meta.url);
    return { hash, result: JSON.parse(readFileSync(path, "utf8")).result };
  });
  verifyReceipts({ scenario, id: BigInt(id), stake: BigInt(stake), owner: process.env.ALICE,
    referee: process.env.BOB, recipient: process.env.RECIPIENT, caller: process.env.CALLER,
    contract: process.env.PLEDGEKEEP_CONTRACT_ID }, receipts);
  console.log("Verified", scenario, "receipts for pledge", id, "on Stellar Testnet.");
  for (const { hash, result } of receipts) console.log(result.ledger, hash);
}
