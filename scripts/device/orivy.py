"""Orivy Voice on a running app: the wake phrase, a spoken task, a confirmation, and every way the listening has to stop.

Before: as for journeys.py, and a folder with spoken requests, made on Windows by wakeword/spoken.ps1: SPOKEN=<folder>.
Usage:  python scripts/device/orivy.py [broken prepare app change question document background traffic cost sleep silent call saver doze interrupt killed long assistant panel restart]
MINUTES=<n> for "long", 10 otherwise.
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


def say(name, done=""):
    """`done` is what the panel says when it was understood all the same. Said twice, there would be two tasks."""
    if not until(recording, 6):  # the emulator takes sound only while a microphone is open
        raise AssertionError(f"nobody listens to {name}")
    for again in (3, 2, 1, 0):
        began = sh("date '+%m-%d %H:%M:%S.000'").strip()
        mic.play(str(SPOKEN / f"{name}.wav"))
        lost = holes(began) * 0.016
        if lost < 0.5 or not again:
            return
        if done and until(lambda: any(done in n.text for n in nodes() if n.text), 25):
            return
        # The emulator's own sound driver puts silence into the sound at times. Such a request says nothing about ORIVYN.
        print(f"note  the emulator lost {lost:.1f} s of {name}, so it is said again", flush=True)
        until(lambda: see("#voice-reply") or see("#voice-question") or "Listening for" in notice(), 25)
        time.sleep(8)
        close()
        until(recording, 10)


def holes(since):
    return int(sh(f"logcat -d -T '{since}' | grep -c 'late delivering'").strip() or 0)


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
    """The panel keeps moving while it works, so it is read once it rests. Every change asks first: this agrees with a tap."""
    n = until(lambda: see("#voice-yes") or see("#voice-reply") or see("#voice-error"), seconds)
    if n and (yes := see("#voice-yes")):
        tap(yes)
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


def turn_on():
    open_settings()
    if not see("~^Listening for"):
        tap("~^Answer to “Hey Orivy”")
        if n := see("~While using the app"):
            tap(n)
    wait("~^Listening for “Hey Orivy” while", 15)
    time.sleep(15)  # the emulator swallows most of what is said to a microphone that has only just opened


def hear(name):
    """Plays it once and returns how many seconds of it the emulator swallowed."""
    until(recording, 10)
    began = sh("date '+%m-%d %H:%M:%S.000'").strip()
    mic.play(str(SPOKEN / f"{name}.wav"))
    return holes(began) * 0.016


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
    time.sleep(15)
    for _ in range(6):  # a request with a hole in it can leave a task without its time, so each try begins with an empty app
        if hear("hey_task") < 0.5:
            break
        print("note  the emulator lost sound, so this begins again", flush=True)
        prepare(model=False)
        turn_on()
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
    close()
    until(recording, 10)
    say("hey_del", "Delete “Call the bank”?")
    until(lambda: see("#voice-question"), 60)
    say("say_yes")
    time.sleep(6)
    check("a spoken “yes” deletes nothing", see("~^Call the bank") is not None and see("#voice-yes") is not None)
    tap("#voice-yes")
    check("the button deletes it", until(lambda: not see("~^Call the bank"), 20))
    close()
    sh("input keyevent 3")
    check("leaving ORIVYN closes the microphone", until(lambda: not recording(), 10))


def alarm(clock):
    """Whether Android itself holds an alarm of the app for that time tomorrow."""
    day = sh("date -d tomorrow +%F").strip()
    out = sh(f"dumpsys alarm | grep -A 6 'RTC_WAKEUP.*{APP}'")
    return f"{day} {clock}" in out


def change():
    """The bank task: its reminder moves with it, and goes when it is not wanted. Needs a phone without other bank tasks."""
    launch_keep()
    time.sleep(3)
    close()
    tab("Home")
    say("hey_task", "remind you tomorrow at 9")
    reply()
    close()
    check("the reminder is set for nine", until(lambda: alarm("09:00"), 15))
    say("hey_move", "tomorrow at 10")
    said = reply()
    check("the task moves to ten", "tomorrow at 10" in said, said[-160:])
    check("and is reminded of at ten, not half an hour early", until(lambda: alarm("10:00"), 15) and not alarm("09:30"))
    close()
    say("hey_unremind", "No more reminder")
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
    check("a request is asked about while ORIVYN is not on the screen", bool(said), said or notice())
    check("and without an agreement it goes back to waiting", until(lambda: "Listening for" in notice(), 60))
    launch_keep()
    sh(f"am start -a android.intent.action.VIEW -d orivyn://money {APP}")
    time.sleep(3)
    check("and has recorded no expense", see("~250") is None)
    sh("input keyevent 3")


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
    """Counts every packet of the app in Android's own firewall, from the phrase to the end of the question. No hub is connected."""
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
    check("nothing leaves the phone from the phrase to the end of the question", woke and len(sent) == 2 and sum(sent) == 0, f"woke: {bool(woke)}, packets: {sent}")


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


def saver():
    """The battery saver pauses it, says so, and lets it go on."""
    sh("cmd battery unplug; cmd battery set level 40; settings put global low_power 1")
    try:
        check("the battery saver pauses it, and the notification says why", until(lambda: "battery saver" in notice().lower() and not recording(), 20), notice())
    finally:
        sh("settings put global low_power 0; cmd battery reset")
    check("it goes on without the battery saver", until(lambda: "Listening for" in notice() and recording(), 30), notice())


def doze():
    """Android's deepest sleep, forced. On a phone it takes about an hour without movement to come this far."""
    sh("cmd battery unplug; input keyevent 223")
    time.sleep(3)
    sh("dumpsys deviceidle force-idle")
    state = sh("dumpsys deviceidle get deep").strip()
    try:
        time.sleep(30)
        check("it still listens in Android's deep sleep", state == "IDLE" and recording() and "Listening for" in notice(), f"{state}; {notice()}")
        say("hey_task")
        check("the phrase is heard in deep sleep", until(lambda: "Listening for" not in notice(), 8), notice())
        check("and it goes back to waiting", until(lambda: "Listening for" in notice() and recording(), 90), notice())
    finally:
        sh("dumpsys deviceidle unforce; cmd battery reset; input keyevent 224; wm dismiss-keyguard")


def interrupt():
    """Its voice stops when the person says so, and the listening ends with one tap on the start screen."""
    launch_keep()
    close()
    tab("Home")
    until(recording, 10)
    # The moving panel cannot be read by the tool that lists the screen, so this goes by what Android's audio system plays.
    own = sh(f"pm list packages -U {APP}").split("uid:")[1].split()[0]
    speaks = lambda: any(u != own for u in re.findall(r"u/pid:(\d+)/\d+ state:started attr:AudioAttributes: usage=USAGE_ASSISTANT content=CONTENT_TYPE_SPEECH", sh("dumpsys audio")))  # noqa: E731
    mic.play(str(SPOKEN / "hey_rent.wav"))
    began = until(speaks, 30)
    shot("orivy-speaking")
    check("the answer is spoken", bool(began))
    if began:
        width, height = map(int, sh("wm size").split()[-1].split("x"))
        sh(f"input tap {width // 2} {int(height * 0.933)}")  # "Interrupt", see the picture
        check("“Interrupt” silences it within a second", until(lambda: not speaks(), 1))
    until(lambda: see("#voice-reply"), 20)
    close()


def killed():
    """Android ends the app without a word, as makers' battery managers do. Needs root on the emulator."""
    adb("root")
    time.sleep(3)
    adb("wait-for-device", timeout=60)
    launch_keep()
    sh("input keyevent 3")
    time.sleep(2)
    old = sh(f"pidof {APP}").split()
    sh(f"kill -9 {' '.join(old)}")
    time.sleep(1)
    gone = not recording()
    back = until(lambda: (p := sh(f"pidof {APP}").split()) and p != old, 90)
    time.sleep(12)
    n = notice()
    check("after being killed nothing claims to listen that does not", gone and ("Listening for" not in n or recording()), f"back by itself: {bool(back)}; {n}")
    if "Listening for" not in n:  # Android gives no sound to a service that it started by itself
        launch_keep()
    check("opening ORIVYN is enough to go on", until(lambda: "Listening for" in notice() and recording(), 40), notice())
    sh("input keyevent 3")
    time.sleep(2)
    say("hey_task")
    check("and the phrase is heard again", until(lambda: "Listening for" not in notice(), 8), notice())
    until(lambda: "Listening for" in notice(), 90)


def long():
    """Hours are for a phone. This finds what breaks within minutes: a microphone that falls silent, memory that grows."""
    minutes = int(os.environ.get("MINUTES", "10"))
    sh("input keyevent 3; input keyevent 223")
    size = lambda: int(re.search(r"TOTAL PSS:\s+(\d+)", sh(f"dumpsys meminfo {APP}"))[1]) // 1024  # noqa: E731
    first, heard, tries, claims = size(), 0, 0, 0
    end = time.time() + minutes * 60
    while time.time() < end:
        claims += "Listening for" in notice() and not recording()
        tries += 1
        say("hey_task")
        heard += bool(until(lambda: "Listening for" not in notice(), 8))
        until(lambda: "Listening for" in notice(), 90)
        time.sleep(20)
    last = size()
    sh("input keyevent 224; wm dismiss-keyguard")
    check(f"{minutes} minutes with the screen off: the phrase is heard", heard >= tries * 0.9, f"{heard} of {tries}")
    check("it never claimed to listen without a microphone", claims == 0, str(claims))
    check("memory does not grow", last < first + 60, f"{first} to {last} MB")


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
    """Without listening in the background: the microphone is open only for the app in front, or for the panel."""
    prepare(model=False)
    sh(f"cmd role add-role-holder android.app.role.ASSISTANT {APP}")
    check("Android accepts ORIVYN as the assistant", APP in sh("cmd role get-role-holders android.app.role.ASSISTANT"))
    turn_on()
    sh("input keyevent 3")
    check("leaving ORIVYN while it waits closes the microphone", until(lambda: not recording(), 3))
    launch_keep()
    hear("hey_task")
    time.sleep(2)
    sh("input keyevent 3")
    time.sleep(1.5)
    check("leaving it in the middle of a request does too", not any(recording() or time.sleep(1) for _ in range(12)))
    sh("input keyevent 219")
    check("the assistant button opens its panel over the home screen, and it listens", until(recording, 5))
    said = ""
    for _ in range(4):  # the emulator swallows seconds of what is said to a microphone that has only just opened, so any part of the request will do
        time.sleep(1.5)
        hear("say_task")
        shot("orivy-assistant")
        if said := until(lambda: (n := see("#orivy_say")) and n.text, 12):
            break
        sh("input keyevent 4")
        time.sleep(1)
        sh("input keyevent 219")
        until(recording, 5)
    check("the panel hears a request and answers", bool(said), said or "")
    sh("input keyevent 4")
    check("closing the panel closes the microphone", until(lambda: not recording(), 5))
    launch_keep()
    until(recording, 10)
    sh("input keyevent 219")
    time.sleep(3)
    check("the panel listens over ORIVYN itself, too", recording() and see("#orivy_state") is not None)
    sh("input keyevent 4; input keyevent 3")
    check("and leaving both closes the microphone", until(lambda: not recording(), 5))
    sh(f"cmd role remove-role-holder android.app.role.ASSISTANT {APP}")


def panel():
    """The panel over other apps: "Which one?" offers the names and no Yes, and deleting says what the button does. Taps, so that a misheard answer decides nothing."""
    prepare()
    tab("Tasks")
    for t in ("Call the bank", "Visit the bank"):
        type_text(t, "#quick-task")
        tap("Add task")
        wait(t)
    turn_on()  # Android asks for the microphone here
    tap("~^Answer to “Hey Orivy”")  # from here on only the assistant button opens it
    sh(f"cmd role add-role-holder android.app.role.ASSISTANT {APP}")

    def texts(ns):
        return [n.text for n in ns if n.text]

    def ask():
        """The panel as it stands with its question. It waits nine seconds for an answer and one look takes two, so everything is read off one look."""
        for _ in range(6):
            sh("input keyevent 3; input keyevent 219")
            time.sleep(4)
            hear("say_del")
            if ns := until(lambda: (ns := nodes()) and see("~^1\\. ", ns) and ns, 25):
                return ns
            print(f"note  asked again, the screen said {texts(nodes())[:6]}", flush=True)
            sh("input keyevent 4")
            time.sleep(1)
        raise AssertionError("the panel never asked which one")

    def left():
        time.sleep(3)
        sh("input keyevent 4")
        launch_keep()
        tab("Tasks")
        time.sleep(2)
        ns = nodes()
        return [t for t in both if see(t, ns)]

    def bank():
        tap(see("~^[12]\\. Call the bank", ask()))
        return until(lambda: (ns := nodes()) and see("#orivy_yes", ns) and ns, 15) or []

    both = ["Call the bank", "Visit the bank"]
    ns = ask()
    tap(see("None of them", ns))
    check("“delete the bank task” with two of them asks which one, over the home screen", any("Which one" in t for t in texts(ns)), str(texts(ns)))
    check("it offers both names and “None of them”, but no Yes and no Delete", all(see(f"~^[12]\\. {t}", ns) for t in both) and see("#orivy_yes", ns) is None)
    check("“None of them” deletes nothing", left() == both)
    ns = bank()
    shot("orivy-panel-delete")
    if n := see("No", ns):
        tap(n)
    check("choosing a name does not delete, it asks", any("Delete" in t and "Call the bank" in t for t in texts(ns)), str(texts(ns)))
    check("one button says Delete, the other No", bool(ns) and see("#orivy_yes", ns).text == "Delete" and n is not None and see("~^1\\. ", ns) is None)
    check("No keeps the task", left() == both)
    ns = bank()
    tap(see("#orivy_yes", ns))
    check("Delete deletes the chosen one, and only that", left() == ["Visit the bank"])
    sh(f"cmd role remove-role-holder android.app.role.ASSISTANT {APP}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    import journeys
    steps = {f.__name__: f for f in (broken, prepare, app, change, question, document, background, traffic, cost, sleep, silent, call, saver, doze, interrupt, killed, long, assistant, panel, restart)}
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
