#!/usr/bin/env bash
# Runs the hub tests as independent parallel groups. Needs Postgres (see docker-compose.dev.yml).
cd "$(dirname "$0")/../hub" || exit 1
PY=${PY:-$(ls /c/Users/*/orivyn-build/venv/Scripts/python.exe .venv/bin/python 2>/dev/null | head -1)}
TMPROOT=${ORIVYN_TMP:-../.local/tmp}; mkdir -p "$TMPROOT"
run() { "$PY" -m pytest -q --no-header -p no:cacheprovider --basetemp="$TMPROOT/$1" "${@:2}" > "$TMPROOT/$1.log" 2>&1; echo "$?" > "$TMPROOT/$1.code"; }
run auth tests/test_auth.py & run sync tests/test_sync.py & run deletion tests/test_deletion.py & run ids tests/test_ids.py tests/test_update.py & run files tests/test_files.py -n "${FILE_WORKERS:-3}" --dist worksteal & wait
status=0
for g in auth sync deletion ids files; do echo "== $g: $(tail -1 "$TMPROOT/$g.log")"; [ "$(cat "$TMPROOT/$g.code")" = 0 ] || { status=1; grep -E "^(FAILED|ERROR|E  )" "$TMPROOT/$g.log" | head -30; }; done
exit $status
