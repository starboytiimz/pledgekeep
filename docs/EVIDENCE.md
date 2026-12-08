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
| The browser builds and verifies the intended transaction. Account changes, failed submission, pending recovery and competing same-origin tabs are covered. | PROVEN in Chromium and live Varial (Freighter) signing | [Client](../web/src/lib/soroban.ts), [unit checks](../web/src/lib/soroban.test.mjs), [Chromium workflow](../web/tests/dashboard.test.mjs) and [receipt checker](../web/scripts/verify-receipts.mjs). Real Varial (Freighter) browser-extension signing against `CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES` is proven in Pledge `#3` below ([`28847c60...`](https://stellar.expert/explorer/testnet/tx/28847c60346d86a926422dade08aad4a43b468c793a8d20dcd0268e1d0a734ee)); multi-role settlement in the browser was exercised in Chromium and on-chain via Stellar CLI. |
| Circle Testnet USDC is the supported asset. | PROVEN for public Testnet asset identity and precision | Circle's issuer, CLI-derived asset contract and the read-only RPC commands below. The [constructor](../contracts/pledgekeep/src/lib.rs) and browser both enforce that address on Testnet. |
| Public Testnet PledgeKeep custody, check-ins, refund and independent forfeiture for the reviewed WASM. | PROVEN on Stellar Testnet | Deployment `CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES` matches CI WASM SHA-256 `efc15434b966b475db2f45c7397228a579d2233aef57d874367158de3e87ddf7`. Both four-account scenarios (1 USDC refund and 2 USDC missed-deadline forfeit, signed via Stellar CLI 30.0.1), second-payout rejections, and a live Varial (Freighter) browser-extension `create_pledge` receipt (Pledge `#3`) are recorded in [Testnet proof status](#testnet-proof-status). |
| People want to use the workflow. | UNPROVEN | [Product review and proposed pilot](PRODUCT_REVIEW.md). No participant, partner, pilot or adoption evidence is available. |

## Testnet proof status

On December 8, 2026, the public Stellar Testnet RPC reported protocol 30. The Circle USDC Stellar Asset Contract resolved to `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` and returned `7` from `decimals`. The network advertised a maximum entry TTL of 3,110,400 ledgers and a minimum persistent TTL of 120,960. [Circle Testnet issuer](https://developers.circle.com/stablecoins/usdc-contract-addresses) · [Stellar RPC receipt reference](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getTransaction)

### Deployed contract and four dedicated Testnet accounts

The exact CI-tested optimized WASM (`18,013` bytes, SHA-256 `efc15434b966b475db2f45c7397228a579d2233aef57d874367158de3e87ddf7`, built from `5371e0a9c5c958bcbc6338ae042f9369ae822b84` with Stellar CLI 30.0.1) was uploaded and deployed on public Stellar Testnet with Circle Testnet USDC (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`). `stellar contract info hash --id CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES --network testnet` matched the local and CI artifact SHA-256 byte-for-byte.

| Artifact or role | Public Stellar Testnet identifier |
|---|---|
| Hosted Testnet preview | [`https://starboytiimz.github.io/pledgekeep/`](https://starboytiimz.github.io/pledgekeep/) (GitHub Pages static export built from `main`) |
| Deployed contract | [`CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES`](https://lab.stellar.org/r/testnet/contract/CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES) |
| Deployed WASM SHA-256 | `efc15434b966b475db2f45c7397228a579d2233aef57d874367158de3e87ddf7` |
| Circle Testnet USDC SAC | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, 7 decimals) |
| Upload WASM tx | [`57a6a01f2ab989d982ea2e21c08585cba09a2e26077f2d461089995fd07b5a84`](https://stellar.expert/explorer/testnet/tx/57a6a01f2ab989d982ea2e21c08585cba09a2e26077f2d461089995fd07b5a84) (ledger `6140021`, time `1796723754`) |
| Deploy contract tx | [`1d3c284def688a8ead7f1a858221dc799f7a61770b42096e52fe25aa0b892edd`](https://stellar.expert/explorer/testnet/tx/1d3c284def688a8ead7f1a858221dc799f7a61770b42096e52fe25aa0b892edd) (ledger `6140022`, time `1796723759`) |
| Owner / Deployer (Alice) | `GDSNKV3LTASXSONRSQ3F6L4S3NBOTGPMQL7HCFOEUJP3M43SWTUS7TXL` |
| Referee (Bob) | `GD6ZZ64JOF5FILEUGJ5EOPQJRMGYJGQ4ZLVOSBBQPA3RI4V5BSJQQQ65` |
| Forfeit recipient | `GBEU34LA72VSPF3B4AR5ZPJOH3C7QGAQ5ZRDRL3TTHGCVOM52H73Q4CF` |
| Independent 4th settlement caller | `GBX2ODBT7MI7GM3NXYNZE77F6OMNFHBRY53IRLAKSOOAJBFZDDB526TO` |

Signing note: Scenarios A and B below were signed with Stellar CLI 30.0.1 using four dedicated Testnet-only identities funded via Friendbot and the public Testnet SDEX (`USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`). In addition, a real browser-extension signing walkthrough with **Varial Wallet** (the renamed Freighter extension, compatible with `@stellar/freighter-api` 6.0.1) connected to the local Next.js app against `CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES` signed and verified Pledge `#3` on-chain (`28847c60346d86a926422dade08aad4a43b468c793a8d20dcd0268e1d0a734ee`, ledger `6140853`, owner `GAJ3JRA4556DQM4SGA5NOVZSTIO7LKVOAYA4EACMCBAPQVWZ2WAU4MG6`, `1 USDC` locked into custody).

### Sanitized execution receipts

Raw RPC responses containing signed envelopes remain local and untracked under `target/`. Both four-account scenarios passed `scripts/read-testnet.sh` and `node web/scripts/verify-receipts.mjs`, which independently verified transaction `SUCCESS`, envelope hash, role source and Ed25519 signature, contract ID, invocation arguments, return value, inclusion order, ledger timing, USDC SAC transfer events and check-in attestation events. Pledge `#3` was independently verified against the same envelope, signature, invocation, return value (`3`), and SAC transfer checks.

| Scenario | Step & method | Signer role | Ledger (order) | Close time | Return / key event | Transaction hash |
|---|---|---|---|---|---|---|
| A · Pledge `#1` (1 USDC) | `create_pledge` (stake `10000000`, target `2`, deadline `1796725049`) | Owner (Alice, CLI) | `6140042` (`14`) | `1796723859` | `1`; SAC `transfer(Alice -> Custody, 10000000)`; `pledge_created` | [`fef944b9...da2526`](https://stellar.expert/explorer/testnet/tx/fef944b9b1e3efbc293cf06908bf3e900377624fc128aa9a33d418ce80da2526) |
| A · Pledge `#1` | `record_checkin` (`pledge_id: 1`, `sequence: 1`) | Referee (Bob, CLI) | `6140046` (`10`) | `1796723879` | `1`; `checkin_recorded(pledge_id: 1, completed: 1, referee: Bob, ts: 1796723879)` | [`00c8f3ca...7e0f55`](https://stellar.expert/explorer/testnet/tx/00c8f3ca161aa2e17388487beb337fc5e11e4ded15f4052dcec81f3e377e0f55) |
| A · Pledge `#1` | `record_checkin_with_proof` (`pledge_id: 1`, `sequence: 2`, `proof_hash: 1859963a...07d74`) | Referee (Bob, CLI) | `6140048` (`15`) | `1796723889` | `2`; `proof_checkin_recorded(pledge_id: 1, completed: 2, referee: Bob, ts: 1796723889, proof_hash: 1859963a75773a680f431c00c7a4f41cfcdc4ca5d8051a32178d2ac0a9e07d74)` | [`11d476b2...d1a7ea`](https://stellar.expert/explorer/testnet/tx/11d476b294f4f8f7180c15d9820ff1808016e1872403a4cbf802845d70d1a7ea) |
| A · Pledge `#1` | `claim_refund` (`pledge_id: 1`) | Owner (Alice, CLI) | `6140050` (`9`) | `1796723899` | `10000000`; SAC `transfer(Custody -> Alice, 10000000)`; `pledge_refunded`; terminal status `Completed` (`1`) | [`2102a3f7...97c397`](https://stellar.expert/explorer/testnet/tx/2102a3f7ed6001b1dacb6bb4ed34861109ee2e0f95e5b59567ceded29f97c397) |
| B · Pledge `#2` (2 USDC) | `create_pledge` (stake `20000000`, target `2`, deadline `1796724004`) | Owner (Alice, CLI) | `6140064` (`10`) | `1796723969` | `2`; SAC `transfer(Alice -> Custody, 20000000)`; `pledge_created` | [`d412e206...4467e2`](https://stellar.expert/explorer/testnet/tx/d412e206f0709919a202e5a74213e93521c8dccbccc0f417cff2785dff4467e2) |
| B · Pledge `#2` | `settle_forfeit` (`pledge_id: 2`, after deadline `1796724004`) | 4th caller (CLI) | `6140090` (`13`) | `1796724099` | `20000000`; SAC `transfer(Custody -> Recipient, 20000000)`; `pledge_forfeited`; terminal status `Forfeited` (`2`) | [`23a93456...89c8a1`](https://stellar.expert/explorer/testnet/tx/23a934565b9d31a1853134fbf128c7fcb66db09a5b90152686d0fc2abc89c8a1) |
| Browser · Pledge `#3` (1 USDC) | `create_pledge` (stake `10000000`, target `1`, deadline `1796728194`) | Browser owner (`GAJ3JRA...`, Varial / Freighter extension) | `6140853` (`20`) | `1796727914` | `3`; SAC `transfer(GAJ3JRA... -> Custody, 10000000)`; `pledge_created`; browser verified `#3` at ledger `6140853` | [`28847c60...a734ee`](https://stellar.expert/explorer/testnet/tx/28847c60346d86a926422dade08aad4a43b468c793a8d20dcd0268e1d0a734ee) |

### Exact USDC base-unit balances and replay rejections

| Checkpoint | Owner (`GDSNKV...`) | Custody (`CCU7RN...`) | Recipient (`GBEU34...`) | Pledge state |
|---|---:|---:|---:|---|
| Baseline (post-deploy) | `100,000,000` | `0` | `0` | — |
| After Pledge `#1` create | `90,000,000` (`-10,000,000`) | `10,000,000` (`+10,000,000`) | `0` | `#1 Active` (`0/2`) |
| After Pledge `#1` refund | `100,000,000` (`+10,000,000`) | `0` (`-10,000,000`) | `0` | `#1 Completed` (`2/2`) |
| After Pledge `#2` create | `80,000,000` (`-20,000,000`) | `20,000,000` (`+20,000,000`) | `0` | `#2 Active` (`0/2`) |
| After Pledge `#2` forfeit | `80,000,000` (`-20,000,000` vs baseline) | `0` (`-20,000,000`) | `20,000,000` (`+20,000,000`) | `#2 Forfeited` (`0/2`) |
| After replay simulations | `80,000,000` | `0` | `20,000,000` | No second payout |

Read-only simulations of `settle_forfeit --pledge-id 2` from the fourth caller, `claim_refund --pledge-id 2` from Alice, and `claim_refund --pledge-id 1` from Alice all failed with `HostError: Error(Contract, #6)` (`PledgeNotActive`).

### Independently reproduce the Testnet reads and receipt checks

While public RPC retains ledgers `6140042`–`6140090` (or against an archival Testnet RPC), any reviewer can verify the deployed WASM hash, live state, receipts and second-payout rejections with Stellar CLI 30.0.1, `jq`, `curl` and Node 22:

```bash
export PLEDGEKEEP_CONTRACT_ID='CCU7RN4Y3NETHIP5VEOOAYFPWUUQ22RBXK6HVYVM5PNUMB66LOPKK7ES'
export PLEDGEKEEP_WASM_HASH='efc15434b966b475db2f45c7397228a579d2233aef57d874367158de3e87ddf7'
export ALICE='GDSNKV3LTASXSONRSQ3F6L4S3NBOTGPMQL7HCFOEUJP3M43SWTUS7TXL'
export BOB='GD6ZZ64JOF5FILEUGJ5EOPQJRMGYJGQ4ZLVOSBBQPA3RI4V5BSJQQQ65'
export RECIPIENT='GBEU34LA72VSPF3B4AR5ZPJOH3C7QGAQ5ZRDRL3TTHGCVOM52H73Q4CF'
export CALLER='GBX2ODBT7MI7GM3NXYNZE77F6OMNFHBRY53IRLAKSOOAJBFZDDB526TO'

# Scenario A (1 USDC refund)
bash scripts/read-testnet.sh 1 \
  fef944b9b1e3efbc293cf06908bf3e900377624fc128aa9a33d418ce80da2526 \
  00c8f3ca161aa2e17388487beb337fc5e11e4ded15f4052dcec81f3e377e0f55 \
  11d476b294f4f8f7180c15d9820ff1808016e1872403a4cbf802845d70d1a7ea \
  2102a3f7ed6001b1dacb6bb4ed34861109ee2e0f95e5b59567ceded29f97c397
node web/scripts/verify-receipts.mjs refund 1 10000000 \
  fef944b9b1e3efbc293cf06908bf3e900377624fc128aa9a33d418ce80da2526 \
  00c8f3ca161aa2e17388487beb337fc5e11e4ded15f4052dcec81f3e377e0f55 \
  11d476b294f4f8f7180c15d9820ff1808016e1872403a4cbf802845d70d1a7ea \
  2102a3f7ed6001b1dacb6bb4ed34861109ee2e0f95e5b59567ceded29f97c397

# Scenario B (2 USDC missed-deadline forfeit by 4th account)
bash scripts/read-testnet.sh 2 \
  d412e206f0709919a202e5a74213e93521c8dccbccc0f417cff2785dff4467e2 \
  23a934565b9d31a1853134fbf128c7fcb66db09a5b90152686d0fc2abc89c8a1
node web/scripts/verify-receipts.mjs forfeit 2 20000000 \
  d412e206f0709919a202e5a74213e93521c8dccbccc0f417cff2785dff4467e2 \
  23a934565b9d31a1853134fbf128c7fcb66db09a5b90152686d0fc2abc89c8a1

# Second-payout rejections (all expect HostError: Error(Contract, #6))
stellar --no-cache contract invoke --id "$PLEDGEKEEP_CONTRACT_ID" --network testnet \
  --source "$CALLER" --send=no -- settle_forfeit --pledge-id 2
stellar --no-cache contract invoke --id "$PLEDGEKEEP_CONTRACT_ID" --network testnet \
  --source "$ALICE" --send=no -- claim_refund --pledge-id 2
stellar --no-cache contract invoke --id "$PLEDGEKEEP_CONTRACT_ID" --network testnet \
  --source "$ALICE" --send=no -- claim_refund --pledge-id 1
```

## Toolchain selection

Stellar CLI 28.1.0 built the SDK 29.0.1 contract but warned that its network settings reader did not cover Protocol 30. CLI 30.0.1 decoded the current Testnet settings and built an optimized artifact that passed the same host suite. The build records the CLI version in the artifact, so use the pinned CLI when reproducing a digest. Rust, Soroban SDK, JavaScript SDK, Freighter API and Node pins are unchanged from the baseline. [Stellar CLI release](https://github.com/stellar/stellar-cli/releases/tag/v30.0.1) · [Wallet API compatibility](https://github.com/stellar/freighter-developer-docs/blob/main/extension/installation.md)

## Historical runs

| Date | Revision | Scope and result |
|---|---|---|
| December 8, 2026 | `ad638054be80b161211cf4d97725509bf16c3a1e` | Baseline local rerun exited 0. It passed 21 native tests, one optimized WASM test, 17 frontend unit tests and three Chromium tests, plus formatting, linting, locked install, type checking and production build. |
| December 6, 2026 | `ad638054be80b161211cf4d97725509bf16c3a1e` | [Push run 47599115934](https://github.com/starboytiimz/pledgekeep/actions/runs/47599115934) passed. Its optimized WASM digest was `f215634b0207cf791243d2daf914605a047c6624ea4ad431be312553976ee033` with CLI 28.1.0. |
| December 1, 2026 | `d3da77338371e04015a3f577eba8a96bcb923e2c` | [Earlier hosted run 46675048817](https://github.com/starboytiimz/pledgekeep/actions/runs/46675048817) passed native tests and failed its direct Cargo WASM build. See the [historical baseline](BASELINE.md). |
