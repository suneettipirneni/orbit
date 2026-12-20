#!/bin/bash
# Run only on a disposable macOS release runner. Never persist the imported
# identity or App Store Connect key in the workspace or an Actions cache.
set -euo pipefail
umask 077
: "${APPLE_CERTIFICATE_BASE64:?}" "${APPLE_CERTIFICATE_PASSWORD:?}" "${APPLE_API_KEY_BASE64:?}"
: "${APPLE_API_KEY_ID:?}" "${APPLE_API_ISSUER:?}"
cd "$(dirname "$0")/.."
work=$(mktemp -d)
keychain="$work/orbit.keychain-db"
cleanup() {
  security delete-keychain "$keychain" || true
  rm -rf "$work"
}
trap cleanup EXIT
password=$(openssl rand -hex 24)
printf '%s' "$APPLE_CERTIFICATE_BASE64" | base64 -D > "$work/developer.p12"
printf '%s' "$APPLE_API_KEY_BASE64" | base64 -D > "$work/key.p8"
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$work/developer.p12" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
unset APPLE_CERTIFICATE_BASE64 APPLE_CERTIFICATE_PASSWORD APPLE_API_KEY_BASE64
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" "$HOME/Library/Keychains/login.keychain-db"
identity=$(security find-identity -v -p codesigning "$keychain" | awk '/Developer ID Application:/ { print $2 }')
[[ "$identity" =~ ^[0-9A-Fa-f]{40}$ ]] || { echo "Expected one Developer ID Application identity"; exit 1; }
app=dist/Orbit.app
node --input-type=module - "$app" "$identity" "$keychain" <<'JS'
import { sign } from "@electron/osx-sign";
const [app,identity,keychain]=process.argv.slice(2);
await sign({app,identity,keychain,platform:"darwin",type:"distribution",hardenedRuntime:true});
JS
codesign --verify --deep --strict "$app"
ditto -c -k --keepParent "$app" "$work/app.zip"
xcrun notarytool submit "$work/app.zip" --key "$work/key.p8" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER" --wait --timeout 30m
xcrun stapler staple "$app"
xcrun stapler validate "$app"
spctl -a -t exec -vv "$app"
