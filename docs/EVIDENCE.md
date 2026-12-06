# Verification and evidence

PledgeKeep is a Stellar Testnet goal commitment app. The owner locks Testnet USDC, a referee records check-ins, and the contract enforces refund or forfeiture based on the count and deadline.

## Reproduce locally

Use Rust 1.95.0, Stellar CLI 28.1.0 and Node 22.23.5. The CLI build supplies the spec processing required by Soroban SDK 29.0.1. Cargo and npm dependencies are locked. The first run needs access to the dependency registries. Toolchain versions and resolved dependencies are recorded, while clean builds across different hosts have not been compared.

```bash
./scripts/verify-all.sh
```

The script checks formatting, Rust linting, native host tests, the optimized WASM build, the WASM lifecycle matrix, the frontend dependency install, type checking, linting, frontend behavioral tests, the rendered Chromium workflow and the production build. The browser tests run in an isolated Next.js directory and intercept wallet messages and RPC requests.

For the contract checks and interface alone:

```bash
cargo test --workspace --locked
bash scripts/build-wasm.sh
PLEDGEKEEP_WASM="$PWD/target/verified-wasm/pledgekeep.wasm" \
  cargo test --locked wasm_flagship_settlement_matrix -- --ignored
stellar contract info interface --wasm target/verified-wasm/pledgekeep.wasm --output rust
stellar contract info hash --wasm target/verified-wasm/pledgekeep.wasm
```

The matrix registers the actual built bytes in a Soroban host and uses an isolated Stellar Asset Contract. It spans every observed check-in count for targets one through three, and tests two mutually exclusive payout outcomes, source authorization expectations, exact balances and replay rejection. The native suite separately checks boundary timestamps, term changes, asset rejection, failed transfer rollback, emitted commitments and storage TTL under ledger advancement.

To open the app locally:

```bash
npm --prefix web ci
npm --prefix web run dev
```

With no contract ID, the browser displays a configuration error and offers no transaction controls. For real wallet and chain interaction, follow the [Testnet procedure](DEPLOYMENT.md) with a verified deployment ID and funded accounts. The procedure covers the complete browser workflow and independent reads of the resulting asset balances and RPC receipts.

## Claim and proof

| Claim | Inspection point | Proof boundary |
|---|---|---|
| Actual custody, refund and forfeiture | [Contract](../contracts/pledgekeep/src/lib.rs), [behavior tests](../contracts/pledgekeep/src/test.rs) | Soroban host with an isolated asset. Testnet transfer receipts are pending. |
| Correct wallet, invocation, and confirmation handling | [Wallet](../web/src/lib/wallet.ts), [client](../web/src/lib/soroban.ts), [client tests](../web/src/lib/soroban.test.mjs) | Real Stellar SDK encoding and signing with an RPC test double. Chromium tests drive the rendered application with controlled wallet messages and RPC responses. A real extension signature is pending. |
| Supported asset is Circle Testnet USDC | Contract constructor, browser asset derivation, deployment script | CLI derivation and a read-only Testnet `decimals` call confirmed the asset address and seven-decimal scale. The call relates to Circle's asset contract. |
| Check-in history can be verified | [Events](../contracts/pledgekeep/src/events.rs) and host event tests | Each emitted proof event binds the pledge ID, sequence, referee, timestamp and hash. Event history retention depends on provider. |
| CI runs the relevant suite | [Workflow](../.github/workflows/ci.yml) | Workflow runs the local verification script. GitHub execution of these working-tree changes is pending. |

## December 6 working tree

`./scripts/verify-all.sh` exited 0 on the local working tree based on `d3da77338371e04015a3f577eba8a96bcb923e2c`. The run used Rust 1.95.0, Stellar CLI 28.1.0, Node 22.23.5 and npm 10.9.9.

| Check | Result |
|---|---|
| Shell syntax, Rust formatting, Clippy and whitespace | Passed |
| Native Soroban behavior | 21 passed, 0 failed. The optimized WASM test runs separately. |
| Optimized WASM and host integration | Build passed. The nine-case settlement matrix passed. |
| Locked frontend install, type checking, lint and production build | Passed. npm reported zero vulnerabilities for the installed tree. |
| Frontend unit tests | 17 passed, 0 failed. |
| Chromium dashboard tests | 3 passed, 0 failed. They cover wallet and RPC failure states, pending receipt recovery after reload, account switching and both payout outcomes through controlled transports. |

A separate Chromium check opened the production build with empty deployment configuration. It displayed the configuration error and exposed zero wallet controls.

The optimized artifact is 16,263 bytes at `target/verified-wasm/pledgekeep.wasm`. Its SHA-256 is `f215634b0207cf791243d2daf914605a047c6624ea4ad431be312553976ee033`. The local log is `target/verify-2026-12-06.log`.

| Proof state | Evidence |
|---|---|
| Locally tested | Native Soroban tests exercise owner and referee authorization, fee-payer-independent forfeiture, one-time transfers, rollback and ledger advancement. The optimized WASM runs the refund/forfeit matrix against a host Stellar Asset Contract. |
| CI tested | The latest hosted run belongs to committed `d3da773` and failed. The revised workflow targets all pushes and pull requests. A hosted result for the uncommitted changes is unavailable. [GitHub run](https://github.com/starboytiimz/pledgekeep/actions/runs/46675048817) |
| Testnet executed | Read-only calls to the public RPC returned protocol 30 and seven decimals for the Circle USDC SAC. |
| Independently verified | The SDK derivation and CLI read resolve the asset identity. There are no independently verified PledgeKeep Testnet settlements. |
| Not yet verified | PledgeKeep deployment address and WASM match on Testnet, real Freighter signatures, both Testnet payout receipts and participant demand. |

A reviewer can verify the public asset with:

```bash
stellar contract id asset --network testnet --asset USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
stellar --no-cache contract invoke --network testnet --send=no \
  --id CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA \
  --source GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 -- decimals
```

The [Testnet procedure](DEPLOYMENT.md) covers each balance snapshot, transaction and role. Its offline receipt checker accepts the raw RPC files collected by the independent read script. It checks the signed operation and payment evidence against the supplied public roles, pledge and stake. The browser test suite exercises this checker using labeled fixtures.

## December 1 historical verification log

The counts and WASM digest in this section belong to the earlier working tree.

See [the baseline report](BASELINE.md) for the starting SHA and the hosted baseline failure. The implementation was verified from a local working tree based on `d3da77338371e04015a3f577eba8a96bcb923e2c`. The hosted run at that SHA reflects the prior code.

The public Testnet RPC reported protocol 30. A read-only call to the Circle USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` returned `7` from `decimals`. This checkout has no PledgeKeep Testnet address or transaction receipts. The [Testnet procedure](DEPLOYMENT.md) specifies how to produce that evidence.

| Check | Exact command | Observed result |
|---|---|---|
| Full local suite | `npm_config_cache="$PWD/.npm-cache" ./scripts/verify-all.sh` | Pass. Used a writable npm cache in this workspace. |
| Rust formatting | `cargo fmt --all -- --check` | Pass. |
| Rust lint | `cargo clippy --workspace --all-targets --locked -- -D warnings` | Pass. |
| Native behavior | `cargo test --workspace --locked` | 17 passed. The WASM test runs separately. |
| Optimized build | `bash scripts/build-wasm.sh` | Pass. The 15,986-byte artifact is at `target/verified-wasm/pledgekeep.wasm`. |
| WASM lifecycle | `PLEDGEKEEP_WASM="$PWD/target/verified-wasm/pledgekeep.wasm" cargo test --locked wasm_flagship_settlement_matrix -- --ignored` | Pass. Nine settlement cases and ledger advancement for code TTL. |
| WASM interface and hash | `stellar contract info interface --wasm target/verified-wasm/pledgekeep.wasm --output rust` and `sha256sum target/verified-wasm/pledgekeep.wasm` | Pass. The artifact exposes the flagship functions. SHA-256 is `4fce28b8da4d4ccf415d8bb05f2c3ca3fa542040c73abd6653930e30564f04f1`. |
| Locked frontend install | `npm --prefix web ci` | Pass. The registry audit reported zero advisories when run. |
| Frontend verification | `npm --prefix web run typecheck`, `npm --prefix web run lint`, and `npm --prefix web test` | Pass. All 14 tests used actual source modules. RPC responses and the signing account were controlled by test fixtures. |
| Frontend production build | `npm --prefix web run build -- --webpack` | Pass. |
| Browser without extension | `npm --prefix web run dev -- --webpack --hostname 127.0.0.1 --port 4147` with the Circle SAC address as the configuration fixture, then Playwright Chromium | Pass for the disconnected path. Clicking **Connect Freighter** with no wallet extension displayed **Install or unlock Freighter**. The development page logged a missing favicon. |
| Browser without deployment configuration | `node ./web/node_modules/next/dist/bin/next start web --hostname 127.0.0.1 --port 4148` and Playwright Chromium | Pass. The production build showed the configuration error and exposed no wallet or signing controls. |
| Testnet asset read | `stellar --no-cache contract invoke --id CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA --source GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 --network testnet --send=no -- decimals` | Pass. The asset returned 7. A separate JS SDK simulation returned the same value at Testnet ledger 6024674. |

Early work exposed the SDK v17 XDR interface changes, a test asset fixture missing its issuer revocation flag, and Clippy errors. The client, fixture and lint failures were corrected and rerun. The review also found advisories in the earlier Next.js dependency tree. Updating Next.js and regenerating the lockfile cleared the npm audit findings. The raw local suite log is under `target/verify-all.log`.

The supplemental RustSec scan used database revision `8b46c1a` and ran `cargo deny --locked --offline --target x86_64-unknown-linux-gnu --config target/rust-advisories.toml check advisories`. The scan returned failure. Updating the Soroban host's direct Curve25519 resolution from 5.0.0 to 5.1.0 removed that finding for the direct dependency. The follow-up still flagged the host's 4.1.3 Ed25519 dependency, its `crypto-bigint` timing advisory and the unmaintained `paste` macro. The remaining findings and scope are documented in [security](SECURITY.md). Full scan output is under `target/rust-advisories.log`.

The Linux Stellar CLI release archive used by CI passed its pinned SHA-256 check. The extracted executable reported Stellar CLI 28.1.0. This was a local installer check. The updated GitHub Actions workflow still needs a hosted run.
