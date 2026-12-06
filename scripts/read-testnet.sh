#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
mkdir -p target
: "${PLEDGEKEEP_CONTRACT_ID:?Set to the verified PledgeKeep Testnet contract address}"
: "${ALICE:?Set to Alice's Testnet public key}"
: "${RECIPIENT:?Set to the forfeit recipient's Testnet public key}"
rpc=https://soroban-testnet.stellar.org
network='Test SDF Network ; September 2015'
asset_id="$(stellar contract id asset --asset USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 \
    --rpc-url "$rpc" --network-passphrase "$network")"

read_contract() {
    local id="$1"
    shift
    stellar --no-cache --quiet contract invoke --id "$id" --rpc-url "$rpc" --network-passphrase "$network" \
        --source "$ALICE" --send=no -- "$@"
}

printf 'Network: %s\nPledgeKeep: %s\nUSDC SAC: %s\n' "$network" "$PLEDGEKEEP_CONTRACT_ID" "$asset_id"
printf 'Settings: '
read_contract "$PLEDGEKEEP_CONTRACT_ID" settings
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
    curl --silent --show-error --fail-with-body --max-time 20 "$rpc" -H 'Content-Type: application/json' \
        --data "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"getTransaction\",\"params\":{\"hash\":\"$hash\"}}" \
        | tee "target/testnet-$hash.json" \
        | jq -e --arg expected "$hash" '{status: .result.status, ledger: .result.ledger, hash: .result.txHash} | select(.status == "SUCCESS" and .hash == $expected)'
done
