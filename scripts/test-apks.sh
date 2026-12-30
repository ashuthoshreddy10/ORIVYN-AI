#!/usr/bin/env bash
# Two builds of a test app that installs next to the real one: an older version and this one, to test an update on a real phone.
# Usage: scripts/test-apks.sh <older commit> <output folder> [abis]     then scripts/device/keyed_ids.py old.apk new.apk
# The test app is "ORIVYN Test" (app.orivyn.test), signed with Android's public debug key. Your own key is not used.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd); OLD=$1; mkdir -p "$2"; OUT=$(cd "$2" && pwd); ABIS=${3:-armeabi-v7a,arm64-v8a}
command -v cygpath >/dev/null && APP=${ORIVYN_MIRROR:-$HOME/orivyn-build/app} || APP=
mkdir -p "$OUT/res/values"; echo '<resources><string name="app_name">ORIVYN Test</string></resources>' > "$OUT/res/values/strings.xml"
RES=$(cygpath -m "$OUT/res" 2>/dev/null || echo "$OUT/res")
cat > "$OUT/test-app.gradle" <<GRADLE
allprojects { p -> p.plugins.withId('com.android.application') {
  p.android.defaultConfig.applicationIdSuffix = '.test'
  p.android.sourceSets.release.res.srcDir '$RES'
} }
GRADLE
export ORIVYN_KEYS=/none ORIVYN_GRADLE_ARGS="--max-workers=3 --init-script $(cygpath -m "$OUT/test-app.gradle" 2>/dev/null || echo "$OUT/test-app.gradle")"
apk() { echo "${APP:-$1/app}/android/app/build/outputs/apk/release/app-release.apk"; }
kept=; [ -n "$APP" ] && [ -f "$(apk)" ] && { kept=$OUT/kept.apk; cp -p "$(apk)" "$kept"; }  # an own build in the same folder comes back at the end
trap '[ -z "$kept" ] || { mkdir -p "$(dirname "$(apk)")"; mv -f "$kept" "$(apk)"; }; git -C "$ROOT" worktree remove --force "$OUT/old-source" 2>/dev/null || true' EXIT
git -C "$ROOT" worktree add -f --detach "$OUT/old-source" "$OLD" >/dev/null; cp "$ROOT"/scripts/{android,mirror}.sh "$OUT/old-source/scripts/"
[ -f "$OUT/old.apk" ] || bash "$OUT/old-source/scripts/android.sh" release "$ABIS"  # one that is there from an earlier run is kept
[ -f "$OUT/old.apk" ] || cp "$(apk "$OUT/old-source")" "$OUT/old.apk"
bash "$ROOT/scripts/android.sh" release "$ABIS"; cp "$(apk "$ROOT")" "$OUT/new.apk"
ls -l "$OUT"/*.apk
