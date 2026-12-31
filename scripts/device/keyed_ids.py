"""The update to keyed ids on a real phone or an emulator, with a test app next to the real one and a test hub on this computer.

It never touches the installed ORIVYN app, its data or your hub: the test app has its own name and storage, the hub its own database in the
development container (docker-compose.dev.yml), and the two talk over the USB cable (`adb reverse`), not over a network.

Before: the phone connected with USB debugging on and unlocked, the development database running, two APKs from scripts/test-apks.sh.
Usage:  ANDROID_SERIAL=<from adb devices> <the hub's python> scripts/device/keyed_ids.py old.apk new.apk [--keep]
"""
import os
import re
import secrets
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

os.environ["APP"] = "app.orivyn.test"
from ui import ADB, APP, SERIAL, adb, errors, hide_keyboard, launch, see, sh, shot, tap, type_text, wait

HUB, PORT = Path(__file__).parents[2] / "hub", 8101
DB, CONTAINER = f"phone_{secrets.token_hex(4)}", os.environ.get("DB_CONTAINER", "orivyn-dev-db-1")
TABLES = "entities mentions facts suggestions chunks tasks items".split()
results = []


def check(name, ok, note=""):
    results.append(ok)
    print(f"{'pass' if ok else 'FAIL'}  {name}{f'  ({note})' if note else ''}", flush=True)


def psql(sql, db=DB):
    return subprocess.run(["docker", "exec", CONTAINER, "psql", "-U", "orivyn", "-d", db, "-Atc", sql], capture_output=True, text=True, check=True).stdout.split()


def install(apk):
    r = subprocess.run([ADB, "-s", SERIAL, "install", "-r", apk], capture_output=True, text=True)
    if "Success" not in r.stdout:
        raise SystemExit(f"Not installed: {r.stdout}{r.stderr}")


def cable(on):
    adb("reverse", *([f"tcp:{PORT}"] * 2 if on else ["--remove", f"tcp:{PORT}"]))


def find(want, down=True):
    w, h = map(int, re.findall(r"(\d+)x(\d+)", sh("wm size"))[-1])
    for _ in range(8):
        hide_keyboard()
        n = see(want)
        if n and h * .1 < n.mid[1] < h * .93:
            return n
        a, b = (.7, .35) if down else (.35, .7)
        sh(f"input swipe {w // 2} {int(h * a)} {w // 2} {int(h * b)} 250")
        time.sleep(.5)
    return wait(want, 2)


def go(path):
    sh(f"am start -a android.intent.action.VIEW -d orivyn://{path} {APP}")
    time.sleep(2)


def note(text):
    go("note")
    type_text(text, "#note-body")
    hide_keyboard()
    tap(find("Save"))
    wait("#item", 30)
    time.sleep(3)


def sync():
    go("settings/hub")
    tap(find("Sync now"))
    time.sleep(6)
    wait("Connected", 30)


def ids(version):
    return sorted(psql(" union all ".join(f"select id from {t} where substr(id::text, 15, 1) = '{version}'" for t in TABLES)))


def main(old, new):
    install(old)
    launch(clear=True)
    wait("#onboarding", 90)
    for _ in range(3):
        tap(find("Continue"))
        time.sleep(1)
    tap(find("Start using ORIVYN"))
    wait("#home", 30)
    cable(True)
    go("settings/hub")
    tap(find("Create an account"))
    password = secrets.token_hex(8)
    for value, field in (f"127.0.0.1:{PORT}", "#hub-url"), (f"phone-{int(time.time())}@example.com", "#hub-email"), (password, "#hub-password"):
        find(field)
        type_text(value, field)
    tap(find("Create account"))
    check("the previous app connects to the updated hub", bool(wait("Connected", 60)))
    note("Remove me. I need to pay the plumber by 9 January 2027. The total is 80.52 dollars.")
    sync()
    tap(find("Back", down=False))
    note("I need to call the clinic by 15 January 2027. The total is 47.11 dollars.")
    sync()
    before = ids(8)
    check("the previous app sends ids that are not sealed", len(before) > 3, f"{len(before)} records")
    cable(False)
    note("Written while the hub was away. I need to post the letter by 20 January 2027.")
    check("a note made without a connection waits on the phone", int(psql("select count(*) from items")[0]) == 2)

    install(new)
    launch()
    time.sleep(12)
    check("the updated app opens its database without a connection", not errors(), str(errors()[:1]))
    cable(True)
    started = time.time()
    sync()
    check("no id on the hub is calculated without the key any more", ids(8) == [], f"synced after {round(time.time() - started)} s")
    sealed = ids(4)
    check("the note that waited has arrived, and nothing is lost", int(psql("select count(*) from items")[0]) == 3 and len(sealed) >= len(before) + 3, f"{len(sealed)} records")
    check("every link on the hub is valid", psql("select count(*) from mentions m left join entities e on (e.id, e.user_id) = (m.entity_id, m.user_id) where e.id is null") == ["0"])
    launch()
    time.sleep(8)
    sync()
    check("after a restart the key is still there: nothing changes", ids(4) == sealed and ids(8) == [])
    go("")
    shot("keyed-ids-home")
    check("the suggestion of the first note is still on the phone", bool(find("~clinic")))
    check("no errors in the log", not errors(), str(errors()[:1]))


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--keep"]
    psql(f"create database {DB}", "postgres")
    env = {**os.environ, "ORIVYN_DATABASE_URL": f"postgresql+asyncpg://orivyn:orivyn-dev@127.0.0.1:55432/{DB}", "ORIVYN_DATA_DIR": str(HUB / "data" / DB), "ORIVYN_LLM_URL": "", "ORIVYN_EMBED_URL": "", "ORIVYN_WHISPER_MODEL": ""}
    server = None
    try:
        subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], cwd=HUB, env=env, check=True, capture_output=True)
        server = subprocess.Popen([sys.executable, "-m", "uvicorn", "orivyn.api:app", "--port", str(PORT), "--log-level", "warning"], cwd=HUB, env=env)
        for _ in range(40):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}/healthz", timeout=2)
                break
            except OSError:
                time.sleep(.5)
        main(*args)
    finally:
        cable(False)
        if server:
            server.terminate()
            server.wait()
        psql(f"drop database {DB} with (force)", "postgres")
        if "--keep" not in sys.argv:
            adb("uninstall", APP)
    print(f"{sum(results)} of {len(results)} checks passed")
    sys.exit(not all(results))
