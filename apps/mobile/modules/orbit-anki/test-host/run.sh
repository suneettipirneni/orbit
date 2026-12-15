#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
# Use the copy of xcodeproj that ships with CocoaPods on Homebrew.
if command -v brew >/dev/null && [[ -d "$(brew --prefix cocoapods)/libexec" ]]; then
  GEM_HOME="$(brew --prefix cocoapods)/libexec" "$(brew --prefix ruby)/bin/ruby" test-host/project.rb
else
  ruby test-host/project.rb
fi
target=aarch64-apple-ios-sim
options=(-parallel-testing-enabled NO)
if [[ -n "${ORBIT_RECEIPT_FIXTURE:-}" ]]; then
  target=aarch64-apple-ios
  options+=(-configuration Release -only-testing:CollectionTests/MobileReceiptTests
           "DEVELOPMENT_TEAM=$DEVELOPMENT_TEAM" CODE_SIGN_STYLE=Automatic)
fi
lib="$PWD/../../../../packages/anki-core/native/target/$target/release"
xcodebuild test -project .build/Pairing.xcodeproj -scheme PairingHost \
  -destination "id=$1" LIBRARY_SEARCH_PATHS="\$(inherited) $lib" "${options[@]}"
