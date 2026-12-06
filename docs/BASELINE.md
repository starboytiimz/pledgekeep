# Baseline at d3da77338371e04015a3f577eba8a96bcb923e2c

Inspected clean `main`, tracking `origin/main`, with remote `git@github-timi:starboytiimz/pledgekeep.git`. The parent AGENTS.md applied. The baseline had no repository-local AGENTS.md, CONTRIBUTING.md, license file, Rust toolchain pin or npm lockfile.

Cargo.lock resolves Soroban SDK 29.0.1. Available tools were Rust 1.95.0 with wasm32v1-none, Stellar CLI 28.1.0, Node 22.23.5 and npm 10.9.9. The frontend declared Stellar JS SDK ^13.1.0, Next ^15.1.0 and React ^19.0.0. Public Stellar Testnet RPC reported protocol 30. GitHub listed zero repository deployment records. No independent deployment ID or chain evidence was found.

The browser creates a local pledge using a fake signer and fake asset. Check-in, refund and forfeit handlers mutate that local state and queue a receipt. A separate receipt button tries to prepare and sign the invocation with an old injected Freighter interface, uses a hard-coded account and stops at submission status. Sync simulates a hard-coded fake owner and pledge ID without decoding or rendering the result. The separate create/referee components are unused.

| Product claim | Implementation location | Existing test | Missing proof | Status |
|---|---|---|---|---|
| Wallet connection and network | web/src/lib/wallet.ts | None | Real connected account and network matching | MISSING |
| Create and lock USDC | create_pledge, page.tsx | Host SAC balance debit | Asset enforcement and browser-to-ledger evidence | MOCKED |
| Referee verification | record_checkin, page.tsx | Count and missing-auth host failure | Browser signer and confirmed state | PARTIAL |
| Owner refund | claim_refund, page.tsx | Host refund and missing-auth failure | Browser execution and independent read | PARTIAL |
| Permissionless forfeiture | settle_forfeit, page.tsx | Host recipient balance with auth mocked | Real unrelated transaction source and browser execution | PARTIAL |
| Proof commitment | record_checkin_with_proof | Latest hash round-trip and generic event check | Per-attestation hash and referee identity | PARTIAL |
| Storage retained through lifecycle | create and selected mutations | None | Ledger advancement, instance/code and owner index policy | MISSING |
| Confirmed RPC synchronization | fetchPledgeRpc, submitPledgeCall | String assertions | Decoded, verified state and terminal transaction results | MOCKED |
| CI verifies documented build | .github/workflows/ci.yml | Hosted baseline run | Stellar CLI build, frontend and integration checks | FAILED |
| Testnet flagship | scripts/deploy-testnet.sh | None | Deployment identity, actual receipts, independent balances | MISSING |

Contract defects include caller-selected tokens, excess check-ins, unlimited deadline extensions including after expiry, unchecked referee replacement at expiry, unilateral cancellation and recipient changes, and an overloaded forfeit path that refunds completed pledges without owner authorization. TTL renewal covers only some pledge writes, applies to the owner index at creation, and ignores instance/code. The proof event omits the hash and referee. The README claims live progress and a complete verification command. The ten host tests cover contract behavior. The three passing Node tests only check duplicated arithmetic and source strings.

`node --test web/src/lib/*.test.mjs` passed 3/3 at baseline. GitHub's [baseline run](https://github.com/starboytiimz/pledgekeep/actions/runs/46675048817) passed the host test step and failed the direct Cargo WASM step because SDK 29.0.1 requires Stellar CLI build-time spec processing. The old deploy script had no asset constructor or evidence capture. The old verification script assumed a machine-specific cache and removed snapshot directories.

## December 6 continuation

The clean baseline above describes the committed revision. This continuation started on the same SHA with 29 modified or deleted tracked paths and 15 untracked paths. The existing local work already provided a contract-backed dashboard, SAC custody, check-in events, initial TTL renewal and a WASM test matrix. The gaps in the working tree included a missing pledge review, stale views on account changes, no browser regression suite for signing, no deployed-code comparison in the browser, and payout confirmation without checking the transfer event.

The implementation checklist for this continuation was to complete the wallet and dashboard flow, verify signed receipts and terminal states, cover storage through the maximum duration, test actual browser interactions, put those tests in CI, provide independent Testnet receipt checks and update the evidence record. Hosted CI, deployment, real wallet signatures and pilot results require separate evidence.
