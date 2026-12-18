#!/bin/bash
# Run from a checkout with the generated Expo workspace and installed
# pods. Only the test runner gets a local control URL. The Release app
# is the same bundle you can install by hand on a simulator.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
root="$PWD/packages/anki-core/.cache/mobile-UI"
export ORBIT_SYNC_UI_PROJECT="$root/OrbitUI.xcodeproj"
export ORBIT_SYNC_UI_APP="$root/Build/Products/Release-iphonesimulator/Orbit.app"
export ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
mkdir -p "$root"
if [[ -d "$(brew --prefix cocoapods)/libexec" ]]; then
  GEM_HOME="$(brew --prefix cocoapods)/libexec" "$(brew --prefix ruby)/bin/ruby" \
    apps/sync/test/mobile-ui/project.rb "$ORBIT_SYNC_UI_PROJECT"
else
  ruby apps/sync/test/mobile-ui/project.rb "$ORBIT_SYNC_UI_PROJECT"
fi
if [[ "${1:-}" != "--skip-build" ]]; then
  xcodebuild build -workspace apps/mobile/ios/Orbit.xcworkspace -scheme Orbit \
    -configuration Release -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$root" ARCHS=arm64 ONLY_ACTIVE_ARCH=YES \
    COMPILER_INDEX_STORE_ENABLE=NO DEBUG_INFORMATION_FORMAT=dwarf
fi
node --test apps/sync/test/mobile-ui/study.test.ts
