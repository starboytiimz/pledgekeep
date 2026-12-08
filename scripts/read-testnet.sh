#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077
mkdir -p target
: "${PLEDGEKEEP_CONTRACT_ID:?Set to the verified PledgeKeep Testnet contract address}"
: "${PLEDGEKEEP_WASM_HASH:?Set to the reviewed optimized WASM SHA-256}"
: "${ALICE:?Set to Alice's Testnet public key}"
: "${RECIPIENT:?Set to the forfeit recipient's Testnet public key}"
rpc=https://soroban-testnet.stellar.org
network='Test SDF Network ; September 2015'
asset_id="$(stellar contract id asset --asset USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 \
    --rpc-url "$rpc" --network-passphrase "$network")"
observed="$(stellar contract info hash --id "$PLEDGEKEEP_CONTRACT_ID" --rpc-url "$rpc" --network-passphrase "$network")"
if [[ "$observed" != "$PLEDGEKEEP_WASM_HASH" ]]; then
    printf 'The deployed WASM hash differs from the reviewed artifact.\n' >&2
    exit 1
fi

read_contract() {
    local id="$1"
    shift
    stellar --no-cache --quiet contract invoke --id "$id" --rpc-url "$rpc" --network-passphrase "$network" \
        --source "$ALICE" --send=no -- "$@"
}

printf 'Network: %s\nPledgeKeep: %s\nUSDC SAC: %s\nWASM SHA-256: %s\n' "$network" "$PLEDGEKEEP_CONTRACT_ID" "$asset_id" "$observed"
settings="$(read_contract "$PLEDGEKEEP_CONTRACT_ID" settings)"
jq -e --arg asset "$asset_id" 'type == "array" and length == 3 and .[0] == $asset' <<< "$settings" > /dev/null
printf 'Settings: %s\n' "$settings"
printf 'Owner USDC base units: '
read_contract "$asset_id" balance --id "$ALICE"
printf 'Custody USDC base units: '
read_contract "$asset_id" balance --id "$PLEDGEKEEP_CONTRACT_ID"
printf 'Recipient USDC base units: '
read_contract "$asset_id" balance --id "$RECIPIENT"

if [[ -n "${1:-}" ]]; then
    printf 'Pledge and close time: '
    read_contract "$PLEDGEKEEP_CONTRACT_ID" get_pledge_view --pledge-id "$1"
fi

for hash in "${@:2}"; do
    if [[ ! "$hash" =~ ^[0-9a-f]{64}$ ]]; then
        printf 'Invalid transaction hash: %s\n' "$hash" >&2
        exit 1
    fi
    printf 'Transaction %s\n' "$hash"
    receipt="$(curl --silent --show-error --fail-with-body --max-time 20 "$rpc" -H 'Content-Type: application/json' \
        --data "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getTransaction\",\"params\":{\"hash\":\"$hash\"}}" \
    )"
    jq -e --arg expected "$hash" '{status: .result.status, ledger: .result.ledger, hash: .result.txHash} | select(.status == "SUCCESS" and .hash == $expected)' <<< "$receipt"
    receipt_file="$(mktemp "target/.testnet-receipt.XXXXXXXX")"
    printf '%s\n' "$receipt" > "$receipt_file"
    mv "$receipt_file" "target/testnet-$hash.json"
done
