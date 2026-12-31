#!/usr/bin/env bash
# Build the iPhone app. Needs a Mac with Xcode 26.4 or newer; .github/workflows/ios.yml runs it on GitHub's.
#   test       checks text recognition, PDF pages, photo and sound conversion on the Mac itself
#   simulator  builds for the iPhone simulator, starts the app and takes a screenshot
#   ipa        builds an unsigned app file for a real iPhone; installing it signs it (docs/DEPLOYMENT.md)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd); KIND=${1:-ipa}; OUT=$ROOT/dist; BUILD=$ROOT/.local/ios; mkdir -p "$OUT" "$BUILD"
[ "$(uname)" = Darwin ] || { echo "iPhone apps can only be built on a Mac. Use the iOS workflow on GitHub instead." >&2; exit 1; }
NATIVE=$ROOT/app/modules/orivyn-native

# On GitHub, also shows a message on the page of the run, where it can be read without signing in.
tell() { cat "$2"; if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::$1::$(head -c 6000 "$2" | sed 's/%/%25/g' | awk '{printf "%s%%0A", $0}')"; fi; }
fail() { echo "$1" > "$BUILD/fail.txt"; tell error "$BUILD/fail.txt"; exit 1; }
logged() { "$@" > "$BUILD/step.log" 2>&1 || { { grep -E "error:|FAIL|\*\* BUILD FAILED|\[!\]" "$BUILD/step.log" | sed "s|$ROOT/||g" | sort -u | head -40; echo ...; tail -15 "$BUILD/step.log"; } > "$BUILD/fail.txt"; tell error "$BUILD/fail.txt"; exit 1; }; }
native() { swiftc -O -swift-version 5 -o "$BUILD/native-test" "$NATIVE"/ios/{ReadingOrder,Reading,Wav,Wake,Endpointer}.swift "$NATIVE"/ios-tests/*.swift; }

if [ "$KIND" = test ]; then
  afconvert -f m4af -d aac -b 48000 "$ROOT/hub/tests/fixtures/jfk.wav" "$BUILD/jfk.m4a"
  logged native
  logged "$BUILD/native-test" "$ROOT/hub/tests/fixtures/jfk.wav" "$BUILD/jfk.m4a"
  if grep -q "is unsupported" "$BUILD/step.log"; then fail "$(grep "is unsupported" "$BUILD/step.log")"; fi
  tell notice "$BUILD/step.log"
  exit 0
fi

cd "$ROOT/app"
[ -d node_modules/expo ] || npm ci --no-audit --no-fund
CI=1 logged npx expo prebuild --platform ios --clean --no-install
logged pod install --project-directory=ios
build() { xcodebuild -workspace ios/ORIVYN.xcworkspace -scheme ORIVYN -configuration Release -derivedDataPath "$BUILD/derived" COMPILER_INDEX_STORE_ENABLE=NO "$@" build; }

case $KIND in
  simulator)
    ID=$(xcrun simctl list devices available -j | node -e "const d=Object.entries(JSON.parse(require('fs').readFileSync(0)).devices).filter(([k])=>k.includes('iOS')).flatMap(([,v])=>v).filter(x=>x.name.startsWith('iPhone'));console.log(d.at(-1).udid)")
    logged build -destination "platform=iOS Simulator,id=$ID" ARCHS=arm64
    xcrun simctl boot "$ID" 2>/dev/null || true
    xcrun simctl bootstatus "$ID" -b
    xcrun simctl install "$ID" "$BUILD/derived/Build/Products/Release-iphonesimulator/ORIVYN.app"
    xcrun simctl launch "$ID" app.orivyn
    sleep 20
    xcrun simctl io "$ID" screenshot "$OUT/ios-start.png"
    # Still running after 20 seconds, and the database exists: the app started and could store its key.
    xcrun simctl spawn "$ID" launchctl list | grep -q 'app.orivyn' || fail "The app closed after starting."
    DATA=$(xcrun simctl get_app_container "$ID" app.orivyn data)
    [ -s "$DATA/Documents/SQLite/orivyn.db" ] || fail "There is no database: $(ls -R "$DATA/Documents" | head -20)"
    if head -c 15 "$DATA/Documents/SQLite/orivyn.db" | grep -q 'SQLite format'; then fail "The database is not encrypted."; fi
    for d in SQLite files models; do xattr "$DATA/Documents/$d" | grep -q com.apple.metadata:com_apple_backup_excludeItem || fail "$d would be copied to iCloud backups: $(xattr -l "$DATA/Documents/$d" | head -5)"; done
    logged native
    { echo "The app starts, its database is encrypted, and its data stays out of backups. On the screen:"; "$BUILD/native-test" read "$OUT/ios-start.png"; } > "$BUILD/seen.txt"
    tell notice "$BUILD/seen.txt"
    grep -q "Your life" "$BUILD/seen.txt" || fail "The first screen did not appear." ;;
  ipa)
    logged build -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=
    rm -rf "$BUILD/Payload" "$OUT/orivyn-unsigned.ipa"; mkdir -p "$BUILD/Payload"
    cp -R "$BUILD/derived/Build/Products/Release-iphoneos/ORIVYN.app" "$BUILD/Payload/"
    (cd "$BUILD" && zip -qry "$OUT/orivyn-unsigned.ipa" Payload)
    ls -l "$OUT/orivyn-unsigned.ipa" > "$BUILD/made.txt"; tell notice "$BUILD/made.txt" ;;
  *) echo "Usage: scripts/ios.sh test|simulator|ipa" >&2; exit 1 ;;
esac
