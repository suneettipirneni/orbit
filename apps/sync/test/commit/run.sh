#!/bin/bash
# Run after the normal Mac and iOS builds. Link separate test writers so
# neither shipping binary needs an environment variable or a crash switch.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
: "${ORBIT_SYNC_SIMULATOR:?Choose an available iOS simulator UDID}"
export ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
export DESCRIPTORS_BIN="$PWD/packages/anki-core/.cache/descriptors.bin"
export IPHONEOS_DEPLOYMENT_TARGET=18.0

# The Rust dependencies can use the usual target cache. Redirect only
# the final link step into the ignored test directory. Give the copied
# bridge a package scope that resolves the addon to the probe itself.
probe="$PWD/packages/anki-core/.cache/commit-probe"
mkdir -p "$probe/src" "$probe/dist" "$probe/native/patches"
cp packages/anki-core/native/patches/strip-replica.sql "$probe/native/patches/"
cp packages/anki-core/package.json "$probe/"
cp packages/anki.js/src/{index.ts,portable.ts} "$probe/src/"
(
  cd packages/anki-core
  build=(cargo rustc --target-dir native/target --manifest-path native/Cargo.toml --locked --release --features commit-probe)
  "${build[@]}" -- --emit="link=$probe/dist/orbit-anki.node"
  "${build[@]}" --target aarch64-apple-ios-sim --crate-type staticlib -- --emit="link=$probe/liborbit_anki.a"
)

# Use the simulator SDK and the app's Swift sources. Only the two
# Expo-dependent UI files are outside the collection test target.
module="$PWD/apps/mobile/modules/orbit-anki"
sources=()
for source in "$module"/ios/*.swift; do
  case "$source" in
    */OrbitAnkiModule.swift|*/CardSearchView.swift) continue ;;
  esac
  sources+=("$source")
done
xcrun --sdk iphonesimulator swiftc -swift-version 6 -parse-as-library \
  -target arm64-apple-ios18.0-simulator -D SWIFT_PACKAGE -I "$module/COrbit" \
  -L "$probe" -liconv -lc++ -lz -framework Security -framework SystemConfiguration \
  "${sources[@]}" apps/sync/test/commit/GradeWriter.swift -o "$probe/GradeWriter"

# Leave an already-running simulator alone. Restore a stopped device to
# its original state on exit, including when an assertion fails.
if ! xcrun simctl list devices booted | grep -F "($ORBIT_SYNC_SIMULATOR)" >/dev/null; then
  xcrun simctl boot "$ORBIT_SYNC_SIMULATOR"
  trap 'xcrun simctl shutdown "$ORBIT_SYNC_SIMULATOR"' EXIT
fi
xcrun simctl bootstatus "$ORBIT_SYNC_SIMULATOR"
node --test apps/sync/test/commit/restart.test.ts
