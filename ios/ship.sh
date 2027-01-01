#!/bin/bash
# Builds the app and sends it to TestFlight, with nobody at the Mac.
#
#   ./ship.sh          builds, checks, signs, and uploads
#   ./ship.sh --check  builds and checks only. Needs no account and sends nothing.
#
# It needs two files that git leaves alone: Local.xcconfig (team and bundle id) and ship.env (the key). Each has an
# example beside it. At Apple, once and by hand: the bundle id is registered (developer.apple.com, Identifiers), and there
# is an app with it in App Store Connect. The key gets the role Admin: an Admin may sign with the certificate that Apple
# keeps itself ("cloud-managed certificates" in Apple's account help), and then none has to be on this Mac.
#
# What is archived is not signed. The export signs it for the App Store. An archive that is signed would first need a
# development profile, and for that Apple asks for a registered phone. This way has not met a real account yet. If the
# upload fails over the signature, take CODE_SIGNING_ALLOWED=NO out below and give the archive the four flags of the export.
set -euo pipefail
cd "$(dirname "$0")"

no() { echo "ship.sh: $1" >&2; exit 1; }

check=""
case "${1:-}" in
  "") ;;
  --check) check=1 ;;
  *) no "I only know --check." ;;
esac

project=(-project Kairoscope.xcodeproj -scheme Kairoscope -configuration Release -destination "generic/platform=iOS")
settings="$(xcodebuild "${project[@]}" -showBuildSettings 2>/dev/null)" || no "Xcode could not read the project. Is Xcode installed, and chosen with xcode-select?"
setting() { sed -n "s/^ *$1 = //p" <<<"$settings" | head -1; }
team="$(setting DEVELOPMENT_TEAM)"
bundle="$(setting PRODUCT_BUNDLE_IDENTIFIER)"

if [ -z "$check" ]; then
  [ -f Local.xcconfig ] || no "There is no Local.xcconfig. Copy Local.example.xcconfig to it and fill in the team and the bundle id."
  [[ "$team" =~ ^[A-Z0-9]{10}$ ]] || no "DEVELOPMENT_TEAM in Local.xcconfig has to be the team's ten letters and digits."
  [[ -n "$bundle" && "$bundle" != com.example.* ]] || no "PRODUCT_BUNDLE_IDENTIFIER in Local.xcconfig is still the example. Give the one that is registered at Apple."
  env="${SHIP_ENV:-ship.env}"
  [[ "$env" == */* ]] || env="./$env"
  [ -f "$env" ] || no "There is no $env. Copy ship.example.env to ship.env and fill it in."
  KEY_PATH="" KEY_ID="" ISSUER_ID=""
  # shellcheck disable=SC1090
  . "$env"
  [ -n "$KEY_PATH" ] || no "KEY_PATH is empty in $env."
  [ -n "$KEY_ID" ] || no "KEY_ID is empty in $env."
  [ -n "$ISSUER_ID" ] || no "ISSUER_ID is empty in $env."
  [[ "$KEY_PATH" == /* ]] || no "KEY_PATH in $env has to be the whole path, from / on."
  [ -r "$KEY_PATH" ] || no "There is no key at the KEY_PATH in $env, or it may not be read."
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/kairoscope-ship.XXXXXX")"
done_well=""
trap 'if [ -n "$done_well" ]; then rm -rf "$work"; else echo "ship.sh: stopped. What there is so far: $work" >&2; fi' EXIT

# From the clock (UTC), so that each is higher than the last: the day, and the hour and minute.
now="$(date -u +%Y%m%d.%H%M)"
build="${now%.*}.$((10#${now#*.}))"

echo "Building $build"
xcodebuild archive -quiet "${project[@]}" -archivePath "$work/app.xcarchive" -derivedDataPath "$work/derived" \
  CODE_SIGNING_ALLOWED=NO CURRENT_PROJECT_VERSION="$build" || no "It did not build."

# What App Store Connect turns a build away for, or what the app does not start without.
app="$work/app.xcarchive/Products/Applications/Kairoscope.app"
says() { /usr/libexec/PlistBuddy -c "Print :$1" "$app/Info.plist" 2>/dev/null || true; }
for file in core.js light.bin PrivacyInfo.xcprivacy Assets.car Jost-Light.ttf CormorantGaramond.ttf CormorantGaramond-Italic.ttf FONTS-LICENSE.txt; do
  [ -s "$app/$file" ] || no "$file is missing in the app."
done
plutil -lint -s "$app/PrivacyInfo.xcprivacy" || no "The privacy manifest cannot be read."
# What the server keeps of whoever signs in (users in src/server/db/schema.ts), and of what they send (Keeping/Ours.swift): small
# copies of photos, and words and dates.
for kind in Name EmailAddress UserID PhotosorVideos OtherUserContent; do grep -q "NSPrivacyCollectedDataType$kind<" "$app/PrivacyInfo.xcprivacy" || no "The privacy manifest leaves out $kind."; done
# What the app uses of Apple's lists of APIs that need a reason (NSPrivacyAccessedAPIType in Apple's documentation), by the names
# that stand in the program itself: functions and constants as they are linked, and methods among its words.
uses="$(xcrun nm -uj "$app/Kairoscope"; xcrun strings -a "$app/Kairoscope")"
reasons="$(plutil -convert json -o - "$app/PrivacyInfo.xcprivacy")"
needs() { # category, names
  local found
  found="$(grep -xE "$2" <<<"$uses" | sort -u | tr '\n' ' ')" || true
  [ -z "$found" ] || grep -q "\"NSPrivacyAccessedAPICategory$1\"" <<<"$reasons" || no "The privacy manifest gives no reason of the kind $1, and the app uses $found"
}
needs FileTimestamp "_(NSFile|NSURL)(Creation|(Content)?Modification)Date(Key)?|_(f|l)?stat|_fstatat|_f?getattrlist(at|bulk)?|fileModificationDate"
needs SystemBootTime "_mach_absolute_time|systemUptime"
needs DiskSpace "_NSFileSystem(Free)?Size|_NSURLVolume(Available|Total)Capacity.*Key|_f?statv?fs|_f?getattrlist(at)?"
needs ActiveKeyboards "activeInputModes"
needs UserDefaults '_OBJC_CLASS_\$_NSUserDefaults'
# Apple wants nothing hidden in it (2.5.19). The drawing times are for Debug builds.
! grep -q "frames a second" <<<"$uses" || no "The screen with the drawing times is in the app."
[ "$(says CFBundleVersion)" = "$build" ] || no "The build number did not get into the app."
[ "$(says ITSAppUsesNonExemptEncryption)" = false ] || no "Info.plist does not answer the question about encryption."
[ "$(says CFBundleIcons:CFBundlePrimaryIcon:CFBundleIconName)" = AppIcon ] || no "The app has no icon."
[ -n "$(says UILaunchScreen)" ] || no "The app has no launch screen."
[ "$(says UISupportedInterfaceOrientations:0)" = UIInterfaceOrientationPortrait ] || no "The app does not say which way up it is."
for key in NSCameraUsageDescription NSPhotoLibraryUsageDescription; do [ -n "$(says $key)" ] || no "$key is missing."; done
icon=Kairoscope/Assets.xcassets/AppIcon.appiconset/icon.png
sips -g hasAlpha -g pixelWidth -g pixelHeight "$icon" | tr -d '\n ' | grep -q "hasAlpha:nopixelWidth:1024pixelHeight:1024" || no "The icon has to be 1024 by 1024, with nothing see-through."

if [ -n "$check" ]; then
  done_well=1
  echo "Build $build is fine. Nothing was signed or sent."
  exit 0
fi

options="$work/options.plist"
plutil -create xml1 "$options"
plutil -insert method -string app-store-connect "$options"
plutil -insert destination -string upload "$options"
plutil -insert signingStyle -string automatic "$options"
plutil -insert teamID -string "$team" "$options"
# The number above is the one it keeps.
plutil -insert manageAppVersionAndBuildNumber -bool false "$options"

echo "Signing and uploading"
xcodebuild -exportArchive -archivePath "$work/app.xcarchive" -exportPath "$work/out" -exportOptionsPlist "$options" \
  -allowProvisioningUpdates -authenticationKeyPath "$KEY_PATH" -authenticationKeyID "$KEY_ID" -authenticationKeyIssuerID "$ISSUER_ID" \
  || no "It was not uploaded. What Xcode says is above."
done_well=1
echo "Build $build is at Apple. It is in TestFlight when Apple has processed it."
