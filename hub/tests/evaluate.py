"""Measures text recognition and transcription. Usage: python tests/evaluate.py ocr|speech  (from hub/)

Everything is generated or in the public domain, so the reference text is exact. Synthetic pages and computer voices are
easier than real life; the numbers are an upper bound for comparable material, not a promise.
"""
import json
import random
import re
import subprocess
import sys
import tempfile
import time
import wave
from datetime import date
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).parents[1]))
HERE, OUT = Path(__file__).parent, Path(__file__).parents[2] / "docs" / "eval"

PAGES = [
    "KESTREL PLUMBING\nInvoice 7731\nBathroom tap replacement  180.00 EUR\nCall-out fee  45.00 EUR\nTotal due: 225.00 EUR\nPlease pay by 18 December 2026",
    "Notice of appointment\nDear Ms. Park,\nyour appointment is on 14 January 2027 at 10:45.\nPlease bring your insurance card\nand arrive ten minutes early.\nReference: QX-40718",
    "GREEN GROCER\n5 Dec 2026  17:42\nApples 1.2 kg  3.20\nMountain cheese  6.80\nRye bread  2.90\nTOTAL EUR 12.90\nCard ending 6411",
    "Library reminder\nThe following items are due on 9 February 2027:\nThe Silent Harbour, A. Moreau\nField Guide to Lichens\nFines are 0.50 EUR per day and item.",
]
SPOKEN = [
    "Remind me to send the signed contract to Elena before Friday.",
    "The meeting moved from ten thirty to a quarter past eleven on Thursday.",
    "We need twelve bags of cement, four boards of oak, and a new drill bit.",
    "My sister's flight lands at eight in the evening and she needs a lift from the airport.",
    "The doctor said to take one tablet every morning for six weeks and then repeat the test.",
    "Please check whether the insurance covers water damage in the basement.",
]


def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


def flat(t):
    return re.sub(r"\s+", " ", t).strip()


def ocr():
    from orivyn.parse import parse_image
    font = next(f for f in ("C:/Windows/Fonts/arial.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf") if Path(f).exists())
    rng, res = random.Random(7), {}

    def page(text):
        lines = text.split("\n")
        im = Image.new("RGB", (1240, 130 + 74 * len(lines)), "white")
        for i, line in enumerate(lines):
            ImageDraw.Draw(im).text((80, 60 + 74 * i), line, fill=(20, 20, 20), font=ImageFont.truetype(font, 42))
        return im

    def noisy(im):
        a = np.asarray(im).astype(np.float32)
        return Image.fromarray(np.clip(a + np.random.default_rng(7).normal(0, 22, a.shape), 0, 255).astype(np.uint8))

    def shaded(im):
        a = np.asarray(im).astype(np.float32)
        return Image.fromarray((a * np.linspace(0.42, 1, a.shape[1])[None, :, None]).astype(np.uint8))
    looks = {"clean": lambda i: i, "tilted 4 degrees": lambda i: i.rotate(rng.choice([-4, 4]), expand=True, fillcolor="white"), "noisy": noisy, "uneven light": shaded,
             "blurred": lambda i: i.filter(ImageFilter.GaussianBlur(2.2)), "small, 35 percent": lambda i: i.resize((int(i.width * 0.35), int(i.height * 0.35)))}
    with tempfile.TemporaryDirectory() as d:
        parse_image_warm = Path(d) / "warm.png"
        page("warm up").save(parse_image_warm)
        parse_image(str(parse_image_warm))
        for name, f in looks.items():
            wrong = total = 0
            t0, worst = time.perf_counter(), ""
            for n, text in enumerate(PAGES):
                p = Path(d) / f"{n}.png"
                f(page(text)).save(p)
                got, want = flat(" ".join(s["text"] for s in parse_image(str(p))[0])), flat(text)
                e = distance(re.sub(r"\s", "", got), re.sub(r"\s", "", want))
                wrong, total = wrong + e, total + len(re.sub(r"\s", "", want))
                if e and not worst:
                    worst = got[:160]
            res[name] = {"character error rate": round(wrong / total, 4), "characters": total, "seconds per page": round((time.perf_counter() - t0) / len(PAGES), 2), **({"first page with errors": worst} if worst else {})}
    return {"pages": len(PAGES), "note": "spaces are ignored", **res}


def speech():
    from orivyn.parse import parse_audio
    words = lambda t: re.sub(r"[^a-z0-9' ]", " ", t.lower().replace("-", " ")).split()  # noqa: E731
    clips = [("public-domain speech", HERE / "fixtures" / "jfk.wav", "And so my fellow Americans ask not what your country can do for you ask what you can do for your country")]
    with tempfile.TemporaryDirectory() as d:
        if sys.platform == "win32":
            for i, text in enumerate(SPOKEN):
                p = Path(d) / f"{i}.wav"
                ps = f"Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $v=$s.GetInstalledVoices(); $s.SelectVoice($v[{i} % $v.Count].VoiceInfo.Name); $s.SetOutputToWaveFile('{p}'); $s.Speak('{text.replace(chr(39), chr(39) * 2)}'); $s.Dispose()"
                subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
                clips.append(("computer voice", p, text))
        import av
        rows = []
        for kind, path, text in clips:
            with av.open(str(path)) as c:
                rs = av.AudioResampler(format="s16", layout="mono", rate=16000)
                pcm = np.concatenate([f.to_ndarray().reshape(-1) for fr in c.decode(audio=0) for f in rs.resample(fr)]).astype(np.float32)
            for noise in (None, 10):
                q = pcm if noise is None else pcm + np.random.default_rng(3).normal(0, np.sqrt(np.mean(pcm**2)) / 10 ** (noise / 20), pcm.shape)
                p = Path(d) / "x.wav"
                with wave.open(str(p), "wb") as w:
                    w.setparams((1, 2, 16000, 0, "NONE", ""))
                    w.writeframes(np.clip(q, -32768, 32767).astype(np.int16).tobytes())
                t0 = time.perf_counter()
                got = " ".join(s["text"] for s in parse_audio(str(p))[0])
                rows.append((kind, "10 dB noise" if noise else "clean", distance(words(got), words(text)), len(words(text)), len(pcm) / 16000, time.perf_counter() - t0, got, text))
    res = {}
    for kind in dict.fromkeys(r[0] for r in rows):
        for look in ("clean", "10 dB noise"):
            g = [r for r in rows if r[0] == kind and r[1] == look]
            res[f"{kind}, {look}"] = {"word error rate": round(sum(r[2] for r in g) / sum(r[3] for r in g), 4), "words": sum(r[3] for r in g), "audio seconds": round(sum(r[4] for r in g), 1), "processing seconds": round(sum(r[5] for r in g), 1), "errors": [{"heard": r[6], "said": r[7]} for r in g if r[2]]}
    return res


if __name__ == "__main__":
    part = sys.argv[1]
    result = {"part": part, "date": date.today().isoformat(), "result": {"ocr": ocr, "speech": speech}[part]()}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{part}.json").write_text(json.dumps(result, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(result, indent=1, ensure_ascii=True))
