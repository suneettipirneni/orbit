#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."

image=apps/desktop/dist/Orbit-macOS-arm64.dmg
mountpoint=$(mktemp -d)
cleanup() {
  if [[ -d "$mountpoint/Orbit.app" ]]; then hdiutil detach "$mountpoint"; fi
  rmdir "$mountpoint"
}
trap cleanup EXIT

xcrun swift -module-cache-path apps/desktop/dist/swift-modules apps/desktop/packaging/render-dmg.swift apps/desktop/dist
dmgbuild -s apps/desktop/packaging/dmg.py Orbit "$image"
hdiutil verify "$image"
hdiutil attach -nobrowse -readonly -mountpoint "$mountpoint" "$image"
test -s "$mountpoint/.background.tiff"
test "$(readlink "$mountpoint/Applications")" = /Applications
contents="$mountpoint/Orbit.app/Contents"
codesign --verify --deep --strict "$mountpoint/Orbit.app"
for binary in "$contents/MacOS/Orbit" \
  "$contents/Resources/app/packages/anki-core/dist/orbit-anki.node" \
  "$contents/Resources/app/packages/anki-renderer/dist/orbit-unicase-arm64.dylib"; do
  test "$(lipo -archs "$binary")" = arm64
done
(cd apps/desktop/dist && shasum -a 256 Orbit-macOS-arm64.dmg > SHA256SUMS)
