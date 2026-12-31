"""Which model writes down spoken requests, and the way back from it. Standard library only, so that it also runs outside the container:

    python hub/orivyn/speech_model.py show     <models folder>
    python hub/orivyn/speech_model.py check    <models folder> <card.json>
    python hub/orivyn/speech_model.py use      <models folder> <card.json>
    python hub/orivyn/speech_model.py rollback <models folder> <language>

The choice stands in speech-models.json beside the models. Without that file, or when anything in it does not hold, the hub works as it does
without it: with the model of ORIVYN_WHISPER_MODEL. Recordings and finding out the language always stay with that one.
A card says what a model is and where it came from (docs/ORIVY_MODEL_DEPLOYMENT.md)."""
import hashlib
import json
import logging
import os
import re
import struct
import sys
from pathlib import Path

LIST = "speech-models.json"
MAGIC = 0x67676D6C
ENGLISH_ONLY = 51864  # one word fewer than a model for many languages
SHAPES = {(384, 6, 4), (512, 8, 6), (768, 12, 12), (1024, 16, 24)}  # tiny, base, small, medium
WEIGHTS = {0, 1, 2, 3, 7, 8, 9}  # the ways to store weights that whisper.cpp reads
LANGUAGES = {"en", "hi", "te"}
CARD = {"id": str, "version": str, "file": str, "sha256": str, "bytes": int, "languages": list, "base": str, "trained_on": list, "licence": str, "evaluated": dict, "approved": str}
log = logging.getLogger("orivyn")


def header(path):
    with open(path, "rb") as f:
        raw = f.read(48)
    if len(raw) < 48 or struct.unpack_from("<I", raw)[0] != MAGIC:
        return None
    return dict(zip(("vocab", "audio_ctx", "state", "head", "layer", "text_ctx", "text_state", "text_head", "text_layer", "mels", "kind"), struct.unpack_from("<11i", raw, 4)))


def check(folder, card, quick=False) -> list[str]:
    """What speaks against this model. Empty: nothing. `quick` leaves out the checksum, which takes seconds."""
    if not isinstance(card, dict):
        return ["the card is not a JSON object"]
    bad = [f"{k} is missing or not a {t.__name__}" for k, t in CARD.items() if not isinstance(card.get(k), t)]
    if unknown := set(card) - set(CARD) - {"plain"}:
        bad.append(f"unknown: {', '.join(sorted(unknown))}")
    if bad:
        return bad
    if not re.fullmatch(r"[\w.-]+\.bin", card["file"]):
        return ["file has to be a plain name ending in .bin, in the models folder"]
    if not re.fullmatch(r"\d+\.\d+\.\d+", card["version"]):
        bad.append("version has to look like 1.0.0")
    if not card["languages"] or not set(card["languages"]) <= LANGUAGES:
        bad.append("languages has to name some of en, hi, te")
    if card["evaluated"].get("verdict") != "keep" or not card["evaluated"].get("report"):
        bad.append("not evaluated, or the evaluation did not say keep")
    if not re.fullmatch(r"\d{4}-\d\d-\d\d", card["approved"]):
        bad.append("approved has to be the day on which the owner of the hub agreed")
    path = Path(folder) / card["file"]
    if not path.is_file():
        return [*bad, f"{card['file']} is not in the models folder"]
    if path.stat().st_size != card["bytes"]:
        return [*bad, f"{card['file']} has {path.stat().st_size} bytes and not {card['bytes']}"]
    h = header(path)
    if not h:
        return [*bad, "not a whisper.cpp model"]
    if (h["state"], h["head"], h["layer"]) not in SHAPES or h["mels"] != 80 or h["audio_ctx"] != 1500 or h["text_ctx"] != 448 or h["kind"] % 1000 not in WEIGHTS:
        bad.append(f"a shape this hub does not know: {h}")
    if h["vocab"] == ENGLISH_ONLY and card["languages"] != ["en"]:
        bad.append("this model knows only English")
    if h["vocab"] not in (ENGLISH_ONLY, ENGLISH_ONLY + 1):
        bad.append(f"{h['vocab']} words instead of {ENGLISH_ONLY} or {ENGLISH_ONLY + 1}")
    if not quick and not bad:
        with open(path, "rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != card["sha256"].lower():
                bad.append("the checksum is another one")
    return bad


def read(folder) -> dict:
    p = Path(folder) / LIST
    if not p.is_file():
        return {}
    x = json.loads(p.read_text(encoding="utf8"))
    if not isinstance(x, dict) or x.get("format") != 1 or not isinstance(x.get("requests"), dict):
        raise ValueError(f"{LIST} is damaged or from a newer version")
    return x["requests"]


def write(folder, requests):
    """In one step, so that the running hub never reads half of it."""
    p = Path(folder) / LIST
    part = p.with_suffix(".part")
    part.write_text(json.dumps({"format": 1, "requests": requests}, indent=1, ensure_ascii=False) + "\n", encoding="utf8")
    os.replace(part, p)


def use(folder, card):
    if bad := check(folder, card):
        raise ValueError("; ".join(bad))
    now = read(folder)
    for lang in card["languages"]:
        before = (now.get(lang) or {}).get("active")
        # The same card again must not push out what it replaced.
        now[lang] = {"active": card, "previous": (now.get(lang) or {}).get("previous") if before == card else before}
    write(folder, now)


def rollback(folder, lang) -> str:
    """The model before, or none, which is the usual one. Rolling back twice brings back what was there."""
    now = read(folder)
    if lang not in now:
        raise ValueError(f"no model was chosen for {lang}")
    was = now[lang]
    if was["previous"] and (bad := check(folder, was["previous"])):
        raise ValueError(f"the model before cannot be used: {'; '.join(bad)}. Delete {LIST} to go back to the usual one")
    now[lang] = {"active": was["previous"], "previous": was["active"]}
    write(folder, now)
    return was["previous"]["id"] if was["previous"] else "the usual model"


def for_request(base, lang):
    """(file, trained without time marks) for a spoken request, or None for the usual way. Never raises: a request must not fail because of this."""
    folder = Path(base).parent
    try:
        card = (read(folder).get(lang) or {}).get("active")
        if not card:
            return None
        if bad := check(folder, card, quick=True):
            log.warning("speech model for %s not used: %s", lang, "; ".join(bad))
            return None
        return folder / card["file"], bool(card.get("plain"))
    except Exception as e:  # noqa: BLE001 - see above
        log.warning("speech model for %s not used: %s", lang, type(e).__name__)
        return None


def main(what, folder, x=None):
    if what == "show":
        for lang, c in read(folder).items():
            print(lang, *(f"{k}: {c[k]['id']} {c[k]['version']}" if c[k] else f"{k}: the usual model" for k in ("active", "previous")), sep="  ")
        return 0
    if what == "rollback":
        print(f"{x}: {rollback(folder, x)}")
        return 0
    card = json.loads(Path(x).read_text(encoding="utf8"))
    if what == "use":
        use(folder, card)
        print(f"{card['id']} {card['version']} writes down spoken requests now. Back: rollback {folder} {card['languages'][0]}")
        return 0
    bad = check(folder, card)
    print("\n".join(bad) or "nothing speaks against it")
    return 1 if bad else 0


if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("show", "check", "use", "rollback") or (sys.argv[1] != "show" and len(sys.argv) != 4):
        sys.exit(__doc__)
    try:
        sys.exit(main(*sys.argv[1:]))
    except (ValueError, OSError) as e:
        sys.exit(f"Nothing was changed: {e}")
