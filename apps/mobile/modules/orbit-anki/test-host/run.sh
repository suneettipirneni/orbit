#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
# Use the copy of xcodeproj that ships with CocoaPods on Homebrew.
if command -v brew >/dev/null && [[ -d "$(brew --prefix cocoapods)/libexec" ]]; then
  GEM_HOME="$(brew --prefix cocoapods)/libexec" "$(brew --prefix ruby)/bin/ruby" test-host/project.rb
else
  ruby test-host/project.rb
fi
lib="$PWD/../../../../packages/anki-core/native/target/aarch64-apple-ios-sim/release"
xcodebuild test -project .build/Pairing.xcodeproj -scheme PairingHost \
  -destination "id=$1" -parallel-testing-enabled NO LIBRARY_SEARCH_PATHS="\$(inherited) $lib"
