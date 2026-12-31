"""Synthetic documents. Every name, number and address here is invented."""
import io
import wave

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table

S = getSampleStyleSheet()


def _save(fn) -> bytes:
    b = io.BytesIO()
    fn(b)
    return b.getvalue()


def pdf(paragraphs) -> bytes:
    return _save(lambda b: SimpleDocTemplate(b, pagesize=A4).build([Paragraph(p, S["BodyText"]) for p in paragraphs]))


def terms_pdf(fee: str) -> bytes:
    """The same agreement with one figure changed, to test that a newer copy is noticed."""
    return pdf(["Membership agreement of the Alder Street workshop.", f"The monthly fee is {fee} and covers the use of all hand tools.", "Members may bring one guest on weekday evenings.",
                "Machines may only be used after the safety introduction.", "Either side can end this agreement at the end of any month.", "Lost keys are replaced at the cost of the member."])


def invoice_pdf() -> bytes:
    return _save(lambda b: SimpleDocTemplate(b, pagesize=A4).build([
        Paragraph("Invoice INV-2041", S["Title"]), Paragraph("From: Brightwell Studio Ltd", S["BodyText"]),
        Paragraph("Please pay by 15 January 2027. Late payments incur a 2% monthly fee.", S["BodyText"]), Spacer(1, 10),
        Table([["Item", "Qty", "Price"], ["Logo design", "1", "$450.00"], ["Brand guide", "2", "$125.50"], ["Total", "", "$701.00"]]),
        PageBreak(), Paragraph("Terms", S["Heading1"]), Paragraph("Work is delivered within thirty days of the deposit.", S["BodyText"])]))


def image_of(lines, size=34) -> Image.Image:
    im = Image.new("RGB", (900, 90 + 62 * len(lines)), "white")
    d = ImageDraw.Draw(im)
    font = ImageFont.load_default(size)
    for i, line in enumerate(lines):
        d.text((50, 40 + 62 * i), line, fill="black", font=font)
    return im


def image(lines) -> bytes:
    return _save(lambda b: image_of(lines).save(b, "PNG"))


def mixed_pdf() -> bytes:
    def make(b):
        c = canvas.Canvas(b, pagesize=A4)
        c.drawString(70, 760, "Cover letter for the washing machine purchase.")
        c.showPage()
        c.drawImage(ImageReader(image_of(["Washing machine", "The warranty expires on 3 March 2028."])), 40, 600, 500, 119)
        c.showPage()
        c.save()
    return _save(make)


def locked_pdf() -> bytes:
    def make(b):
        c = canvas.Canvas(b, encrypt="letmein")
        c.drawString(70, 760, "secret")
        c.save()
    return _save(make)


def docx() -> bytes:
    from docx import Document
    d = Document()
    d.add_heading("Lease agreement", 1)
    d.add_paragraph("The tenant pays rent on the first of each month.")
    t = d.add_table(1, 2)
    t.cell(0, 0).text, t.cell(0, 1).text = "Deposit", "1200 EUR"
    return _save(d.save)


def xlsx() -> bytes:
    from openpyxl import Workbook
    w = Workbook()
    for row in (["Cost", "EUR"], ["Rent", 950], ["Power", 60]):
        w.active.append(row)
    return _save(w.save)


def pptx() -> bytes:
    from pptx import Presentation
    p = Presentation()
    s = p.slides.add_slide(p.slide_layouts[1])
    s.shapes.title.text, s.placeholders[1].text = "Launch plan", "Ship the beta in March"
    return _save(p.save)


def silent_wav(seconds=3) -> bytes:
    def make(b):
        with wave.open(b, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(16000)
            w.writeframes(b"\0\0" * 16000 * seconds)
    return _save(make)


MEETING = ("Notes from the garden project meeting. We agreed the budget is four thousand euros. I need to send the drawings to Priya by Friday. "
           "I also need to call the timber supplier tomorrow. Marcus will order the stone himself.")


def speak(text: str, path) -> bool:
    """Read a text aloud into a wav file with the voice of the operating system: Windows, macOS, or espeak-ng elsewhere."""
    import shutil
    import subprocess
    import sys
    if sys.platform == "win32":
        quoted = text.replace("'", "''")
        cmd = ["powershell", "-NoProfile", "-Command", "Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; "
               f"$s.SetOutputToWaveFile('{path}'); $s.Speak('{quoted}'); $s.Dispose()"]
    elif sys.platform == "darwin":
        cmd = ["say", "-o", str(path), "--data-format=LEI16@22050", text]
    elif shutil.which("espeak-ng"):
        cmd = ["espeak-ng", "-w", str(path), text]
    else:
        return False
    subprocess.run(cmd, check=True)
    return True


def main(folder: str) -> None:
    """Write the sample files used by the app's end-to-end tests and the AI evaluation."""
    from pathlib import Path
    out = Path(folder)
    out.mkdir(parents=True, exist_ok=True)
    (out / "invoice.pdf").write_bytes(invoice_pdf())
    (out / "mixed.pdf").write_bytes(mixed_pdf())
    (out / "terms-1.pdf").write_bytes(terms_pdf("40 EUR"))
    (out / "terms-2.pdf").write_bytes(terms_pdf("45 EUR"))
    (out / "lease.docx").write_bytes(docx())
    (out / "budget.xlsx").write_bytes(xlsx())
    (out / "launch.pptx").write_bytes(pptx())
    (out / "opening.html").write_text("<!doctype html><html><head><title>Library opening hours</title><script>var hidden = 'tracker'</script></head>"
                                      "<body><h1>Library</h1><p>The reading room is open on Saturdays from ten to four.</p></body></html>", encoding="utf-8")
    (out / "receipt.png").write_bytes(image(["CORNER CAFE", "12 December 2026", "Flat white   GBP 4.50", "Carrot cake   GBP 3.20", "TOTAL GBP 7.70"]))
    recording = out.resolve().parent / "meeting.wav"
    if not speak(MEETING, recording):
        print("Install espeak-ng to create meeting.wav, the recording for the voice tests.")


if __name__ == "__main__":
    import sys
    main(sys.argv[1])
