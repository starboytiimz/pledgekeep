import assert from "node:assert/strict";
import test from "node:test";
import { availableActions, formatStake, MAX_ID, MAX_STAKE, parseId, parseStake } from "./pledgekeep.ts";

test("parses and formats exact SAC units, including the classic balance maximum", () => {
  assert.equal(parseStake("12.0000001"), 120000001n);
  assert.equal(formatStake(120000001n), "12.0000001");
  assert.equal(parseStake(formatStake(MAX_STAKE)), MAX_STAKE);
  for (const invalid of ["1e-7", "-2", "0.0000000", "1.12345678", "922337203685.4775808", "NaN"]) {
    assert.throws(() => parseStake(invalid));
  }
});

test("pledge IDs preserve the full integer range", () => {
  assert.equal(parseId("9007199254740993"), 9007199254740993n);
  assert.equal(parseId(String(MAX_ID)), MAX_ID);
  assert.throws(() => parseId(String(MAX_ID + 1n)));
  assert.throws(() => parseId("0"));
});

test("flagship controls follow actor, ledger deadline and terminal state", () => {
  const pledge = { status: "Active", owner: "owner", referee: "referee", completedCheckins: 0, requiredCheckins: 1, deadline: 100 };
  assert.equal(availableActions(pledge, "owner", 100).checkin, false);
  assert.equal(availableActions(pledge, "referee", 100).checkin, true);
  assert.equal(availableActions(pledge, "referee", 101).checkin, false);
  assert.equal(availableActions(pledge, "third party", 100).forfeit, false);
  assert.equal(availableActions(pledge, "third party", 101).forfeit, true);
  const complete = { ...pledge, completedCheckins: 1 };
  assert.equal(availableActions(complete, "owner", 101).refund, true);
  assert.equal(availableActions(complete, "third party", 101).refund, false);
  assert.equal(availableActions(complete, "third party", 101).forfeit, false);
  assert.deepEqual(availableActions({ ...pledge, status: "Forfeited" }, "owner", 101),
    { checkin: false, refund: false, forfeit: false });
});
