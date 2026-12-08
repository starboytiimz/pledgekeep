import { StrKey, scValToNative } from "@stellar/stellar-sdk";

/**
 * @param {import("@stellar/stellar-sdk").xdr.ContractEvent[]} events
 * @param {string} contract
 * @param {string} name
 */
function namedEvents(events, contract, name) {
  return events.filter(event => event.type.name === "contract" && event.contractId
    && StrKey.encodeContract(event.contractId.value) === contract
    && scValToNative(event.body.value.topics[0]) === name).map(event => event.body.value);
}

/**
 * @param {import("@stellar/stellar-sdk").xdr.ContractEvent[]} events
 * @param {string} asset
 * @param {string} from
 * @param {string} to
 * @param {bigint} amount
 */
export function verifyTransfer(events, asset, from, to, amount) {
  const transfers = namedEvents(events, asset, "transfer");
  const transfer = transfers[0];
  if (transfers.length !== 1 || transfer.topics.length < 3
    || scValToNative(transfer.topics[1]) !== from || scValToNative(transfer.topics[2]) !== to
    || scValToNative(transfer.data) !== amount) {
    throw new Error("Receipt does not contain the expected single USDC transfer.");
  }
}

/**
 * @param {import("@stellar/stellar-sdk").xdr.ContractEvent[]} events
 * @param {string} contract
 * @param {bigint} pledgeId
 * @param {string} referee
 * @param {number} sequence
 * @param {number} timestamp
 * @param {string} proof
 */
export function verifyAttestation(events, contract, pledgeId, referee, sequence, timestamp, proof) {
  const plain = namedEvents(events, contract, "checkin_recorded");
  const committed = namedEvents(events, contract, "proof_checkin_recorded");
  const event = (proof ? committed : plain)[0];
  if (plain.length + committed.length !== 1 || !event
    || event.topics.length !== 2 || scValToNative(event.topics[1]) !== pledgeId) {
    throw new Error("Receipt does not contain the expected pledge check-in event.");
  }
  const data = scValToNative(event.data);
  const hash = data?.proof_hash;
  if (data?.completed_checkins !== sequence || data?.referee !== referee
    || data?.timestamp !== BigInt(timestamp)
    || (proof ? !(hash instanceof Uint8Array) || hash.length !== 32 || !hash.every(
      (byte, index) => byte === Number.parseInt(proof.slice(index * 2, index * 2 + 2), 16),
    ) : hash !== undefined)) {
    throw new Error("The check-in event disagrees with the signed attestation.");
  }
}
