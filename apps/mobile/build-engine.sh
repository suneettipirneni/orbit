#!/bin/bash
set -eu
cd "$(dirname "$0")/../../packages/anki-core"
export PATH="/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:$HOME/.cargo/bin:/usr/local/bin:$PATH"
case "${PLATFORM_NAME:-iphonesimulator}" in
  iphonesimulator) target=aarch64-apple-ios-sim ;;
  iphoneos) target=aarch64-apple-ios ;;
  *) exit 1 ;;
esac
# CocoaPods script phases may run without the shell's Node version manager.
if [[ -n "${PODS_ROOT:-}" && -f "$PODS_ROOT/../.xcode.env.local" ]]; then
  source "$PODS_ROOT/../.xcode.env.local"
fi
"${NODE_BINARY:-node}" ../../tools/anki-build/build.ts --prepare-only
unset SDKROOT DEVELOPER_SDK_DIR TOOLCHAINS MACOSX_DEPLOYMENT_TARGET CC CXX LD CFLAGS CXXFLAGS
export DESCRIPTORS_BIN="$PWD/.cache/descriptors.bin"
export IPHONEOS_DEPLOYMENT_TARGET=18.0
cargo rustc --target-dir native/target --manifest-path native/Cargo.toml --locked --target "$target" --crate-type staticlib --release
if [[ -n "${BUILT_PRODUCTS_DIR:-}" ]]; then
  cp "native/target/$target/release/liborbit_anki.a" "$BUILT_PRODUCTS_DIR/"
fi
