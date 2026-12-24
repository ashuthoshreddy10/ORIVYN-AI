"""Decides what an upload really is from its bytes. The client's claimed type is never trusted."""
import io
import zipfile

MAX_UNZIPPED = 400 * 1024 * 1024
OFFICE = {
    "word/document.xml": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"),
    "ppt/presentation.xml": ("application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx"),
    "xl/workbook.xml": ("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"),
}


class Unsupported(ValueError):
    pass


def sniff(data: bytes, name: str = "") -> tuple[str, str]:
    """Returns (mime, kind) or raises Unsupported with a message fit for the user."""
    h = data[:32]
    if not data:
        raise Unsupported("The file is empty.")
    if b"%PDF-" in data[:1024]:
        return "application/pdf", "pdf"
    if h.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", "image"
    if h.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", "image"
    if h[:4] == b"RIFF" and h[8:12] == b"WEBP":
        return "image/webp", "image"
    if h[:4] in (b"II*\0", b"MM\0*"):
        return "image/tiff", "image"
    if h[:4] == b"RIFF" and h[8:12] == b"WAVE":
        return "audio/wav", "audio"
    if h[4:8] == b"ftyp":
        if h[8:12] in (b"heic", b"heix", b"mif1", b"avif"):
            raise Unsupported("HEIC and AVIF photos are not supported yet. Save it as JPEG or PNG.")
        return "audio/mp4", "audio"
    if h.startswith((b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2")):
        return "audio/mpeg", "audio"
    if h.startswith(b"OggS"):
        return "audio/ogg", "audio"
    if h.startswith(b"fLaC"):
        return "audio/flac", "audio"
    if h.startswith((b"\x1aE\xdf\xa3",)):
        return "audio/webm", "audio"
    if h.startswith((b"\xff\xf1", b"\xff\xf9")):
        return "audio/aac", "audio"
    if h.startswith(b"PK\x03\x04"):
        return _office(data)
    if b"\0" in data[:4096]:
        raise Unsupported("This file type is not supported.")
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        try:
            data.decode("cp1252")
        except UnicodeDecodeError:
            raise Unsupported("This file is not readable text.") from None
    ext = name.rsplit(".", 1)[-1].lower()
    if ext in ("html", "htm") or data[:512].lstrip().lower().startswith((b"<!doctype html", b"<html")):
        return "text/html", "html"
    return ("text/markdown", "text") if ext in ("md", "markdown") else ("text/plain", "text")


def _office(data: bytes) -> tuple[str, str]:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            infos = z.infolist()
            if len(infos) > 10_000 or sum(i.file_size for i in infos) > MAX_UNZIPPED:
                raise Unsupported("This file expands to an unsafe size.")
            names = {i.filename for i in infos}
    except zipfile.BadZipFile:
        raise Unsupported("This file is damaged.") from None
    if any(n.endswith("vbaProject.bin") for n in names):
        raise Unsupported("Files with macros are not accepted.")
    for marker, result in OFFICE.items():
        if marker in names:
            return result
    raise Unsupported("Zip archives are not supported. Add the files one at a time.")
