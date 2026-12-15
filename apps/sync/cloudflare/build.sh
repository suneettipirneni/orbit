#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
cargo build --locked --release --lib --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir cloudflare/dist target/wasm32-unknown-unknown/release/orbit_sync.wasm
