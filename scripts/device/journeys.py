"""The six product journeys on a running app, driven like a person would. Prints one line per check and saves screenshots.

Before: emulator started with `-grpc 8554`, app installed, hub running on this computer (README, "Develop").
Usage:  python scripts/device/journeys.py [setup document voice memory versions reminders talk one_item look formats find_by home_help spend access offline briefing privacy]
        Not part of a run without names: `recordings` (ten in a row), `no_hub` (everything on the phone), `everyday` (calendar, voice, widget; no hub needed), `new_key` (moving to an app with another signing key) and `crash`.
        EMULATOR_STUBS=<folder> is needed for the voice journey, see mic.py.
"""
import os
import re
import subprocess
import sys
import threading
import time
import zipfile
from pathlib import Path

from ui import ADB, APP, SERIAL, adb, back, errors, hide_keyboard, inside, launch, nodes, pressable, scroll_to, see, sh, shot, tap, type_text, wait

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
    if name == "Home":  # it stays where it was left
        for _ in range(8):
            if see("#briefing"):
                break
            sh("input swipe 540 700 540 1900 200")
            time.sleep(0.3)


def pick(name):
    tab("Capture")
    tap("Files. PDF, Word, audio, text")
    wait("Show roots")
    time.sleep(1)
    if not see(name):
        tap("Show roots")
        time.sleep(1)
        tap([n for n in nodes() if n.text == "Downloads"][-1])  # the drawer lies over a page that may say Downloads too
        time.sleep(1)
    x, y = scroll_to(name).mid
    if int(sh("getprop ro.build.version.sdk")) > 30:
        sh(f"input tap {x} {y}")
    else:  # the taps of Android 11's own tool do not count as a finger, and its picker ignores those
        for down in (1, 0):
            adb("emu", "event", "mouse", str(x), str(y), "0", str(down))
            time.sleep(0.1)
    wait("#item")


def add(title):
    """Press Add on the card with this title, not on a neighbour that is half in view."""
    for _ in range(4):
        n = scroll_to(title, down=False)
        b = next((x for x in nodes() if x.desc == "Add" and x.box[1] > n.box[1]), None)
        if b and b.mid[1] < 2150:
            return tap(b)
        sh("input swipe 540 1500 540 1100 250")
        time.sleep(0.4)
    raise AssertionError(f"no Add under {title}")


def ask(question, expect, limit=90):
    tab("Assistant")
    if n := see("New conversation"):
        tap(n)
    type_text(question, "#ask")
    hide_keyboard()
    tap("Send")
    return seconds(lambda: wait(expect, limit))


def allow_reminders():
    tap("Allow reminders")
    if int(sh("getprop ro.build.version.sdk")) >= 33:  # older versions do not ask
        tap("Allow")


def setup():
    for _ in range(12):  # a computer short of memory: Android's own bar hangs after starting, and its message covers every screen
        if not see("~System UI isn.t responding"):
            break
        tap("Wait")
        time.sleep(10)
    launch(clear=True)
    wait("#onboarding", 90)
    tap("Continue"); tap("Continue"); allow_reminders(); tap("Continue")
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
    add(first.text or first.desc)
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


def microphone(on=True, seconds=15):
    for _ in range(seconds):
        if ("running" in sh(f"cmd appops get {APP} RECORD_AUDIO")) == on:
            return True
        time.sleep(1)
    return False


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
    t.join()  # nothing else meanwhile: a screenshot makes the emulator drop the rest of the sound
    sh("input tap 776 2195")  # Pause
    wait("Continue", 10)
    shot("recording")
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
    tap(scroll_to("~^Play from 0:00"))
    # Android's tool cannot read a screen while the bar on it moves, so look once the recording has ended.
    n = wait("~^0:[12]\\d / 0:[12]\\d$", 45)
    check("a time in the transcript plays the recording from there", len(set(n.text.split(" / "))) == 1, n.text)
    check("tasks are suggested, none added", True, f"{s} s more")
    tap(scroll_to("Add"))
    time.sleep(1)
    tab("Tasks")
    time.sleep(1)
    shot("voice-task")
    alarms = sh(f"dumpsys alarm | grep -c {APP}")
    check("a reminder is scheduled with Android", int(alarms.strip() or 0) > 0, f"{alarms.strip()} alarm entries")
    # Once after a saved recording, twice after a discarded one.
    for after in ("saving", "discarding", "discarding again"):
        tab("Capture")
        tap("Record. Speak, get a transcript")
        tap("Start recording")
        check(f"another recording starts after {after}", microphone())
        time.sleep(1)  # the button appears just after the microphone is on
        sh("input tap 776 2195")  # Pause
        wait("Continue", 10)
        tap("Discard")
        tap("~^Discard$")
        check("the microphone is free again", microphone(on=False))
        wait("Capture")


def recordings(times=10):
    """Whether a recording starts depends on timing inside Android, so once is not enough."""
    started = 0
    for _ in range(times):
        tab("Capture")
        tap("Record. Speak, get a transcript")
        tap("Start recording")
        if not microphone():
            continue  # a message is on the screen; the next round closes it
        started += 1
        time.sleep(1)  # the button appears just after the microphone is on
        sh("input tap 776 2195")  # Pause
        wait("Continue", 10)
        tap("Discard")
        tap("~^Discard$")
        microphone(on=False)
    check("a recording starts every time", started == times, f"{started} of {times}")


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


def open_link(path):
    sh(f"am start -a android.intent.action.VIEW -d 'orivyn://{path}' {APP}")
    time.sleep(1)


def versions():
    for f in ("terms-1.pdf", "terms-2.pdf"):
        push(f".local/samples/{f}")
        pick(f)
        wait("~The monthly fee is", 120)
    check("a newer copy of a document is noticed", bool(wait("~earlier item with mostly the same text. 1 sentence differs", 20)))
    shot("versions")
    tap("See what changed")
    wait("#compare")
    check("the change is shown", bool(scroll_to("~monthly fee is 40 EUR")) and bool(scroll_to("~monthly fee is 45 EUR")))


def reminders():
    tab("Tasks")
    type_text("Water the plants tomorrow at 6pm", "#quick-task")
    sh("input keyevent 66")
    tap("~^Task: Water the plants")
    wait("#task")
    hide_keyboard()
    tap(scroll_to("Home"))
    tap("Save")
    check("a task shows its topic", bool(wait("~18:00, home", 10)))
    check("tasks can be filtered by topic", bool(see("Any topic")))
    tap("Reminders")
    wait("#reminders")
    check("the reminder is listed", bool(wait("~17:30.*Water the plants", 10)))
    tap("~17:30.*Water the plants")
    shot("reminders")
    tap("Tomorrow at 9:00")
    check("a reminder can be moved", bool(wait("~09:00.*Water the plants", 10)))
    tap("~09:00.*Water the plants")
    tap("Turn off")
    time.sleep(1.5)
    check("a reminder can be turned off", not see("~Water the plants"))


def talk():
    ask("I need to send the garden plan to Tom Becker by Friday", "~Add this task")
    shot("said")
    check("a sentence becomes a suggestion, not a question", bool(see("~Send the garden plan")))
    tap("Add")
    check("adding it says where it went", bool(wait("~Added to your tasks", 10)))
    ask("What did I ask you about the blood type?", "~You asked before")
    check("earlier questions are remembered", bool(see("~What is my blood type")))
    shot("recall")


def one_item():
    tab("Memory")
    tap("~^Note: The landlord")
    wait("#item")
    tap(scroll_to("Ask about this"))
    wait("~Only about")
    type_text("What is the landlord called?", "#ask")
    hide_keyboard()
    tap("Send")
    check("one item can be asked about", bool(wait("~Tom Becker.*|~Open source 1", 90)))
    check("the answer stays with that item", bool(wait("~Open source 1: The landlord", 90)))
    shot("about")


def look():
    tab("Home")
    tap("Search everything")
    type_text("plants", "#search-box")
    wait("~^Task: Water", 15)
    hide_keyboard()
    tap("This month") if time.localtime().tm_mday < 30 else tap("This year")
    check("a time filter keeps tasks typed by hand", bool(wait("~^Task: Water", 10)))
    shot("filters")

    tab("Home")
    time.sleep(1)
    check("Home offers quick capture", bool(see("Write") and see("Record") and see("Scan")))
    shot("home-new")
    tap("Settings")
    tap(scroll_to("~How it is running"))
    wait("#health")
    check("speed is measured on the phone", bool(scroll_to("~^Search$")))
    shot("health")
    tap(scroll_to("Show a report"))
    text = wait("#report", 10).text
    check("the report holds no content", "Search:" in text and not re.search(r"plants|Becker|landlord|Brightwell", text), f"{len(text)} characters")


def formats():
    """Files the hub reads for the phone. invoice.pdf and lease.docx are covered by the document journey."""
    for f, text, what in (("budget.xlsx", "~Rent.*950", "a spreadsheet"), ("launch.pptx", "~Ship the beta in March", "a presentation"),
                          ("opening.html", "~open on Saturdays", "a web page")):
        push(f".local/samples/{f}")
        pick(f)
        _, s = seconds(lambda t=text: wait(t, 120))
        check(f"{what} is read", not see("~tracker"), f"{s} s")


def find_by():
    tab("Home")
    tap("Search everything")
    type_text("Heatwise", "#search-box")
    wait("#hit", 15)
    hide_keyboard()
    check("search lists people, firms and places", bool(wait("#entity-hit", 10)))
    shot("search-person")
    tap("#entity-hit")
    check("one of them shows what mentions it", bool(wait("Mentioned in", 10)) and bool(see("~landlord")))
    back()
    wait("#search-box")
    while not see("Pick days"):  # the row of times goes on to the right
        y = wait("Any time").mid[1]
        sh(f"input swipe 900 {y} 300 {y} 250")
        time.sleep(0.5)
    tap("Pick days")
    wait("From")
    tap([n for n in nodes() if n.desc == "Today" or n.text == "Today"][0])
    check("a range of days that fits keeps the item", bool(wait("#hit", 10)))
    tap(scroll_to("Until"))
    tap([n for n in nodes() if n.desc == "Yesterday" or n.text == "Yesterday"][-1])
    tap([n for n in nodes() if n.desc == "Yesterday" or n.text == "Yesterday"][0])
    check("a range before it was saved finds nothing", bool(wait("No matches", 10)))
    shot("search-days")


def home_help():
    tab("Tasks")
    type_text("Ask Heatwise about the boiler tomorrow", "#quick-task")
    sh("input keyevent 66")
    wait("~^Task: Ask Heatwise")
    type_text("Sort the photos", "#quick-task")
    sh("input keyevent 66")
    tap("~^Task: Sort the photos")
    wait("#task")
    hide_keyboard()
    tap(scroll_to("High"))
    tap("Save")
    tab("Home")
    check("Home shows the item that belongs to a task", bool(scroll_to("May help")) and bool(scroll_to("~For .(Ask Heatwise|Send the garden plan)")))
    shot("may-help")
    check("Home shows important tasks without a date", bool(scroll_to("Still open")) and bool(scroll_to("~^Task: Sort the photos")))
    shot("still-open")


def spend():
    ask("I spent 12.50 EUR on lunch today", "~Record this expense")
    check("a sentence about spending becomes an expense to approve", bool(see("~12[.,]50, today")))
    shot("spent")
    tap("Add")
    time.sleep(2)
    open_link("money")
    check("an expense said to the assistant is recorded", bool(wait("~Lunch.*", 10)) and bool(see("~12[.,]50")))
    shot("money")


SCREENS = ("", "memory", "capture", "tasks", "assistant", "search", "note", "record", "scan", "money", "calendar", "reminders", "review", "graph",
           "conversations", "settings", "settings/hub", "settings/models", "settings/data", "settings/briefing", "settings/health")


def access():
    """What a screen reader depends on: everything that can be pressed has a name and is big enough to hit."""
    density = int(re.search(r"(\d+)\s*$", sh("wm density").strip())[1]) / 160
    unnamed, small = [], []
    for path in SCREENS:
        open_link(path)
        time.sleep(1.2)
        hide_keyboard()
        assert not see("#aerr_wait"), "a message from Android covers the app"
        for n in pressable():
            name = n["name"]
            if not name:
                unnamed.append(f"{path or 'home'} {n['box']}")
            w, h = (n["box"][2] - n["box"][0]) / density, (n["box"][3] - n["box"][1]) / density
            if min(w, h) < 43.5 and n["whole"]:
                small.append(f"{path or 'home'} “{name[:30]}” {w:.0f}x{h:.0f}")
        if path not in SCREENS[:5]:  # the first five are the tabs
            back()
    check("everything that can be pressed has a name", not unnamed, "; ".join(dict.fromkeys(unnamed)) or f"{len(SCREENS)} screens")
    check("everything that can be pressed is at least 44 dp", not small, "; ".join(dict.fromkeys(small)) or f"{len(SCREENS)} screens")


def crash():
    """Only in a test build in which compare?a=crash throws."""
    open_link("compare?a=crash")
    check("a broken screen says so", bool(wait("#sorry", 15)))
    shot("sorry")
    tap("Go back")
    tab("Home")
    check("the rest of the app goes on", bool(wait("#home", 10)))
    tap("Settings")
    tap(scroll_to("~How it is running"))
    n = scroll_to("~screen compare: Error")
    check("the problem is noted without its content", bool(n) and not see("~diary|4711"))
    shot("problem")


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
    tap(scroll_to("~Invoice INV-2041"))
    tap(wait("View the original", 15))
    time.sleep(2)
    shot("restored")
    check("restored files open", bool(see("#viewer")) and not see("~could not"))
    sh("rm /sdcard/Download/backup.orivyn")


def get_model(title, limit):
    open_link("settings/models")
    wait("#models")
    for _ in range(8):  # the card of this model with its button in view
        ns = nodes()
        n = see(title, ns)
        b = n and next((x for x in ns if x.text in ("Download", "Remove") and 0 < x.box[1] - n.box[1] < 450), None)
        if b:
            break
        sh("input swipe 540 1700 540 1200 300")
        time.sleep(0.6)
    t = time.time()
    tap(b)

    def there():
        ns = nodes()
        n = see(title, ns)
        return n and any(x.text == "Remove" and 0 < x.box[1] - n.box[1] < 450 for x in ns)
    while not there() and time.time() - t < limit and not see("~was not installed"):
        time.sleep(3)
    check(f"downloaded and verified: {title}", bool(there()), f"{time.time() - t:.0f} s")


def no_hub():
    """The way most people start: no hub, everything on the phone. Needs an emulator with 4 GB of memory and downloads about 630 MB.
    On a 32-bit image, such as android-30 google_apis x86, it checks what an older phone gets instead."""
    import mic
    launch(clear=True)
    wait("#onboarding", 90)
    adb("logcat", "-G", "16M")
    tap("Continue"); tap("Continue"); allow_reminders(); tap("Continue"); tap("Start using ORIVYN")
    check("the app starts without a hub", bool(wait("#home", 30)))
    push(".local/samples/invoice.pdf")
    pick("invoice.pdf")
    _, s = seconds(lambda: wait("~Brightwell Studio", 120))
    check("a PDF is read without any model", True, f"{s} s")
    old = "arm64-v8a" not in sh("getprop ro.product.cpu.abilist")  # a 32-bit system: only transcription can run on it
    if old:
        open_link("settings/models")
        wait("#models")
        said = " ".join(n.text for n in nodes() if n.text)
        shot("no-hub-32-bit-models")
        check("a 32-bit phone is offered only what it can run", "32-bit version of Android" in said and "Transcription, fast" in said and "Search by meaning" not in said and "Answers and summaries" not in said)
    else:
        get_model("Search by meaning", 240)
    get_model("Transcription, fast", 240)
    tab("Capture")
    tap("Record. Speak, get a transcript")
    tap("Start recording")
    for _ in range(15):
        if microphone(seconds=1):
            break
        if n := see("~While using the app"):
            tap(n)
    mic.play(str(ROOT / ".local/meeting.wav"))
    sh("input tap 776 2195")  # Pause
    wait("Continue", 10)
    tap("Stop and save")
    wait("#item")
    _, s = seconds(lambda: wait("~garden project", 900 if old else 300))  # the emulator translates 32-bit ARM code slowly
    check("a recording becomes a transcript", True, f"{s} s")
    if not old:
        get_model("Answers and summaries", 900)
    end = ["~Words and numbers match", "~ould not be fully checked", "~Taken directly from", "~Too little memory"]
    _, s = ask("How much is the invoice?", end, 420)
    said = " ".join(n.text for n in nodes() if n.text)
    shot("no-hub-answer")
    # A passage that holds the amount is not an answer.
    if old:
        check("without a language model, a question shows the passage", "INV-2041" in said and "Taken directly from" in said, f"{s} s")
        tap("~^ ?1 ?$")  # the quote stops before the total; its source has it
        check("the source of the passage opens with the total", bool(wait("~701\\.00", 20)))
    else:
        check("the model on the phone writes the answer", "701" in said and "Taken directly from" not in said and "Too little" not in said, f"{s} s")
    quiet_log(adb("logcat", "-d"))
    launch()
    wait("#home", 60)
    tab("Memory")
    check("everything is there after a restart", bool(wait("~[Ii]nvoice", 20)))


def share_text(text):
    """Telugu and Hindi cannot be typed through adb, but another app can share them."""
    sh(f"am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT '{text}' {APP}")


def recording(on, limit=20):
    """The moving wave keeps Android's tool from reading the screen, so the microphone itself is asked. Then the recording is thrown away."""
    end = time.time() + limit
    while time.time() < end:
        ops = sh(f"cmd appops get {APP} RECORD_AUDIO")
        if ("running" in ops) == on:
            return True
        time.sleep(1)
    return False


def new_key():
    """From an app with another signing key to this one, as DEPLOYMENT.md describes it. OLD_APK and NEW_APK name the two files."""
    old, new = os.environ["OLD_APK"], os.environ["NEW_APK"]
    adb("uninstall", APP)
    adb("install", old, timeout=180)
    setup()
    n = wait("~device-.*@example.com")
    email = re.search(r"device-\d+@example\.com", f"{n.text} {n.desc}")[0]
    tab("Capture")
    tap("Write. A note or a list")
    type_text("Spare key is under the blue pot", "#note-body")
    hide_keyboard()
    tap("Save")
    time.sleep(3)
    open_hub()
    wait("Connected", 40)
    tap("Sync now")
    time.sleep(12)
    r = subprocess.run([ADB, "-s", SERIAL, "install", "-r", new], capture_output=True, text=True)
    check("Android refuses the new key over the old app", "UPDATE_INCOMPATIBLE" in r.stdout + r.stderr)
    adb("uninstall", APP)
    adb("install", new, timeout=180)
    launch(clear=True)
    wait("#onboarding", 90)
    tap("Continue"); tap("Continue"); allow_reminders(); tap("Continue")
    tap("Start using ORIVYN")
    wait("#home")
    tap("#sync-line")
    connect(email, PASSWORD)
    check("the new app signs in to the same account", bool(wait("Connected", 40)))
    tab("Memory")
    check("the note is back from the hub", bool(wait("~blue pot", 60)))
    open_hub()
    scroll_to("Change password")
    shot("hub-password")
    tap("Change password")
    fill("wrong password", "another password 2", "another password 2")
    check("a wrong present password changes nothing", bool(wait("~present password is not right", 20)))
    tap(scroll_to("Cancel")); tap(scroll_to("Change password"))
    fill(PASSWORD, "another password 2", "another password 3")
    check("two different new passwords are refused", bool(wait("~not the same", 20)))
    tap(scroll_to("Cancel")); tap(scroll_to("Change password"))
    fill(PASSWORD, "another password 2", "another password 2")
    check("the password is changed", bool(wait("The password was changed.", 20)))
    tap(scroll_to("Sync now", down=False))
    check("this phone stays signed in", bool(wait("Connected", 30)))
    check("no errors in the log", not errors(), str(errors()[:1]))


def open_hub():
    sh(f"am start -a android.intent.action.VIEW -d orivyn://settings/hub {APP}")
    time.sleep(2)


def connect(email, password):
    for value, field in ((HUB, "#hub-url"), (email, "#hub-email"), (password, "#hub-password")):
        type_text(value, field)
    hide_keyboard()
    tap([n for n in nodes() if "Sign in" in (n.text, n.desc)][-1])


def fill(now, first, second):
    for value, field in ((now, "#password-now"), (first, "#password-next"), (second, "#password-again")):
        hide_keyboard()
        scroll_to(field)
        type_text(value, field)
    hide_keyboard()
    tap(scroll_to("Save"))


def everyday():
    """Calendar, reading aloud, the week, the widget and the button in quick settings."""
    uri, sync = "content://com.android.calendar", "?caller_is_syncadapter=true\\&account_name=test\\&account_type=LOCAL"
    if "test calendar" not in sh(f"content query --uri {uri}/calendars --projection calendar_displayName"):
        sh(f"content insert --uri {uri}/calendars{sync} --bind account_name:s:test --bind account_type:s:LOCAL --bind name:s:test --bind calendar_displayName:s:'test calendar' --bind calendar_access_level:i:700 --bind ownerAccount:s:test --bind visible:i:1 --bind sync_events:i:1 --bind calendar_color:i:255")
    cal = re.findall(r"_id=(\d+)", sh(f"content query --uri {uri}/calendars --projection _id --where \"account_name='test'\""))[0]
    start = (int(sh("date +%s")) // 3600 + 1) * 3600
    sh(f"content insert --uri {uri}/events --bind calendar_id:i:{cal} --bind title:s:'Lunch with Priya' --bind dtstart:l:{start * 1000} --bind dtend:l:{(start + 3600) * 1000} --bind eventTimezone:s:UTC")
    launch(clear=True)
    wait("#onboarding", 90)
    tap("Continue"); tap("Continue"); allow_reminders(); tap("Continue")
    tap("Start using ORIVYN")
    wait("#home", 60)
    tab("Home")
    check("without permission no events are shown", not see("~Lunch with Priya"))
    open_link("settings/briefing")
    tap("~Events from this phone.s calendar")
    if n := wait("~^(Allow|ALLOW)$", 10):
        tap(n)
    time.sleep(1)
    back()
    tab("Home")
    late = sh("date +%H").strip() == "23"
    check("an event of the phone's calendar is in Today", late or bool(scroll_to("~Lunch with Priya")), "too late in the day to tell" if late else "")
    shot("today-events")
    ask("What is on my calendar this week?", "~Lunch with Priya", 30)
    check("a question about the calendar is answered", True)
    tap(scroll_to("Read aloud"))
    check("the answer is read aloud", bool(wait("Stop reading", 15)))
    shot("read-aloud")
    if n := see("Stop reading"):
        tap(n)
    check("reading can be stopped", bool(wait("Read aloud", 10)))
    ask("How was my week?", "~In the last 7 days you finished", 30)
    open_link("week")
    check("the week opens", bool(wait("#week", 15)))
    shot("week")

    share_text("शर्मा जी का किराया। मुझे शुक्रवार तक किराया भरना है।")
    if n := wait("~^(Save|Keep)", 15):
        tap(n)
    check("a Hindi note gives a task with its date", bool(scroll_to("~किराया भरना")))
    shot("hindi")
    open_link("search?q=")

    open_link("record")
    time.sleep(3)
    check("a link does not start the microphone", not see("~[Rr]ecording…") and not see("Stop and save"))
    shot("record-link")
    back()

    open_link("settings/quick")
    wait("#quick", 15)
    tap("Add the widget")
    wait("~(?i)add to home screen|add automatically", 15)
    tap(see("~(?i)add automatically") or see("~(?i)add to home screen"))  # on Android 11 the second is only the title
    time.sleep(2)
    sh("input keyevent 3")
    time.sleep(2)
    for _ in range(3):
        if see("~^Record$"):
            break
        sh("input swipe 900 1200 150 1200 250")
        time.sleep(1.5)
    shot("widget")
    check("the widget is on the home screen", bool(see("#record")) or bool(see("~^Record$")))
    tap(see("#record") or see("~^Record$"))
    if n := wait("~While using the app", 8):
        tap(n)
    check("one tap on the widget records", recording(True))
    shot("widget-record")
    sh(f"am force-stop {APP}")
    check("closing the app stops the microphone", recording(False))
    name = f"{APP}/{APP}.nativekit.RecordTile"
    sh("input keyevent 3")
    sh(f"cmd statusbar add-tile {name}")
    time.sleep(2)
    sh("cmd statusbar expand-settings")
    time.sleep(2)
    shot("tile")
    sh(f"cmd statusbar click-tile {name}")
    check("the button in quick settings records", recording(True, 30))
    time.sleep(2)
    shot("tile-record")
    sh(f"am force-stop {APP}")
    sh(f"cmd statusbar remove-tile {name}")
    launch()
    wait("#home", 60)
    check("opening the app afterwards does not record", recording(False, 5))


def quiet_log(log):
    """No private text in the phone's own log, neither as text nor as the model's token numbers."""
    own = [x for x in log.splitlines() if re.search(r"RNLlama|RNWhisper|ReactNative|orivyn", x, re.I)]
    bad = [x for x in own if re.search(r"Brightwell|garden project|How much is|INV-2041|(\d{2,6} ){12}", x)]
    check("the phone's log holds no private text", len(own) > 20 and not bad, bad[0][:200] if bad else f"{len(own)} lines")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    steps = {f.__name__: f for f in (setup, document, voice, memory, versions, reminders, talk, one_item, look, formats, find_by, home_help, spend, access, offline, briefing, privacy)}
    extra = {"crash": crash, "recordings": recordings, "no_hub": no_hub, "everyday": everyday, "new_key": new_key}
    for name in sys.argv[1:] or steps:
        print(f"-- {name}", flush=True)
        try:
            (steps | extra)[name]()
        except AssertionError as e:
            check(name, False, str(e)[:1500])
            if name == "setup":  # nothing after it can mean anything
                break
        if name != "crash" and (e := errors()):
            check(f"{name}: no errors in the app log", False, e[0])
    print(f"{sum(results)} of {len(results)} checks passed")
    sys.exit(0 if all(results) else 1)
