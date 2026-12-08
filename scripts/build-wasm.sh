#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
version="$(stellar --version)"
if [[ "$version" != 'stellar 30.0.1 ('* ]]; then
    printf 'Stellar CLI 30.0.1 is required to reproduce the reviewed WASM. Found %s\n' "${version%%$'\n'*}" >&2
    exit 1
fi
stellar contract build --locked --optimize=true --out-dir target/verified-wasm
