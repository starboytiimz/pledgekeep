# PledgeKeep Architecture

## On-Chain Contract (`contracts/pledgekeep`)
- **Zero External Oracles:** Goal progress is attested directly by a designated peer `referee` via Soroban `require_auth()` (with optional SHA-256 proof evidence hashes).
- **Deterministic Settlement:**
  - Reaching `required_checkins` unlocks `claim_refund` back to `owner`.
  - Missing `deadline` with incomplete check-ins enables permissionless `settle_forfeit` directly to `forfeit_recipient`.
  - Self-refereeing (`owner == referee`) is rejected at creation and update time.

## Consumer Web App (`web/`)
- Next.js / React TypeScript dashboard combining `CreatePledgeForm`, `RefereeCheckInPanel`, and Freighter wallet session helpers.
