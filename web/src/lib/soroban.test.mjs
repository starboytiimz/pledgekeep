import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("pledgekeep soroban RPC builder exports typed pledge call builders", () => {
  const src = fs.readFileSync(new URL("./soroban.ts", import.meta.url), "utf8");
  for (const fn of [
    "buildCreatePledgeCall",
    "buildRecordCheckinCall",
    "buildClaimRefundCall",
    "buildSettleForfeitCall",
    "simulateTransactionXdr",
  ]) {
    assert.ok(src.includes(`export function ${fn}`) || src.includes(`export async function ${fn}`), `missing ${fn}`);
  }
  assert.ok(src.includes("https://soroban-testnet.stellar.org"));
});
