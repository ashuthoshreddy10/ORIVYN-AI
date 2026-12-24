#!/usr/bin/env bash
# Windows only: Android's native build tools fail on long paths, so builds happen in a short mirror of app/.
SRC=$(cygpath -w "$(cd "$(dirname "$0")/../app" && pwd)"); DST=${ORIVYN_MIRROR:-$(cygpath -w "$HOME/orivyn-build/app")}
MSYS_NO_PATHCONV=1 robocopy "$SRC" "$DST" /MIR /XD "$SRC\node_modules" "$DST\node_modules" "$DST\android" "$DST\ios" "$DST\.expo" "$DST\dist" "$DST\modules\orivyn-native\android\build" "$DST\modules\orivyn-native\android\.cxx" /XF package-lock.json expo-env.d.ts /NFL /NDL /NJH /NJS /NP >/dev/null
[ $? -lt 8 ]
