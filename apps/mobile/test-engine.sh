#!/bin/bash
set -eu
cd "$(dirname "$0")"
: "${1:?Pass the UDID of an available iOS simulator}"
PLATFORM_NAME=iphonesimulator bash build-engine.sh
lib="$PWD/../../packages/anki-core/native/target/aarch64-apple-ios-sim/release"
cd modules/orbit-anki
if [[ -n "${TEST_RUNNER_ORBIT_TEST_SEED:-}" ]]; then
  exec bash test-host/run.sh "$1"
fi
xcodebuild test -scheme OrbitAnki -destination "id=$1" -parallel-testing-enabled NO \
  LIBRARY_SEARCH_PATHS="\$(inherited) $lib"
