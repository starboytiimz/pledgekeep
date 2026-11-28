import assert from "node:assert/strict";

function progressPct(done, req) {
  if (req <= 0) return 0;
  return Math.min(100, Math.round((done / req) * 100));
}

assert.equal(progressPct(3, 4), 75);
assert.equal(progressPct(5, 4), 100);
assert.equal(progressPct(0, 0), 0);
console.log("pledgekeep web progress checks passed");
