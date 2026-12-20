#!/bin/bash
set -euo pipefail

archive=${1:?Expected an Orbit xcarchive}
frameworks="$archive/Products/Applications/Orbit.app/Frameworks"
symbols="$archive/dSYMs"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Keep the release dSYM artifacts in sync with the locked native dependencies.
# These tarballs also contain simulator slices with different UUIDs.
rn=$(node -p "require('./apps/mobile/node_modules/react-native/package.json').version")
hermes=$(node -p "require('./apps/mobile/node_modules/react-native/package.json').dependencies['hermes-compiler']")
maven=https://repo.maven.apache.org/maven2/com/facebook
react="$maven/react/react-native-artifacts/$rn/react-native-artifacts-$rn-reactnative"

verify() {
  local name=$1 bundle=$2
  local binary="$frameworks/$name.framework/$name"
  local dwarf="$bundle/Contents/Resources/DWARF/$name"
  local expected actual
  expected=$(dwarfdump --uuid "$binary" | awk '$3 == "(arm64)" {print $2}')
  actual=$(dwarfdump --uuid "$dwarf" | awk '$3 == "(arm64)" {print $2}')
  if [[ -z "$expected" || "$actual" != "$expected" ]]; then
    echo "Mismatched dSYM for $name (expected $expected, got $actual)" >&2
    return 1
  fi
  otool -l "$dwarf" | grep 'sectname __debug_info' >/dev/null
  echo "$name: $actual"
}

install_symbols() {
  local name=$1 source=$2 hash=$3 slice=$4
  local bundle="$name.framework.dSYM"
  if [[ -d "$symbols/$bundle" ]]; then
    verify "$name" "$symbols/$bundle"
    return
  fi
  if [[ "$source" == https:* ]]; then
    curl -fsSL --retry 3 "$source" -o "$work/$name.tar.gz"
    source="$work/$name.tar.gz"
  fi
  printf '%s  %s\n' "$hash" "$source" | shasum -a 256 -c -
  tar -xzf "$source" -C "$work" "$slice/$bundle"
  verify "$name" "$work/$slice/$bundle"
  ditto "$work/$slice/$bundle" "$symbols/$bundle"
}

install_symbols ExpoCameraBarcodeScanning \
  apps/mobile/node_modules/expo-camera/prebuilds/output/release/xcframeworks/ExpoCameraBarcodeScanning.tar.gz \
  6e595d1b04541822c7b731d6ce94d023b137c297f33a818f77ed90d9b9827d93 \
  ExpoCameraBarcodeScanning.xcframework/ios-arm64/dSYMs
install_symbols React "$react-core-dSYM-release.tar.gz" \
  7f3515101045033d88afe49254abd6c4bb1e1909f6a5f2983edc66828a06b792 ./ios-arm64
install_symbols ReactNativeDependencies "$react-dependencies-dSYM-release.tar.gz" \
  5ba01cc4d501ccadf2c69ff0f4820a8c0ccf8be6a092fd5475bbaf04a25c31ab ./ios-arm64
install_symbols hermesvm "$maven/hermes/hermes-ios/$hermes/hermes-ios-$hermes-hermes-framework-dSYM-release.tar.gz" \
  0973e439e6efad0ee83177d2b10f95fb51a8e10449c1e5896a15eb643e01e12e ./iphoneos
