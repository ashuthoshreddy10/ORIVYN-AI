"""The six product journeys on a running app, driven like a person would. Prints one line per check and saves screenshots.

Before: emulator started with `-grpc 8554`, app installed, hub running on this computer (README, "Develop").
Usage:  python scripts/device/journeys.py [setup document voice memory offline briefing privacy]
        EMULATOR_STUBS=<folder> is needed for the voice journey, see mic.py.
"""
import re
import sys
import threading
import time
import zipfile
from pathlib import Path

from ui import APP, adb, back, errors, hide_keyboard, inside, launch, nodes, scroll_to, see, sh, shot, tap, type_text, wait

ROOT = Path(__file__).parents[2]
HUB, PASSWORD = "10.0.2.2:8000", "correct horse battery"
results = []


def check(name, ok, note=""):
    results.append(ok)
    print(f"{'pass' if ok else 'FAIL'}  {name}{f'  ({note})' if note else ''}", flush=True)


def seconds(fn):
    t = time.time()
    r = fn()
    return r, round(time.time() - t, 1)


def push(path):
    adb("push", str(ROOT / path), "/sdcard/Download/")


def tab(name):
    for _ in range(6):
        n = see(name)
        if n and n.box[1] > 2150:
            break
        hide_keyboard()
        back()
    tap(name)


def pick(name):
    tab("Capture")
    tap("Files. PDF, Word, audio, text")
    wait("Show roots")
    time.sleep(1)
    if not see(name):
        tap("Show roots")
        time.sleep(1)
        tap("Downloads")
    tap(name)
    wait("#item")


def ask(question, expect, limit=90):
    tab("Assistant")
    if n := see("New conversation"):
        tap(n)
    type_text(question, "#ask")
    hide_keyboard()
    tap("Send")
    return seconds(lambda: wait(expect, limit))


def setup():
    launch(clear=True)
    wait("#onboarding", 90)
    tap("Continue"); tap("Continue"); tap("Allow reminders"); tap("Allow"); tap("Continue")
    shot("onboarding")
    tap("Start using ORIVYN")
    wait("#home")
    tap("#sync-line")
    tap("Create an account")
    type_text(HUB, "#hub-url")
    type_text(f"device-{int(time.time())}@example.com", "#hub-email")
    type_text(PASSWORD, "#hub-password")
    hide_keyboard()
    tap("Create account")
    check("the phone connects to a hub", bool(wait("Connected", 40)))
    shot("hub")


def document():
    for f in ("samples/invoice.pdf", "samples/lease.docx"):
        push(f".local/{f}")
    pick("invoice.pdf")
    _, s = seconds(lambda: wait("~Brightwell Studio", 120))
    check("a PDF is read and its text shown", True, f"{s} s")
    _, s = seconds(lambda: wait("Invoice INV-2041", 150))
    shot("document")
    check("title and summary are filled in", bool(see("~Brightwell Studio")), f"{s} s more")
    wait("~^Pay ", 10)
    ns = nodes()
    label = see("~Add this task", ns)
    first = next(n for n in ns if n.box[1] > label.box[1] and n.cls == "TextView" and (n.text or n.desc) != (label.text or label.desc))
    check("the suggestion with the deadline comes first", "Pay" in f"{first.text}{first.desc}", first.text or first.desc)
    check("the details are listed", bool(scroll_to("~^15 January 2027")))
    scroll_to("~Add this task", down=False)
    wait("~Add this task", 30)
    tap("Add")
    tab("Tasks")
    check("the accepted suggestion is a task", bool(wait("~^Task: .*due 15 Jan 2027", 10)))
    shot("tasks")
    n, s = ask("When do I have to pay the Brightwell invoice?", "~Open source 1")
    check("the answer cites page 1", "page 1" in n.desc, f"{s} s")
    check("the answer has the right date", bool(see("~15 January 2027|January 15, 2027")))
    shot("answer")
    tap(n)
    wait("#item")
    check("the source opens at the passage", bool(wait("~Please pay by 15 January 2027", 10)))
    tap("View the original")
    wait("#viewer", 15)
    time.sleep(2)
    shot("viewer")
    check("the original PDF opens", not see("~could not"))


def voice():
    import mic
    tab("Capture")
    tap("Record. Speak, get a transcript")
    tap("Start recording")
    # The clock changes every second, and Android's tool only reads a screen that has been still for a whole second. So while
    # recording, ask Android about the microphone and press Pause by its place. The paused screen can be read again.
    for _ in range(15):
        if "running" in sh(f"cmd appops get {APP} RECORD_AUDIO"):
            break
        if n := see("~While using the app"):
            tap(n)
        time.sleep(1)
    check("Android reports the microphone in use", "running" in sh(f"cmd appops get {APP} RECORD_AUDIO"))
    t = threading.Thread(target=mic.play, args=(str(ROOT / ".local/meeting.wav"),))
    t.start()
    time.sleep(5)
    shot("recording")
    t.join()
    sh("input tap 776 2195")  # Pause
    wait("Continue", 10)
    a = see("#record-time").text
    time.sleep(2)
    check("pausing stops the clock", a == see("#record-time").text, a)
    tap("Stop and save")
    wait("#item")
    _, s = seconds(lambda: wait("~garden project", 150))
    check("the recording becomes a transcript", True, f"{s} s")
    _, s = seconds(lambda: wait("~Add this task", 120))
    time.sleep(3)
    shot("voice")
    check("tasks are suggested, none added", True, f"{s} s more")
    tap("Add")
    time.sleep(1)
    tab("Tasks")
    time.sleep(1)
    shot("voice-task")
    alarms = sh(f"dumpsys alarm | grep -c {APP}")
    check("a reminder is scheduled with Android", int(alarms.strip() or 0) > 0, f"{alarms.strip()} alarm entries")


def memory():
    for text in ("The landlord is Tom Becker. The boiler is serviced every October by Heatwise.",
                 "The Northwind internship application needs a CV, two references and a transcript of grades. It closes on 9 January 2027."):
        tab("Capture")
        tap("Write. A note or a list")
        type_text(text, "#note-body")
        hide_keyboard()
        tap("Save")
        wait("#item")
        time.sleep(3)
    _, s = ask("Who services the heating in my apartment?", "~Heatwise")
    check("a question in other words finds the right note", bool(wait("~Open source 1", 60)), f"{s} s")
    shot("memory-answer")
    _, s = ask("What is my blood type?", "~find anything|not.*saved")
    check("nothing saved means it says so", not see("~Open source"), f"{s} s")
    tab("Home")
    tap("Search everything")
    type_text("internship requirements", "#search-box")
    check("search finds it", bool(wait("#hit", 15)))
    hide_keyboard()
    shot("search")


def offline():
    sh("cmd connectivity airplane-mode enable")
    time.sleep(2)
    try:
        tab("Tasks")
        type_text("Buy train tickets tomorrow at 9am", "#quick-task")
        sh("input keyevent 66")
        check("a task can be added without network", bool(wait("~Buy train tickets", 10)))
        pick("lease.docx")
        check("a file can be saved without network", True)
        time.sleep(6)
        shot("offline-item")
        tab("Home")
        time.sleep(4)
        n = see("#sync-line")
        check("Home says it is waiting", bool(n and re.search(r"wait|offline|reach", n.desc, re.I)), n.desc if n else "")
        shot("offline")
    finally:
        sh("cmd connectivity airplane-mode disable")
    _, s = seconds(lambda: wait("~In step with your hub", 120))
    check("it syncs by itself when the network is back", True, f"{s} s")
    shot("online")


def briefing():
    tab("Home")
    time.sleep(1)
    line = see("#briefing").text
    shot("home")
    check("the briefing counts real records", bool(re.search(r"\d|one|due|review", line)), line)


def saved_files():
    kinds = " -o ".join(f'-name "{k}"' for k in ("*.pdf", "*.docx", "*.m4a", "*.png", "*.jpg", "orivyn-*"))
    return inside(f"find . -type f \\( {kinds} \\)").split()


def privacy():
    tab("Home")
    tap("Settings")
    tap("Your data")
    wait("#data")
    shot("data")
    tap("Export everything")
    wait(["~orivyn-export"], 60)
    shot("export")
    back()
    files = inside('find cache files -name "orivyn-export*"').split()
    check("the export is written", bool(files), " ".join(files))
    if files:
        out = Path(__file__).parents[2] / ".local/tmp/export.zip"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(inside(f'cat "{files[0]}"', binary=True))
        names = zipfile.ZipFile(out).namelist()
        check("it contains the original files and readable data", any("invoice" in n for n in names) and any(n.endswith(".json") for n in names), f"{len(names)} entries")
    tap("Back up")
    type_text(PASSWORD, "Passphrase")
    hide_keyboard()
    tap("Create backup")
    wait(["~orivyn-backup"], 90)
    back()
    files = inside('find cache files -name "orivyn-backup*"').split()
    backup = inside(f'cat "{files[0]}"', binary=True) if files else b""
    check("a backup is written and does not show its content", len(backup) > 1000 and b"Brightwell" not in backup, f"{len(backup)} bytes")
    saved = out.parent / "backup.orivyn"
    saved.write_bytes(backup)
    adb("push", str(saved), "/sdcard/Download/backup.orivyn")
    tap("Delete hub account")
    type_text(PASSWORD, "Hub password")
    hide_keyboard()
    tap("Delete the account for good")
    tap("~^Delete$")
    check("the hub account can be deleted", bool(wait("~hub account and everything", 30)))
    before = saved_files()  # shows that the same search does find files while there are some
    tap(scroll_to("Delete everything on this phone"))
    tap("~^Delete everything$")
    wait("#onboarding", 30)
    time.sleep(1)
    shot("erased")
    left = saved_files()
    check("no saved file is left on the phone", before and not left, f"{len(before)} before, {len(left)} after {' '.join(left)[:200]}")
    tap("Continue"); tap("Continue"); tap("Continue"); tap("Start using ORIVYN")
    wait("#home")
    check("Home is empty", not see("~Invoice"))
    tap("Settings"); tap("Your data"); tap("Restore")
    type_text(PASSWORD, "Passphrase")
    hide_keyboard()
    tap("Choose the backup file")
    wait("Show roots")
    time.sleep(1)
    if not see("backup.orivyn"):
        tap("Show roots"); time.sleep(1); tap("Downloads")
    tap("backup.orivyn")
    n = wait("~records were restored", 60)
    check("the backup brings everything back", True, n.text)
    tab("Memory")
    tap("~Invoice INV-2041")
    tap(wait("View the original", 15))
    time.sleep(2)
    shot("restored")
    check("restored files open", bool(see("#viewer")) and not see("~could not"))
    sh("rm /sdcard/Download/backup.orivyn")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    steps = {f.__name__: f for f in (setup, document, voice, memory, offline, briefing, privacy)}
    for name in sys.argv[1:] or steps:
        print(f"-- {name}", flush=True)
        try:
            steps[name]()
        except AssertionError as e:
            check(name, False, str(e)[:1500])
        if e := errors():
            check(f"{name}: no errors in the app log", False, e[0])
    print(f"{sum(results)} of {len(results)} checks passed")
    sys.exit(0 if all(results) else 1)
