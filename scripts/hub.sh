#!/usr/bin/env bash
# Start one hub process for development. Usage: scripts/hub.sh api|worker|migrate
cd "$(dirname "$0")/../hub" || exit 1
PY=${PY:-$(ls /c/Users/*/orivyn-build/venv/Scripts/python.exe .venv/bin/python .venv/Scripts/python.exe 2>/dev/null | head -1)}
export ORIVYN_SIGNUPS_PER_HOUR=${ORIVYN_SIGNUPS_PER_HOUR:-1000} # the test suite registers many accounts
case "${1:-}" in
  api)     exec "$PY" -m uvicorn orivyn.api:app --host "${HOST:-127.0.0.1}" --port "${PORT:-8000}" --no-access-log ;;
  worker)  exec "$PY" -m orivyn.worker ;;
  migrate) exec "$PY" -m alembic upgrade head ;;
  *) echo "usage: $0 api|worker|migrate" >&2; exit 2 ;;
esac
