#!/bin/sh
# Backs up the hub once a day. Runs in the "backup" container, see docker-compose.yml. "backup.sh now" makes one at once.
# Each backup is a folder with db.dump and files.tgz. A folder without ".part" in its name is complete and was checked.
set -u
umask 077
DIR=/backups
export PGHOST=db PGUSER=orivyn PGDATABASE=orivyn

complete() { ls -1 $DIR | grep -E '^[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{6}$' | sort; }

make() (
  exec 9> /tmp/lock; flock 9  # "now" may meet the daily one
  name=$(date -u +%Y-%m-%d_%H%M%S); part=$DIR/$name.part
  rm -rf $DIR/*.part
  mkdir "$part" || exit 1
  # The database first: a file added in between is then only an extra one, never a missing one.
  pg_dump -Fc -f "$part/db.dump" && pg_restore --list "$part/db.dump" > /dev/null &&
    tar czf "$part/files.tgz" -C /data . && tar tzf "$part/files.tgz" > /dev/null &&
    sync && mv "$part" "$DIR/$name" || { rm -rf "$part"; echo "backup FAILED" >&2; exit 1; }
  # The app shows this date. Backups are complete without it.
  psql -qc "insert into audit_events (action) values ('backup')" || echo "the date of the backup could not be noted" >&2
  echo "backup $name done, $(du -sh "$DIR/$name" | cut -f1)"
  tidy
)

# Keeps the newest 7, and before them the last one of each of 4 weeks.
tidy() {
  weeks=""; count=0
  for n in $(complete | head -n -7 | sort -r); do
    week=$(date -u -d "${n%_*}" +%G%V)
    case " $weeks " in *" $week "*) rm -rf "${DIR:?}/$n"; continue ;; esac
    count=$((count + 1)); weeks="$weeks $week"
    [ $count -le 4 ] || rm -rf "${DIR:?}/$n"
  done
}

# Hours do not depend on the clock time, because a computer at home is often off at night.
due() { [ -z "$(find $DIR -maxdepth 1 -name '????-??-??_??????' -mmin -1200)" ]; }

case "${1:-loop}" in
  now) make ;;
  tidy) tidy ;;
  healthy) [ -n "$(find $DIR -maxdepth 1 -name '????-??-??_??????' -mmin -2880)" ] ;;
  loop) trap 'exit 0' TERM INT; while :; do if due; then make; fi; sleep 600 & wait $!; done ;;
esac
