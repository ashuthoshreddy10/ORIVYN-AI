"""Orivy Voice on a running app: the wake phrase, a spoken task, a confirmation, and every way the listening has to stop.

Before: as for journeys.py, and a folder with spoken requests, made on Windows by wakeword/spoken.ps1: SPOKEN=<folder>.
Usage:  python scripts/device/orivy.py [broken prepare app change question document background traffic cost sleep silent call assistant restart]
"""
import os
import re
import sys
import time
from pathlib import Path

import mic
from journeys import allow_reminders, check, get_model, tab
from ui import APP, adb, errors, hide_keyboard, launch, nodes, scroll_to, see, sh, shot, tap, type_text, wait

SPOKEN = Path(os.environ.get("SPOKEN", "."))
SERVICE = f"{APP}/app.orivyn.nativekit.ListenService"


def close():
    for _ in range(3):
        if not (n := see("Close") or see("Stop")):
            return
        tap(n)


def say(name):
    if not until(recording, 6):  # the emulator takes sound only while a microphone is open
        raise AssertionError(f"nobody listens to {name}")
    for again in (True, False):
        before = holes()
        mic.play(str(SPOKEN / f"{name}.wav"))
        lost = (holes() - before) * 0.016
        if lost < 0.5 or not again:
            return
        # The emulator's own sound driver puts silence into the sound at times. Such a request says nothing about ORIVYN.
        print(f"note  the emulator lost {lost:.1f} s of {name}, so it is said again", flush=True)
        until(lambda: see("#voice-reply") or see("#voice-question") or "Listening for" in notice(), 25)
        time.sleep(8)
        close()
        until(recording, 10)


def holes():
    return int(sh("logcat -d | grep -c 'late delivering'").strip() or 0)


def service():
    return "ListenService" in sh(f"dumpsys activity services {APP} | grep 'ServiceRecord.*ListenService'")


def recording():
    """What Android's own audio system reports, not what the app says about itself."""
    return "running" in sh(f"cmd appops get {APP} RECORD_AUDIO")


def notice():
    out = sh("dumpsys notification --noredact")
    part = [b for b in out.split("NotificationRecord(") if f"pkg={APP}" in b[:200] and "orivy-listening" in b]
    m = [(re.search(r"android.title=String \((.*?)\)", b), re.search(r"android.text=String \((.*?)\)", b)) for b in part]
    return " | ".join(f"{a[1] if a else ''}: {t[1] if t else ''}" for a, t in m)


def until(fn, seconds=20):
    end = time.time() + seconds
    while time.time() < end:
        if v := fn():
            return v
        time.sleep(0.5)
    return fn()


def open_settings():
    launch()
    wait("#home", 60)
    tap("Settings")
    tap(scroll_to("~^Orivy Voice"))
    wait("#voice-settings")


def reply(seconds=60):
    """The panel keeps moving while it works, so it is read once it rests."""
    n = until(lambda: see("#voice-reply"), seconds)
    return " ".join(x.text for x in nodes() if x.text) if n else ""


def prepare(model=True):
    """A fresh app without a hub, and the small transcription model (32 MB)."""
    for _ in range(12):  # Android's own bar hangs after starting on a slow computer, and its message covers every screen
        if not see("~isn.t responding"):
            break
        tap("Wait")
        time.sleep(5)
    launch(clear=True)
    wait("#onboarding", 90)
    tap("Continue"); tap("Continue"); allow_reminders(); tap("Continue"); tap("Start using ORIVYN")
    wait("#home", 30)
    if model:
        get_model("Transcription, fast", 240)


def app():
    open_settings()
    if see("~^Listening for"):  # left on by an earlier run
        tap("~^Answer to “Hey Orivy”")
        time.sleep(2)
    check("nothing listens while it is turned off", not recording() and see("~^Not listening") is not None)
    tap("~^Answer to “Hey Orivy”")
    if n := see("~While using the app"):
        tap(n)
    wait("~^Listening for “Hey Orivy” while", 15)
    shot("orivy-app-on")
    check("the microphone is open, and Android says so", until(recording, 5))
    say("hey_task")
    said = reply()
    shot("orivy-task")
    check("a spoken request becomes a task", "remind you tomorrow at 9" in said, said[-160:])
    close()
    tab("Tasks")
    check("the task is in the list", until(lambda: see("~^Call the bank"), 10) is not None)
    say("hey_del")
    q = until(lambda: see("#voice-question"), 60)
    check("deleting asks first", q is not None and "Delete" in q.text, q.text if q else "")
    shot("orivy-confirm")
    say("say_cancel")
    time.sleep(6)
    check("“cancel” keeps the task", see("~^Call the bank") is not None)
    sh("input keyevent 3")
    check("leaving ORIVYN closes the microphone", until(lambda: not recording(), 10))


def alarm(clock):
    """Whether Android itself holds an alarm of the app for that time tomorrow."""
    day = sh("date -d tomorrow +%F").strip()
    out = sh(f"dumpsys alarm | grep -A 6 'RTC_WAKEUP.*{APP}'")
    return f"{day} {clock}" in out


def change():
    """The bank task from the step before: its reminder moves with it, and goes when it is not wanted."""
    launch_keep()
    time.sleep(3)
    close()
    tab("Home")
    say("hey_task")
    reply()
    close()
    check("the reminder is set for nine", until(lambda: alarm("09:00"), 15))
    say("hey_move")
    said = reply()
    check("the task moves to ten", "tomorrow at 10" in said, said[-160:])
    check("and is reminded of at ten, not half an hour early", until(lambda: alarm("10:00"), 15) and not alarm("09:30"))
    close()
    say("hey_unremind")
    said = reply()
    shot("orivy-unremind")
    check("“cancel the bank reminder” takes it off", "No more reminder" in said, said[-160:])
    check("and Android holds no alarm for it any more", until(lambda: not alarm("10:00"), 15))
    close()


def broken():
    """No way to turn speech into words: the reason stays to be read. Uses a fresh app without a model, and ends with it."""
    prepare(model=False)
    old = sh("settings get secure voice_recognition_service").strip()
    packages = sorted({p.split("/")[0].strip() for p in sh("cmd package query-services --brief -a android.speech.RecognitionService").splitlines() if "/" in p and APP not in p})
    for p in packages:
        sh(f"pm disable-user --user 0 {p}")
    try:
        open_settings()
        tap("~^Answer to “Hey Orivy”")
        if n := see("~While using the app"):
            tap(n)
        wait("~^Listening for “Hey Orivy” while", 15)
        say("hey_task")
        said = reply()
        check("it says why nothing was understood", "speech into words" in said or "written down" in said, said[-200:])
        time.sleep(15)
        still = " ".join(n.text for n in nodes() if n.text)
        shot("orivy-error")
        check("and the reason is still there 15 seconds later", "speech into words" in still or "written down" in still, still[-200:])
        check("under a title that says it failed", "That did not work" in still)
        check("while it listens for the phrase again", until(recording, 5))
        close()
        check("closing it takes it away", until(lambda: not see("#voice-reply"), 5))
    finally:
        for p in packages:
            sh(f"pm enable {p}")
        sh(f"settings put secure voice_recognition_service {old}")


def background():
    open_settings()
    if service():  # left on by an earlier run
        tap("~^Also in the background")
        until(lambda: not service(), 10)
        time.sleep(1)
    tap("~^Also in the background")
    tap("~^Turn on$")
    for _ in range(3):  # Android asks for the microphone and for notifications
        time.sleep(2)
        if n := see("~^While using the app$") or see("~^Allow$"):
            tap(n)
    wait("~also in the background", 15)
    check("the service runs and has its notification", service() and "Listening for" in notice(), notice())
    sh("input keyevent 3")
    time.sleep(2)
    check("it goes on after leaving ORIVYN", recording())
    shot("orivy-home")
    say("hey_expense")
    said = until(lambda: (n := notice()) and "Listening for" not in n and "250" in n and n, 60)
    check("a request is carried out while ORIVYN is not on the screen", bool(said), said or notice())
    check("and it goes back to waiting", until(lambda: "Listening for" in notice(), 60))


def launch_keep():
    sh(f"am start -n {APP}/.MainActivity")
    time.sleep(3)


def sleep():
    sh("input keyevent 223")
    time.sleep(4)
    check("it listens with the screen off", recording() and "Listening for" in notice(), notice())
    say("hey_task")
    woke = until(lambda: "Listening for" not in notice(), 8)
    check("the phrase is heard with the screen off", woke, notice())
    check("and it goes back to waiting", until(lambda: "Listening for" in notice(), 90))
    sh("input keyevent 224; wm dismiss-keyguard")


def call():
    adb("emu", "gsm", "call", "5551234")
    check("a call takes the microphone", until(lambda: "Paused during the call" in notice(), 12), notice())
    adb("emu", "gsm", "cancel", "5551234")
    check("it comes back after the call", until(lambda: "Listening for" in notice() and recording(), 15), notice())
    sh(f"pm revoke {APP} android.permission.RECORD_AUDIO")  # Android ends the app when a permission is taken away
    time.sleep(4)
    check("without the permission nothing listens, and nothing says it does", not recording() and "Listening for" not in notice(), notice())
    sh(f"pm grant {APP} android.permission.RECORD_AUDIO")


def question():
    """An answer that must come from a saved note, by voice."""
    launch_keep()
    close()
    tab("Capture")
    tap("Write. A note or a list")
    type_text("The rent for Hill Street is 900 euros a month.", "#note-body")
    hide_keyboard()
    tap("Save")
    wait("#item")
    time.sleep(3)
    tab("Home")
    say("hey_rent")
    said = reply()
    shot("orivy-answer")
    check("a question is answered from what was saved", "900" in said, said[-200:])
    until(lambda: see("Talk"), 30)  # it has finished speaking
    tap("~^ ?1 ?$")
    check("and its source opens the note", bool(until(lambda: see("#item"), 10)))


def silent():
    """The microphone switched off in quick settings: ORIVYN must not claim to listen."""
    sh("cmd sensor_privacy enable 0 microphone")
    check("a switched-off microphone is noticed", until(lambda: "switched off in quick settings" in notice(), 40), notice())
    sh("cmd sensor_privacy disable 0 microphone")
    check("it recovers when it is switched on again", until(lambda: "Listening for" in notice(), 60), notice())


def document():
    """A saved PDF, found by its words and opened by voice."""
    import journeys
    launch_keep()
    close()
    journeys.push(".local/samples/invoice.pdf")
    journeys.pick("invoice.pdf")
    wait("~Brightwell Studio", 120)
    time.sleep(3)
    tab("Home")
    say("hey_invoice")
    until(lambda: see("#item"), 30)
    shot("orivy-document")
    check("a saved document is found and opened", bool(see("#item")) and bool(see("~Brightwell")), " ".join(n.text for n in nodes() if n.text)[-200:])


def traffic():
    """Counts every packet of the app in Android's own firewall, from the phrase to the finished task. No hub is connected."""
    adb("root")  # the shell loses this with every restart, and only root can count packets
    time.sleep(3)
    adb("wait-for-device", timeout=60)
    uid = re.search(r"userId=(\d+)|appId=(\d+)", sh(f"dumpsys package {APP}"))
    uid = uid[1] or uid[2]
    rule = f"OUTPUT -m owner --uid-owner {uid} ! -o lo"
    for t in ("iptables", "ip6tables"):
        sh(f"{t} -I {rule}")
    say("hey_task")
    woke = until(lambda: "Listening for" not in notice(), 10)
    until(lambda: "Listening for" in notice(), 60)
    time.sleep(3)
    sent = [int(m[1]) for t in ("iptables", "ip6tables") for m in [re.search(rf"^\s*(\d+)\s+\d+\s.*owner UID match {uid}", sh(f"{t} -nvxL OUTPUT"), re.M)] if m]
    for t in ("iptables", "ip6tables"):
        sh(f"{t} -D {rule}")
    check("nothing leaves the phone from the phrase to the task", woke and len(sent) == 2 and sum(sent) == 0, f"woke: {bool(woke)}, packets: {sent}")


def cost():
    """Processor time and memory while it waits. An emulator tells about the order of size, not about a phone."""
    sh("input keyevent 3")
    pid = sh(f"pidof {APP}").split()[0]
    ticks = lambda: sum(map(int, sh(f"cat /proc/{pid}/stat").rsplit(")", 1)[1].split()[11:13]))  # noqa: E731
    time.sleep(20)
    a, t = ticks(), time.time()
    time.sleep(60)
    share = (ticks() - a) / (time.time() - t)
    pss = re.search(r"TOTAL PSS:\s+(\d+)", sh(f"dumpsys meminfo {APP}"))
    check("waiting costs little", share < 5, f"{share:.2f} % of one core, {int(pss[1]) // 1024 if pss else '?'} MB for the whole app")


def restart():
    """After a restart Android allows no microphone until ORIVYN was opened. It must say so and not pretend."""
    adb("reboot")
    time.sleep(20)
    adb("wait-for-device", timeout=240)
    until(lambda: sh("getprop sys.boot_completed").strip() == "1", 240)
    adb("root")
    sh("wm dismiss-keyguard")
    n = until(notice, 150)  # Android takes a minute or two to tell apps that it has started
    check("after a restart it says that it does not listen", "is off" in n and not recording(), n)
    launch_keep()
    check("opening ORIVYN brings it back", until(lambda: "Listening for" in notice() and recording(), 60), notice())


def assistant():
    sh(f"cmd role add-role-holder android.app.role.ASSISTANT {APP}")
    check("Android accepts ORIVYN as the assistant", APP in sh("cmd role get-role-holders android.app.role.ASSISTANT"))
    launch_keep()
    sh("input keyevent 3")
    time.sleep(1)
    sh("input keyevent 219")
    time.sleep(3)
    shot("orivy-assistant")
    check("the assistant button opens its panel over the home screen", see("#orivy_state") is not None)
    sh(f"cmd role remove-role-holder android.app.role.ASSISTANT {APP}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    import journeys
    steps = {f.__name__: f for f in (broken, prepare, app, change, question, document, background, traffic, cost, sleep, silent, call, assistant, restart)}
    for name in sys.argv[1:] or steps:
        print(f"-- {name}", flush=True)
        try:
            steps[name]()
        except AssertionError as e:
            check(name, False, str(e)[:1200])
        if e := errors():
            check(f"{name}: no errors in the app log", False, e[0])
    print(f"{sum(journeys.results)} of {len(journeys.results)} checks passed")
    sys.exit(0 if all(journeys.results) else 1)
