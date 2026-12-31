#!/usr/bin/env bash
# Build the Android app. Usage: scripts/android.sh debug|release [abis]
# On Windows it builds in the short mirror folder (see mirror.sh); elsewhere it builds in app/ directly.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd); KIND=${1:-debug}; export ORIVYN_ABIS=${2:-arm64-v8a,x86_64}
APP=$ROOT/app
if [[ "${OSTYPE:-}" == msys* || "${OSTYPE:-}" == cygwin* ]]; then
  bash "$ROOT/scripts/mirror.sh"; APP=${ORIVYN_MIRROR:-$HOME/orivyn-build/app}
  export JAVA_HOME=${ORIVYN_JAVA_HOME:-"C:/Program Files/Android/Android Studio/jbr"} ANDROID_HOME=${ANDROID_HOME:-"$(cygpath -m "$LOCALAPPDATA")/Android/Sdk"}
  # The SDK's ninja cannot open paths over 260 characters. Use a private copy of its CMake with a current ninja.
  CM=$(cygpath -m "$(dirname "$APP")")/cmake
  if [ ! -x "$CM/bin/ninja.exe" ] || [ "$("$CM/bin/ninja.exe" --version | cut -d. -f2)" -lt 12 ]; then
    command -v uv >/dev/null || { echo "uv is needed to fetch a current ninja: https://docs.astral.sh/uv/" >&2; exit 1; }
    cp -r "$(ls -d "$ANDROID_HOME"/cmake/3.22* | tail -1)" "$CM"
    uv tool run --from ninja==1.13.2 python -c "import ninja, shutil, sys, os; shutil.copy(os.path.join(ninja.BIN_DIR, 'ninja.exe'), sys.argv[1])" "$CM/bin/ninja.exe"
  fi
  export ORIVYN_MIRROR_CMAKE=$CM
fi
# Your own signing key, if scripts/signing-key.sh made one. A key named in the environment wins.
KEYS=${ORIVYN_KEYS:-$HOME/orivyn-keys}
if [ "$KIND" = release ] && [ -z "${ORIVYN_KEYSTORE:-}" ] && [ -f "$KEYS/signing.env" ]; then set -a; . "$KEYS/signing.env"; set +a; fi
[ "$KIND" != release ] || [ -n "${ORIVYN_KEYSTORE:-}" ] || echo "WARNING: signed with Android's public debug key. Run scripts/signing-key.sh for your own." >&2
cd "$APP"
[ -d node_modules/expo ] || npm install --no-audit --no-fund
node patches/apply.mjs
STAMP=$(cat app.config.ts plugins/*.js package.json assets/*.png modules/*/expo-module.config.json | sha256sum | cut -c1-16)-$ORIVYN_ABIS
if [ ! -d android ] || [ "$(cat android/.stamp 2>/dev/null)" != "$STAMP" ]; then npx expo prebuild --platform android --no-install; echo "$STAMP" > android/.stamp; fi
if [ -n "${ORIVYN_MIRROR_CMAKE:-}" ]; then printf 'sdk.dir=%s\ncmake.dir=%s\n' "$(cygpath -m "$ANDROID_HOME")" "$ORIVYN_MIRROR_CMAKE" > android/local.properties; fi
cd android
if [ "$KIND" = release ]; then ./gradlew :app:assembleRelease ${ORIVYN_GRADLE_ARGS:-} --console=plain; ls -l app/build/outputs/apk/release/*.apk
else ./gradlew :app:assembleDebug --console=plain; ls -l app/build/outputs/apk/debug/*.apk; fi
