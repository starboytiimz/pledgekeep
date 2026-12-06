#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
stellar contract build --locked --optimize=true --out-dir target/verified-wasm
