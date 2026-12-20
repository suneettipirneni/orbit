#!/bin/bash
# Run the Swift collection actor against its real Rust C ABI on a Mac.
# Swift calls the library directly, without a simulator or app identity.
set -euo pipefail
cd "$(dirname "$0")/../../packages/anki-core"
node ../../tools/anki-build/build.ts --prepare-only
export DESCRIPTORS_BIN="$PWD/.cache/descriptors.bin"
export MACOSX_DEPLOYMENT_TARGET=15.0
# Keep the test archive and its deployment target separate from desktop
# dependencies built against the developer's current macOS version.
target="$(rustc -vV | awk '/^host:/ {print $2}')"
cargo rustc --target-dir native/target --target "$target" --manifest-path native/Cargo.toml --locked --features swift-host \
  --crate-type staticlib --release

# Cargo's release directory also contains the Node dylib with the same
# base name. Give Swift only the static archive. Include its digest in
# the link command so a Rust-only edit invalidates SwiftPM's cached link.
archive="$PWD/native/target/$target/release/liborbit_anki.a"
cd ../../apps/mobile/modules/orbit-anki
link="$PWD/.build/swift-host/$(shasum -a 256 "$archive" | cut -d ' ' -f1)"
mkdir -p "$link"
ln -sf "$archive" "$link/liborbit_anki.a"
exec swift test -c release -Xswiftc -DORBIT_HOST_TESTS -Xlinker -L"$link" --no-parallel "$@"
