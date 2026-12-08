# Contributing to PledgeKeep

Clone the repository and install [rustup](https://rustup.rs/), [Stellar CLI 30.0.1](https://github.com/stellar/stellar-cli/releases/tag/v30.0.1) and Node 22.23.5. The repository pins Rust 1.95.0, rustfmt, Clippy and `wasm32v1-none`. CI runs on Ubuntu 24.04. First-time setup downloads locked dependencies. Browser tests use Google Chrome when available or install Chromium through Playwright.

```bash
./scripts/verify-all.sh
```

Run individual checks while developing.

```bash
# Contract source and tests
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
./scripts/build-wasm.sh
PLEDGEKEEP_WASM="$PWD/target/verified-wasm/pledgekeep.wasm" \
  cargo test --locked wasm_ -- --ignored

# Frontend
npm --prefix web ci
npm --prefix web run typecheck
npm --prefix web run lint
npm --prefix web test
npm --prefix web run test:browser
npm --prefix web run build -- --webpack
```

Run `node web/node_modules/playwright-core/cli.js install chromium` before the browser test if Chrome is unavailable. Use `npm --prefix web run dev` for development. Follow the [Testnet procedure](docs/DEPLOYMENT.md) to set the deployment address and WASM hash for live wallet interaction.

For contract changes, verify actor authorization, boundary timestamps, token balances and rollback. Add a regression case when changing custody or state transitions. For frontend changes, keep wallet approval, RPC submission, execution success and verified state distinct. Tests for signing or confirmation should use [the existing controlled transports](web/tests/stellar-fixture.mjs) unless exercising a documented Testnet scenario.

Report reproducible defects through [GitHub Issues](https://github.com/starboytiimz/pledgekeep/issues). Include the commit and minimal reproduction, and use [private reporting guidance](docs/SECURITY.md) for sensitive defects. Keep wallet keys, signed envelopes and private goal material outside the repository.

## Future contributions

| Area | Acceptance criteria |
|---|---|
| Public-node archival recovery | Exercise eviction and restoration of the pledge, owner index and instance/code on a node with the appropriate protocol. Record fresh simulation, restored TTL, one successful payout and balances after a second invocation is rejected. |
| Check-in history | Show stored pledge events with ledger time, sequence, referee and optional commitment. Indicate when the provider's retained history is incomplete. |
| Receipt recovery after RPC retention | Verify a pending hash with an operator-configured archival RPC and retain the original expected invocation and transfer checks. |
