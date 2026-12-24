"""Turns one file into text segments. Runs as its own short-lived process:

    python -m orivyn.parse <kind> <input> <output.json>

A separate process gives a hard timeout, returns all model memory to the system
afterwards, and keeps a crash on a hostile file away from the worker.

Routing: digital PDF pages go through Docling's native pipeline (exact text, no
models); only pages without a usable text layer are rendered and read by the
PP-OCR models. Office files and HTML go through Docling. No page is read twice.
"""
import json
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


_ocr = None


def ocr(image) -> list[dict]:
    global _ocr
    import numpy as np
    from PIL import ImageOps
    if _ocr is None:
        from rapidocr import RapidOCR
        _ocr = RapidOCR(params={"Global.log_level": "critical"})
    image = ImageOps.exif_transpose(image).convert("RGB")
    if max(image.size) > 3000:
        image.thumbnail((3000, 3000))
    out = _ocr(np.asarray(image)[:, :, ::-1])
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
    from pywhispercpp.model import Model
    m = Model(model_path, n_threads=max(2, min(8, (os.cpu_count() or 4) - 2)), redirect_whispercpp_logs_to=None)
    (lang, _), _ = m.auto_detect_language(audio)
    out = []
    for s in m.transcribe(audio, language=lang, extract_probability=True, no_context=True, suppress_nst=True):
        t = s.text.strip()
        if not t or (t[0] in "[(" and t[-1] in "])"):  # "[BLANK_AUDIO]", "(music)"
            continue
        p = float(s.probability)
        out.append(seg(t, None, None, "transcript", None if p != p else round(p, 3), s.t0 * 10, s.t1 * 10))
    return out, {"seconds": round(seconds, 1), "lang": lang}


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
