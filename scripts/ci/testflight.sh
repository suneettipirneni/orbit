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

archive="$work/Orbit.xcarchive"
xcodebuild -workspace apps/mobile/ios/Orbit.xcworkspace -scheme Orbit \
  -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$archive" "${auth[@]}" DEVELOPMENT_TEAM=7DL8RQG4VE archive

# Reject a successful host-only archive before sending anything to Apple.
app="$archive/Products/Applications/Orbit.app"
for bundle in "$app" "$app/PlugIns/OrbitWidgets.appex" "$app/Watch/OrbitWatch.app"; do
  codesign --verify --strict "$bundle"
  plutil -extract CFBundleIdentifier raw "$bundle/Info.plist"
done

options="$work/ExportOptions.plist"
plutil -create xml1 "$options"
plutil -insert method -string app-store-connect "$options"
plutil -insert destination -string upload "$options"
plutil -insert signingStyle -string automatic "$options"
plutil -insert teamID -string 7DL8RQG4VE "$options"
plutil -insert manageAppVersionAndBuildNumber -bool YES "$options"
plutil -insert testFlightInternalTestingOnly -bool YES "$options"
xcodebuild -exportArchive -archivePath "$archive" -exportPath "$work/export" \
  -exportOptionsPlist "$options" "${auth[@]}"
