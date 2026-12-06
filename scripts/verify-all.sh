#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
export NEXT_TELEMETRY_DISABLED=1
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-2}"

git rev-parse HEAD
git status --short
rustc --version
stellar --version
node --version
npm --version

for script in scripts/*.sh; do
    bash -n "$script"
done

cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
bash scripts/build-wasm.sh
export PLEDGEKEEP_WASM="$PWD/target/verified-wasm/pledgekeep.wasm"
cargo test --locked wasm_flagship_settlement_matrix -- --ignored
stellar contract info hash --wasm "$PLEDGEKEEP_WASM"

npm --prefix web ci
npm --prefix web run typecheck
npm --prefix web run lint
npm --prefix web test
if [[ -z "${PLEDGEKEEP_CHROME:-}" && ! -x /usr/bin/google-chrome ]]; then
    node web/node_modules/playwright-core/cli.js install chromium
fi
npm --prefix web run test:browser
npm --prefix web run build -- --webpack

git diff --check
