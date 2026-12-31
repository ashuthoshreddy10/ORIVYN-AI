"""Drives the installed app on an emulator through adb, the way a person would: find by label, tap, type, look."""
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

SDK = Path(os.environ.get("ANDROID_HOME", Path.home() / "AppData/Local/Android/Sdk"))
ADB = str(SDK / "platform-tools" / ("adb.exe" if os.name == "nt" else "adb"))
SERIAL = os.environ.get("ANDROID_SERIAL", "emulator-5580")
APP = os.environ.get("APP", "app.orivyn")  # app.orivyn.test is the test app of scripts/device/keyed_ids.py
SHOTS = Path(os.environ.get("SHOTS", "shots"))


def adb(*args, timeout=60, binary=False):
    r = subprocess.run([ADB, "-s", SERIAL, *args], capture_output=True, timeout=timeout)
    return r.stdout if binary else r.stdout.decode("utf-8", "replace")


def sh(cmd, timeout=60):
    return adb("shell", cmd, timeout=timeout)


class Node:
    def __init__(self, e):
        a = e.attrib
        self.text, self.desc, self.id = a.get("text", ""), a.get("content-desc", ""), a.get("resource-id", "").split("/")[-1]
        self.cls, self.on, self.checked = a.get("class", "").split(".")[-1], a.get("enabled") == "true", a.get("checked") == "true"
        self.box = [int(x) for x in re.findall(r"-?\d+", a.get("bounds", "[0,0][0,0]"))]

    @property
    def mid(self):
        x0, y0, x1, y1 = self.box
        return (x0 + x1) // 2, (y0 + y1) // 2

    def __repr__(self):
        return f"{self.cls} #{self.id} {self.text[:160]!r} {self.desc[:160]!r} {self.box}"


def nodes():
    for _ in range(4):
        out = adb("exec-out", "uiautomator dump /dev/tty", timeout=30)
        m = re.search(r"<\?xml.*</hierarchy>", out, re.S)
        if m:
            return [n for n in map(Node, ET.fromstring(m[0]).iter("node")) if n.box[2] > n.box[0] and n.box[3] > n.box[1]]
        time.sleep(0.5)
    return []


def pressable():
    """Each clickable or focusable control of the app, with the name a screen reader would say. `whole`: not cut off by an edge or a list."""
    m = re.search(r"<\?xml.*</hierarchy>", adb("exec-out", "uiautomator dump /dev/tty", timeout=30), re.S)
    out = []

    def said(e):
        a = e.attrib
        return " ".join(filter(None, [a.get("content-desc") or a.get("text") or a.get("hint", ""), *map(said, e)])) if not a.get("content-desc") else a["content-desc"]

    def visit(e, scroll):
        a, box = e.attrib, [int(x) for x in re.findall(r"-?\d+", e.attrib.get("bounds", "[0,0][0,0]"))]
        if a.get("scrollable") == "true":
            scroll = box
        if a.get("package") == APP and (a.get("clickable") == "true" or a.get("checkable") == "true") and box[2] > box[0] and box[3] > box[1]:
            whole = not scroll or (box[1] > scroll[1] and box[3] < scroll[3] and box[0] > scroll[0] and box[2] < scroll[2])
            out.append({"name": said(e).strip(), "box": box, "whole": whole})
        for c in e:
            visit(c, scroll)

    if m:
        visit(ET.fromstring(m[0]), None)
    return out


def match(n, want):
    if want.startswith("#"):
        return n.id == want[1:]
    if want.startswith("~"):
        return re.search(want[1:], n.text, re.I | re.S) or re.search(want[1:], n.desc, re.I | re.S)
    return n.text == want or n.desc == want


def see(want, ns=None):
    return next((n for n in (ns if ns is not None else nodes()) if match(n, want)), None)


def wait(want, seconds=20):
    """`want` may be a list; returns the first that appears."""
    wants, end = [want] if isinstance(want, str) else want, time.time() + seconds
    while True:
        ns = nodes()
        for w in wants:
            if n := see(w, ns):
                return n
        if time.time() > end:
            shot("failed")
            raise AssertionError(f"not on screen: {want}\n" + "\n".join(repr(n) for n in ns if n.text or n.desc or n.id)[:3000])


def tap(want, seconds=20):
    n = want if isinstance(want, Node) else wait(want, seconds)
    sh("input tap {} {}".format(*n.mid))
    time.sleep(0.45)
    return n


def scroll_to(want, tries=8, down=True):
    for _ in range(tries):
        n = see(want)
        if n and 260 < n.mid[1] < 2150:
            return n
        a, b = (1500, 700) if down else (700, 1500)
        sh(f"input swipe 540 {a} 540 {b} 250")
        time.sleep(0.4)
    return wait(want, 1)


def type_text(s, into=None):
    if into:
        hide_keyboard()
        wait(into)
        # The label above a field has the same text as the field, and keys typed into nothing trigger React Native's reload.
        tap(next(n for n in nodes() if n.cls == "EditText" and match(n, into)))
    sh("input text '" + s.replace("'", "'\\''").replace(" ", "%s") + "'")
    time.sleep(0.3)


def inside(cmd, binary=False):
    """Run a command in the app's private folder. A debug build allows it; a release build needs an emulator image with root."""
    if "not debuggable" in sh(f"run-as {APP} true 2>&1"):
        if sh("id -u").strip() != "0":
            adb("root")
            adb("wait-for-device")
            time.sleep(2)
        if sh("id -u").strip() != "0":
            raise RuntimeError("Cannot look inside a release build here: use an emulator image without Google Play.")
        full = f"cd /data/data/{APP} && {cmd}"
    else:
        full = f"run-as {APP} sh -c '{cmd}'"
    return adb("exec-out", full, binary=binary)


def launch(clear=False):
    sh(f"am force-stop {APP}")
    if clear:
        sh(f"pm clear {APP}")
    adb("logcat", "-c")
    sh(f"am start -n {APP}/app.orivyn.MainActivity")


def errors():
    """Script errors, and native crashes of the app itself (uiautomator logs its own under the same tag)."""
    lines = adb("logcat", "-d", "-s", "ReactNativeJS:E", "AndroidRuntime:E").splitlines()
    return [x[-300:] for x in lines if " E ReactNativeJS" in x or f"Process: {APP}" in x]


def back():
    sh("input keyevent 4")
    time.sleep(0.5)


def hide_keyboard():
    if "mInputShown=true" in sh("dumpsys input_method | grep mInputShown"):
        back()


def shot(name):
    SHOTS.mkdir(parents=True, exist_ok=True)
    p = SHOTS / f"{name}.png"
    p.write_bytes(adb("exec-out", "screencap", "-p", binary=True))
    return p


def show():
    for n in nodes():
        if n.text or n.desc or n.id:
            print(n)


def sheet(name, *shots):
    """Puts screenshots side by side."""
    from PIL import Image
    ims = [Image.open(SHOTS / f"{s}.png").convert("RGB").resize((432, 960)) for s in shots]
    out = Image.new("RGB", (442 * len(ims) - 10, 960), "#777")
    for i, im in enumerate(ims):
        out.paste(im, (442 * i, 0))
    out.save(SHOTS / f"{name}.png")
