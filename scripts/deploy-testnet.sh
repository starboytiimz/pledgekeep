#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
: "${STELLAR_SOURCE:?Set STELLAR_SOURCE to a funded Testnet CLI identity alias}"

rpc=https://soroban-testnet.stellar.org
network='Test SDF Network ; September 2015'
asset=USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
asset_id="$(stellar contract id asset --asset "$asset" --rpc-url "$rpc" --network-passphrase "$network")"

bash scripts/build-wasm.sh
wasm=target/verified-wasm/pledgekeep.wasm
expected="$(stellar contract info hash --wasm "$wasm")"
contract="$(stellar contract deploy --source "$STELLAR_SOURCE" --rpc-url "$rpc" --network-passphrase "$network" \
    --wasm "$wasm" --optimize=false -- --asset "$asset_id")"
observed="$(stellar contract info hash --id "$contract" --rpc-url "$rpc" --network-passphrase "$network")"
if [[ "$observed" != "$expected" ]]; then
    printf 'WASM hash mismatch for deployed contract %s\n' "$contract" >&2
    exit 1
fi

printf 'Testnet WASM SHA-256 %s\nUSDC SAC %s\nNEXT_PUBLIC_PLEDGEKEEP_CONTRACT_ID=%s\nNEXT_PUBLIC_PLEDGEKEEP_WASM_HASH=%s\n' \
    "$observed" "$asset_id" "$contract" "$expected"
