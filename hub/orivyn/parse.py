"""Turns one file into text segments. Runs as its own short-lived process:

    python -m orivyn.parse <kind> <input> <output.json>

A separate process gives a hard timeout, returns all model memory to the system
afterwards, and keeps a crash on a hostile file away from the worker.

Routing: digital PDF pages go through Docling's native pipeline (exact text, no
models); only pages without a usable text layer are rendered and read by the
PP-OCR models. Office files and HTML go through Docling. No page is read twice.
"""
import json
import logging
import os
import sys
from pathlib import Path

MIN_PAGE_CHARS = 24
MAX_PIXELS = 40_000_000


def seg(text, page=None, section=None, source="text", confidence=None, t0=None, t1=None):
    return {"text": text.strip(), "page": page, "section": section, "source": source,
            "confidence": confidence, "t0": t0, "t1": t1}


def join_rows(cells):
    """Group (top, bottom, left, text, score) boxes into reading-order lines; table cells become 'a | b'."""
    rows: list[list] = []
    for c in sorted(cells, key=lambda c: (c[0] + c[1]) / 2):
        mid = (c[0] + c[1]) / 2
        if rows and mid <= max(x[1] for x in rows[-1]) - 0.2 * (c[1] - c[0]) and mid >= min(x[0] for x in rows[-1]):
            rows[-1].append(c)
        else:
            rows.append([c])
    return [(" | ".join(c[3] for c in sorted(r, key=lambda c: c[2])), [c[4] for c in r]) for r in rows]


_ocr = {}
SCRIPTS = {"te": "\u0c00-\u0c7f", "devanagari": "\u0900-\u097f"}


def reader(script=None):
    """The text reader. The usual one knows Latin and Chinese letters; Telugu and Devanagari have their own, if the hub has their files."""
    if script not in _ocr:
        from rapidocr import LangRec, OCRVersion, RapidOCR
        params = {"Global.log_level": "critical"}
        if script:
            path = Path(os.environ.get("ORIVYN_MODELS_DIR", "")) / f"ocr-{script}.onnx"
            if not path.is_file():
                return None
            params |= {"Rec.lang_type": LangRec(script), "Rec.ocr_version": OCRVersion.PPOCRV5, "Rec.model_path": str(path)}
        _ocr[script] = RapidOCR(params=params)
    return _ocr[script]


def ocr(image) -> list[dict]:
    import re

    import numpy as np
    from PIL import ImageOps
    image = ImageOps.exif_transpose(image).convert("RGB")
    if max(image.size) > 3000:
        image.thumbnail((3000, 3000))
    pixels = np.asarray(image)[:, :, ::-1]
    out = reader()(pixels)
    # Letters it does not know come out as nonsense with a low score. Then the others have a try, and win only with letters of their own script.
    if out.boxes is not None and min(out.scores) < 0.9:
        for script, letters in SCRIPTS.items():
            other = reader(script)
            found = other(pixels) if other else None
            if found and found.boxes is not None and len(re.findall(f"[{letters}]", " ".join(found.txts))) >= 3 and np.mean(found.scores) > np.mean(out.scores):
                out = found
    if out.boxes is None:
        return []
    cells = [(float(min(p[1] for p in b)), float(max(p[1] for p in b)), float(min(p[0] for p in b)), t, float(s))
             for b, t, s in zip(out.boxes, out.txts, out.scores) if t.strip()]
    return [{"text": t, "confidence": round(sum(s) / len(s), 3)} for t, s in join_rows(cells)]


def parse_image(path):
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    with Image.open(path) as im:
        lines = ocr(im)
    return [seg(x["text"], 1, None, "ocr", x["confidence"]) for x in lines], {"pages": 1, "ocr_pages": 1}


def parse_pdf(path):
    import pypdfium2 as pdfium
    try:
        pdf = pdfium.PdfDocument(path)
    except pdfium.PdfiumError as e:
        if "password" in str(e).lower():
            raise UserError("This PDF is password protected.") from None
        raise UserError("This PDF is damaged and could not be read.") from None
    limit = int(os.environ.get("ORIVYN_MAX_PAGES", "300"))
    if len(pdf) > limit:
        raise UserError(f"This PDF has {len(pdf)} pages. The limit is {limit}.")
    texts = [p.get_textpage().get_text_range() for p in pdf]
    scanned = {i + 1 for i, t in enumerate(texts) if sum(ch.isalnum() for ch in t) < MIN_PAGE_CHARS}
    pages: dict[int, list] = {}
    if len(scanned) < len(pdf):
        for s in docling_segments(path, native_pdf=True):
            if s["page"] not in scanned:
                pages.setdefault(s["page"], []).append(s)
        for i, t in enumerate(texts, 1):  # never lose a page the layout step came back empty for
            if i not in scanned and not pages.get(i):
                pages[i] = [seg(line, i) for line in t.splitlines() if line.strip()]
    for n in sorted(scanned):
        image = pdf[n - 1].render(scale=200 / 72).to_pil()
        pages[n] = [seg(x["text"], n, None, "ocr", x["confidence"]) for x in ocr(image)]
    return [s for n in sorted(pages) for s in pages[n]], {"pages": len(pdf), "ocr_pages": len(scanned)}


def docling_segments(path, native_pdf=False):
    from docling.datamodel.base_models import InputFormat
    from docling.document_converter import DocumentConverter, PdfFormatOption
    from docling_core.types.doc import DocItemLabel, TableItem
    options = {}
    if native_pdf:
        from docling.datamodel.pipeline_options import NativePdfPipelineOptions
        from docling.pipeline.native_pdf_pipeline import NativePdfPipeline
        options[InputFormat.PDF] = PdfFormatOption(pipeline_cls=NativePdfPipeline, pipeline_options=NativePdfPipelineOptions())
    doc = DocumentConverter(format_options=options).convert(path).document
    out, section, boxes = [], None, {}
    for item, _ in doc.iterate_items():
        page = item.prov[0].page_no if getattr(item, "prov", None) else None
        if isinstance(item, TableItem):
            for row in item.data.grid:
                cells = []
                for c in row:
                    if c.text.strip() and (not cells or cells[-1] != c.text.strip()):
                        cells.append(c.text.strip())
                if cells:
                    out.append(seg(" | ".join(cells), page, section, "table"))
            continue
        text = (getattr(item, "text", "") or "").strip()
        if not text:
            continue
        if native_pdf:
            b = item.prov[0].bbox
            boxes.setdefault(page, []).append((-max(b.t, b.b), -min(b.t, b.b), b.l, text, 1.0))
            continue
        if item.label in (DocItemLabel.SECTION_HEADER, DocItemLabel.TITLE):
            section = text[:300]
        out.append(seg(text, page, section))
    for page, cells in boxes.items():
        out += [seg(t, page) for t, _ in join_rows(cells)]
    return out


def parse_docling(path):
    segs = docling_segments(path)
    return segs, {"pages": max((s["page"] or 0 for s in segs), default=0) or None}


def parse_text(path):
    raw = Path(path).read_bytes()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252")
    out, section = [], None
    for para in text.replace("\r\n", "\n").split("\n\n"):
        if not para.strip():
            continue
        if para.lstrip().startswith("#"):
            section = para.strip().splitlines()[0].lstrip("# ").strip()[:300]
        out.append(seg(para, None, section))
    return out, {}


NEIGHBOURS = {"kn", "ta", "ml", "mr", "ne", "pa", "gu", "bn", "sa", "si", "sd", "as"}


def pieces(audio, longest=14 * 16000, shortest=6 * 16000):
    """Cuts speech where it is quietest, into pieces of at most 14 seconds. Whisper hears 30, but writes no
    more than about 220 tokens at once, and Telugu and Hindi need several for each letter: with 28 seconds, half of the Hindi words were lost."""
    import numpy as np
    start, out = 0, []
    while len(audio) - start > longest:
        part = audio[start + shortest:start + longest]
        frames = np.square(part[:len(part) // 1600 * 1600]).reshape(-1, 1600).mean(1)
        cut = start + shortest + int(frames.argmin()) * 1600 + 800
        out.append((start, cut))
        start = cut
    return [*out, (start, len(audio))]


# Words often said to the app in Hindi, so that the recogniser knows which of two words that sound alike is more likely. Only words: from whole
# sentences it made up requests that nobody had said. No word for deleting: with one, "don't delete the gym task" came out as "delete the
# gym task". English and Telugu gained nothing. The app has the same in core/voice/hint.ts.
HINT = {
    "hi": "याद दिलाना, रिमाइंडर, टास्क, नोट, टाइमर, मिनट, सुबह, शाम, रुपये, खर्च।",
}


def prompt(lang, hint):
    """Always given, also when it is empty: the library keeps what it was given for every later call of the same model."""
    return HINT.get(lang, "") if hint else ""


def transcribe_plain(audio, lang, m, hint=False):
    """For models trained without time marks. Asked for them, they get far more words wrong, so the times come from the pieces instead."""
    import re

    import numpy as np
    out = []
    for a, b in pieces(audio):
        part = audio[a:b]
        if float(np.sqrt(np.mean(part**2))) < 1e-3:
            continue
        if len(part) < 1.2 * 16000:
            part = np.pad(part, (0, int(1.2 * 16000) - len(part)))
        said = m.transcribe(part, language=lang, extract_probability=True, no_context=True, suppress_nst=True, no_timestamps=True, single_segment=True, temperature_inc=0.0,
                            initial_prompt=prompt(lang, hint))
        t = " ".join(s.text.strip() for s in said).replace("\ufffd", "").strip()
        t = re.sub(r"(.{1,40}?)\1{4,}", r"\1", t)  # a model that got stuck
        if not t or (t[0] in "[(" and t[-1] in "])"):
            continue
        p = float(np.mean([float(s.probability) for s in said]))
        out.append(seg(t, None, None, "transcript", None if p != p else round(p, 3), a // 16, b // 16))
    return out


def parse_audio(path):
    import av
    import numpy as np
    model_path = os.environ.get("ORIVYN_WHISPER_MODEL")
    if not model_path or not Path(model_path).exists():
        raise UserError("No speech model is installed on this hub.")
    try:
        with av.open(path) as c:
            if not c.streams.audio:
                raise UserError("This recording has no audio track.")
            rs = av.AudioResampler(format="flt", layout="mono", rate=16000)
            parts = [f.to_ndarray().reshape(-1) for frame in c.decode(audio=0) for f in rs.resample(frame)]
            parts += [f.to_ndarray().reshape(-1) for f in rs.resample(None)]
    except av.FFmpegError:
        raise UserError("This recording could not be decoded.") from None
    audio = np.concatenate(parts).astype(np.float32) if parts else np.zeros(0, np.float32)
    seconds = len(audio) / 16000
    # Whisper invents text on silence (upstream issue #1724): do not run it when there is no signal.
    if seconds < 0.3 or float(np.sqrt(np.mean(audio**2))) < 1e-3:
        return [], {"seconds": round(seconds, 1), "silent": True}
    if seconds < 1.2:
        audio = np.pad(audio, (0, int(1.2 * 16000) - len(audio)))
    out, lang = transcribe(audio, model_path)
    return out, {"seconds": round(seconds, 1), "lang": lang}


def load_whisper(path):
    from pywhispercpp.model import Model
    return Model(str(path), n_threads=max(2, min(8, (os.cpu_count() or 4) - 2)), redirect_whispercpp_logs_to=None)


def transcribe(audio, model_path, load=load_whisper, lang=None, hint=False):
    """Words of 16 kHz sound with the time marks, and the language. `load` gives the model for a file. `hint`: a short request to the app is expected."""
    if not lang:
        lang = detect_language(audio, load(model_path))
    from .speech_model import for_request
    m = None
    if hint and (chosen := for_request(model_path, lang)):
        try:
            m = load(chosen[0])
        except Exception:  # noqa: BLE001 - a model that cannot be opened must not cost anybody their request
            logging.getLogger("orivyn").exception("speech model %s could not be opened, the usual one is used", chosen[0].name)
        if m and chosen[1]:
            return transcribe_plain(audio, lang, m, hint), lang
    own = Path(model_path).with_name(f"whisper-small-{lang}-q8_0.bin")
    if not m and own.is_file():
        return transcribe_plain(audio, lang, load(own), hint), lang
    out = []
    for s in (m or load(model_path)).transcribe(audio, language=lang, extract_probability=True, no_context=True, suppress_nst=True,
                                          initial_prompt=prompt(lang, hint)):
        t = s.text.strip()
        if not t or (t[0] in "[(" and t[-1] in "])"):  # "[BLANK_AUDIO]", "(music)"
            continue
        p = float(s.probability)
        out.append(seg(t, None, None, "transcript", None if p != p else round(p, 3), s.t0 * 10, s.t1 * 10))
    return out, lang


def detect_language(audio, m):
    (lang, _), chances = m.auto_detect_language(audio)
    # Spoken Urdu and Hindi are one language to the ear. Neighbours of Telugu and Hindi are easily mixed up in a short note.
    if lang == "ur":
        lang = "hi"
    elif lang in NEIGHBOURS:
        lang = max((x for x in ("te", "hi") if chances.get(x, 0) >= 0.2), key=lambda x: chances[x], default=lang)
    return lang


class UserError(Exception):
    """Message is safe and useful to show to the user."""


PARSERS = {"pdf": parse_pdf, "image": parse_image, "audio": parse_audio, "text": parse_text,
           "docx": parse_docling, "pptx": parse_docling, "xlsx": parse_docling, "html": parse_docling}


def main():
    kind, src, dst = sys.argv[1:4]
    try:
        segments, meta = PARSERS[kind](src)
        result = {"segments": [s for s in segments if s["text"]], "meta": meta}
    except UserError as e:
        result = {"error": str(e)}
    except Exception as e:  # noqa: BLE001 - reported to the parent, which owns retry policy
        result = {"crash": f"{type(e).__name__}: {e}"[:300]}
    Path(dst).write_text(json.dumps(result), encoding="utf-8")


if __name__ == "__main__":
    main()
