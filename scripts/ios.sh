#!/usr/bin/env bash
# Build the iPhone app. Needs a Mac with Xcode 26.4 or newer; .github/workflows/ios.yml runs it on GitHub's.
#   test       checks text recognition, PDF pages, photo and sound conversion on the Mac itself
#   simulator  builds for the iPhone simulator, starts the app and takes a screenshot
#   ipa        builds an unsigned app file for a real iPhone; installing it signs it (docs/DEPLOYMENT.md)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd); KIND=${1:-ipa}; OUT=$ROOT/dist; BUILD=$ROOT/.local/ios; mkdir -p "$OUT" "$BUILD"
[ "$(uname)" = Darwin ] || { echo "iPhone apps can only be built on a Mac. Use the iOS workflow on GitHub instead." >&2; exit 1; }
NATIVE=$ROOT/app/modules/orivyn-native

if [ "$KIND" = test ]; then
  afconvert -f m4af -d aac -b 48000 "$ROOT/hub/tests/fixtures/jfk.wav" "$BUILD/jfk.m4a"
  swiftc -swift-version 5 -o "$BUILD/native-test" "$NATIVE"/ios/{ReadingOrder,Reading,Wav}.swift "$NATIVE"/ios-tests/*.swift
  exec "$BUILD/native-test" "$ROOT/hub/tests/fixtures/jfk.wav" "$BUILD/jfk.m4a"
fi

cd "$ROOT/app"
[ -d node_modules/expo ] || npm ci --no-audit --no-fund
CI=1 npx expo prebuild --platform ios --clean --no-install
(cd ios && pod install)
build() { xcodebuild -workspace ios/ORIVYN.xcworkspace -scheme ORIVYN -configuration Release -derivedDataPath "$BUILD/derived" COMPILER_INDEX_STORE_ENABLE=NO "$@" build > "$BUILD/build.log" 2>&1 || { grep -E "error:|\*\* BUILD FAILED" "$BUILD/build.log" | sort -u | head -40; tail -20 "$BUILD/build.log"; exit 1; }; }

case $KIND in
  simulator)
    ID=$(xcrun simctl list devices available -j | node -e "const d=Object.entries(JSON.parse(require('fs').readFileSync(0)).devices).filter(([k])=>k.includes('iOS')).flatMap(([,v])=>v).filter(x=>x.name.startsWith('iPhone'));console.log(d.at(-1).udid)")
    build -destination "platform=iOS Simulator,id=$ID" ARCHS=arm64
    xcrun simctl boot "$ID" 2>/dev/null || true
    xcrun simctl bootstatus "$ID" -b
    xcrun simctl install "$ID" "$BUILD/derived/Build/Products/Release-iphonesimulator/ORIVYN.app"
    xcrun simctl launch "$ID" app.orivyn
    sleep 20
    xcrun simctl io "$ID" screenshot "$OUT/ios-start.png"
    # Still running after 20 seconds, and the database exists: the app started and could store its key.
    xcrun simctl spawn "$ID" launchctl list | grep -q 'app.orivyn' || { echo "The app closed after starting." >&2; exit 1; }
    DATA=$(xcrun simctl get_app_container "$ID" app.orivyn data)
    ls -l "$DATA/Documents/SQLite/orivyn.db"
    if head -c 15 "$DATA/Documents/SQLite/orivyn.db" | grep -q 'SQLite format'; then echo "The database is not encrypted." >&2; exit 1; fi
    for d in SQLite files models; do xattr "$DATA/Documents/$d" | grep -q com.apple.metadata:com_apple_backup_excludeItem || { echo "$d would be copied to iCloud backups." >&2; exit 1; }; done
    echo "The app starts, its database is encrypted, and its data stays out of backups." ;;
  ipa)
    build -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=
    rm -rf "$BUILD/Payload" "$OUT/orivyn-unsigned.ipa"; mkdir -p "$BUILD/Payload"
    cp -R "$BUILD/derived/Build/Products/Release-iphoneos/ORIVYN.app" "$BUILD/Payload/"
    (cd "$BUILD" && zip -qry "$OUT/orivyn-unsigned.ipa" Payload)
    ls -l "$OUT/orivyn-unsigned.ipa" ;;
  *) echo "Usage: scripts/ios.sh test|simulator|ipa" >&2; exit 1 ;;
esac
