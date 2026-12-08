# Verification and evidence

PledgeKeep lets an owner stake Stellar Testnet USDC on a goal. A designated referee records check-ins. Soroban holds the stake and enforces who can receive it.

## Review this revision

1. Read [the flagship workflow](../README.md) and the [contract entry points](../contracts/pledgekeep/src/lib.rs).
2. Install the pinned tools in [CONTRIBUTING.md](../CONTRIBUTING.md) and run `./scripts/verify-all.sh` from a clean checkout.
3. Inspect the [optimized WASM tests](../contracts/pledgekeep/src/test.rs). The script builds `target/verified-wasm/pledgekeep.wasm`, executes both `wasm_` tests and prints the artifact digest.
4. Open the [GitHub Actions runs](https://github.com/starboytiimz/pledgekeep/actions/workflows/ci.yml) for the revision under review. Choose the **push** run for the exact SHA. Compare the checked-out SHA and WASM digest in the job summary and, while retained, download `pledgekeep-optimized-wasm` and run `sha256sum --check SHA256SUMS`. Pull request runs may test a generated merge commit.
5. Review [Testnet proof status](#testnet-proof-status) and [known limitations](KNOWN_LIMITATIONS.md). The [deployment procedure](DEPLOYMENT.md) lists the reads and receipts required for a live proof.

## Claim-to-evidence matrix

| Claim | Status | Inspect |
|---|---|---|
| Creation debits the owner and credits custody exactly once. Invalid terms or authorization leave balances and records intact. | PROVEN in the Soroban host | [Contract tests](../contracts/pledgekeep/src/test.rs), particularly `owner_authorizes_custody_and_only_current_referee_can_attest`, `invalid_terms_move_no_stake_and_leave_the_owner_index_empty` and `wasm_flagship_settlement_matrix`. |
| Only the current referee can authorize the next check-in. A stale sequence or reused proof commitment is rejected. | PROVEN in the Soroban host | [Check-in implementation](../contracts/pledgekeep/src/lib.rs) and `test_attestation_events_keep_previous_commitments_and_identity`. |
| The owner alone can refund after completion. Any unrelated fee payer can settle a missed goal strictly after its deadline. The stored recipient receives the stake and a second payout fails. | PROVEN for optimized WASM in the Soroban host | `wasm_flagship_settlement_matrix` spans targets 1–3 and every attainable count, compares balances and exercises rollback and retry after recipient authorization changes. The host proves settlement requires no role authorization. |
| Persistent state can be restored and preserve original payout terms and terminal state. | PARTIALLY PROVEN | `wasm_archived_pledges_restore_with_original_state` checks recorded restore footprint entries and settles from expired state in the host. `owner_limit_counts_terminal_pledges_after_index_restoration` exercises the full 256-owner index after host restoration. A running node's archival and inclusion path remains untested. |
| The browser builds and verifies the intended transaction. Account changes, failed submission, pending recovery and competing same-origin tabs are covered. | PARTIALLY PROVEN | [Client](../web/src/lib/soroban.ts), [unit checks](../web/src/lib/soroban.test.mjs), [Chromium workflow](../web/tests/dashboard.test.mjs) and [receipt checker](../web/scripts/verify-receipts.mjs). Tests use controlled RPC and wallet transports with real Stellar SDK XDR encoding. A real Freighter signature is outstanding. |
| Circle Testnet USDC is the supported asset. | PROVEN for public Testnet asset identity and precision | Circle's issuer, CLI-derived asset contract and the read-only RPC commands below. The [constructor](../contracts/pledgekeep/src/lib.rs) and browser both enforce that address on Testnet. |
| Public Testnet PledgeKeep custody, check-ins, refund and independent forfeiture for the reviewed WASM. | BLOCKED BY ENVIRONMENT | No current deployment address or dedicated four-role funded signing setup was available during this review. See the exact steps in [DEPLOYMENT.md](DEPLOYMENT.md). |
| People want to use the workflow. | UNPROVEN | [Product review and proposed pilot](PRODUCT_REVIEW.md). No participant, partner, pilot or adoption evidence is available. |

## Testnet proof status

On December 8, 2026, the public Stellar Testnet RPC reported protocol 30. The Circle USDC Stellar Asset Contract resolved to `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` and returned `7` from `decimals`. The network advertised a maximum entry TTL of 3,110,400 ledgers and a minimum persistent TTL of 120,960. Public USDC receipts also confirmed that the RPC returns grouped operation events and a matching transaction hash. These were third-party USDC transactions. [Circle Testnet issuer](https://developers.circle.com/stablecoins/usdc-contract-addresses) · [Stellar RPC receipt reference](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction)

```bash
ISSUER=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
SAC="$(stellar contract id asset --network testnet --asset "USDC:$ISSUER")"
stellar --no-cache contract invoke --network testnet --send=no \
  --id "$SAC" --source "$ISSUER" -- decimals
stellar network settings --network testnet \
  | jq '.updated_entry[] | select(.state_archival) | .state_archival | {max_entry_ttl,min_persistent_ttl}'
```

There are no PledgeKeep Testnet deployment, check-in or payout receipts for this review. When available, capture the tested and executed source SHA, matching local and deployed WASM digests, deployment and asset addresses, pledge IDs, inclusion order, four role sources, exact balance snapshots and publicly queryable transaction hashes. Keep raw RPC responses with signed envelopes outside version control.

An unsigned upload simulation on public Testnet at ledger 6139443 accepted the optimized artifact and returned its SHA-256, `efc15434b966b475db2f45c7397228a579d2233aef57d874367158de3e87ddf7`. The simulation built an `UploadContractWasm` operation using `stellar contract upload --network testnet --build-only --optimize=false` with the public issuer as source and the reviewed WASM as input. It decoded the RPC simulation return value as bytes and matched those bytes to the local hash. No contract instance was created. [Stellar RPC simulation reference](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/simulateTransaction)

## Toolchain selection

Stellar CLI 28.1.0 built the SDK 29.0.1 contract but warned that its network settings reader did not cover Protocol 30. CLI 30.0.1 decoded the current Testnet settings and built an optimized artifact that passed the same host suite. The build records the CLI version in the artifact, so use the pinned CLI when reproducing a digest. Rust, Soroban SDK, JavaScript SDK, Freighter API and Node pins are unchanged from the baseline. [Stellar CLI release](https://github.com/stellar/stellar-cli/releases/tag/v30.0.1) · [Wallet API compatibility](https://github.com/stellar/freighter-developer-docs/blob/main/extension/installation.md)

## Historical runs

| Date | Revision | Scope and result |
|---|---|---|
| December 8, 2026 | `ad638054be80b161211cf4d97725509bf16c3a1e` | Baseline local rerun exited 0. It passed 21 native tests, one optimized WASM test, 17 frontend unit tests and three Chromium tests, plus formatting, linting, locked install, type checking and production build. |
| December 6, 2026 | `ad638054be80b161211cf4d97725509bf16c3a1e` | [Push run 47599115934](https://github.com/starboytiimz/pledgekeep/actions/runs/47599115934) passed. Its optimized WASM digest was `f215634b0207cf791243d2daf914605a047c6624ea4ad431be312553976ee033` with CLI 28.1.0. |
| December 1, 2026 | `d3da77338371e04015a3f577eba8a96bcb923e2c` | [Earlier hosted run 46675048817](https://github.com/starboytiimz/pledgekeep/actions/runs/46675048817) passed native tests and failed its direct Cargo WASM build. See the [historical baseline](BASELINE.md). |
