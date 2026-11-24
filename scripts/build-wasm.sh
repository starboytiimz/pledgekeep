#!/usr/bin/env bash
set -euo pipefail

echo "Building PledgeKeep Soroban contract WASM..."
cargo build --manifest-path contracts/pledgekeep/Cargo.toml --target wasm32v1-none --release
echo "WASM ready at target/wasm32v1-none/release/pledgekeep.wasm"
