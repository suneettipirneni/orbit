#!/bin/bash
set -euo pipefail

: "${ASC_KEY_ID:?}" "${ASC_ISSUER_ID:?}" "${ASC_PRIVATE_KEY:?}" "${RUNNER_TEMP:?}"
umask 077
work=$(mktemp -d "$RUNNER_TEMP/orbit.XXXXXX")
key="$work/AuthKey_$ASC_KEY_ID.p8"
trap 'rm -f "$key"' EXIT
printf '%s\n' "$ASC_PRIVATE_KEY" > "$key"
unset ASC_PRIVATE_KEY
auth=(-allowProvisioningUpdates -authenticationKeyPath "$key"
      -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER_ID")

archive="$RUNNER_TEMP/Orbit.xcarchive"
case "${1:-}" in
  archive)
    echo "Archiving iOS, watchOS and widgets"
    xcodebuild -workspace apps/mobile/ios/Orbit.xcworkspace -scheme Orbit \
      -configuration Release -destination 'generic/platform=iOS' \
      -archivePath "$archive" "${auth[@]}" DEVELOPMENT_TEAM=7DL8RQG4VE archive

    # Reject a successful host-only archive before sending anything to Apple.
    app="$archive/Products/Applications/Orbit.app"
    # Check Expo's generated host plist before uploading the build.
    if [[ "$(plutil -extract ITSAppUsesNonExemptEncryption raw -expect bool "$app/Info.plist")" != false ]]; then
      echo "Review the archived encryption declaration against apps/mobile/README.md." >&2
      exit 1
    fi
    for bundle in "$app" "$app/PlugIns/OrbitWidgets.appex" "$app/Watch/OrbitWatch.app"; do
      codesign --verify --strict "$bundle"
      if [[ "$(plutil -extract CFBundleVersion raw "$bundle/Info.plist")" != "${ORBIT_BUILD:?}" ]]; then
        echo "Expected build $ORBIT_BUILD in $bundle" >&2
        exit 1
      fi
      plutil -extract CFBundleIdentifier raw "$bundle/Info.plist"
    done

    exit 0
    ;;
  upload) ;;
  *) exit 2 ;;
esac

# Keep the distribution identity out of the native build phases. Xcode
# re-signs the development archive during App Store Connect export.
: "${IOS_DISTRIBUTION_P12:?}" "${IOS_DISTRIBUTION_PASSWORD:?}"
keychain="$work/signing.keychain-db"
previous=()
while IFS= read -r path; do
  previous+=("$path")
done < <(security list-keychains -d user | sed -E 's/^[[:space:]]*"|"$//g')
cleanup() {
  security list-keychains -d user -s "${previous[@]}" || true
  security delete-keychain "$keychain" || true
  rm -f "$key" "$work/identity.p12"
}
password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
trap cleanup EXIT
security unlock-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
printf '%s' "$IOS_DISTRIBUTION_P12" | base64 -D > "$work/identity.p12"
security import "$work/identity.p12" -k "$keychain" -P "$IOS_DISTRIBUTION_PASSWORD" -T /usr/bin/codesign
unset IOS_DISTRIBUTION_P12 IOS_DISTRIBUTION_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" "${previous[@]}"
security find-identity -v -p codesigning "$keychain" | grep 'Apple Distribution: .* (7DL8RQG4VE)'

options="$work/ExportOptions.plist"
plutil -create xml1 "$options"
plutil -insert method -string app-store-connect "$options"
plutil -insert destination -string upload "$options"
plutil -insert signingStyle -string manual "$options"
plutil -insert signingCertificate -string "Apple Distribution" "$options"
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
mkdir -p "$profiles"
install_profile() {
  local uuid
  printf '%s' "$2" | base64 -D > "$work/profile.mobileprovision"
  uuid=$(security cms -D -i "$work/profile.mobileprovision" | plutil -extract UUID raw -)
  cp "$work/profile.mobileprovision" "$profiles/$uuid.mobileprovision"
  /usr/libexec/PlistBuddy -c "Add :provisioningProfiles:$1 string $uuid" "$options"
}
plutil -insert provisioningProfiles -xml '<dict/>' "$options"
install_profile app.orbitflashcards.mobile "${IOS_APP_PROFILE:?}"
install_profile app.orbitflashcards.mobile.widgets "${IOS_WIDGETS_PROFILE:?}"
install_profile app.orbitflashcards.mobile.watchkitapp "${IOS_WATCH_PROFILE:?}"
plutil -insert teamID -string 7DL8RQG4VE "$options"
plutil -insert manageAppVersionAndBuildNumber -bool NO "$options"
plutil -insert testFlightInternalTestingOnly -bool NO "$options"
xcodebuild -exportArchive -archivePath "$archive" -exportPath "$work/export" \
  -exportOptionsPlist "$options" "${auth[@]}"
