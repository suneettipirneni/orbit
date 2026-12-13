#!/bin/bash
set -eu
cd "$(dirname "$0")"
: "${1:?Pass the UDID of an available iOS simulator}"
PLATFORM_NAME=iphonesimulator bash build-engine.sh
lib="$PWD/../../packages/anki-core/native/target/aarch64-apple-ios-sim/release"
cd modules/orbit-anki
xcodebuild test -scheme OrbitAnki -destination "id=$1" -parallel-testing-enabled NO \
  LIBRARY_SEARCH_PATHS="\$(inherited) $lib"
