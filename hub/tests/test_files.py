import hashlib
import io
import json
import os
import uuid
import zipfile
from pathlib import Path

import pytest

from orivyn import storage, worker
from orivyn.filetypes import Unsupported, sniff

from . import samples

MODELS = Path(__file__).resolve().parents[2] / ".local/models"


async def add_file(acc, data: bytes, name: str, kind="document"):
    item, att = str(uuid.uuid4()), str(uuid.uuid4())
    op = acc.op("item", item)
    op["fields"] = {"kind": kind, "title": name, "status": "queued"}
    await acc.sync(op, acc.op("attachment", att, item_id=item, name=name, sha256=hashlib.sha256(data).hexdigest(), size=len(data)))
    return item, att, await acc.req("PUT", f"/v1/attachments/{att}/content", content=data)


async def run(acc, data, name, kind="document"):
    item, att, r = await add_file(acc, data, name, kind)
    assert r.status_code == 200, r.text
    assert (await acc.req("POST", f"/v1/items/{item}/process")).status_code == 202
    while await worker.run_one():
        pass
    rows = await acc.rows()
    chunks = sorted((c["fields"] for c in rows if c["kind"] == "chunk" and not c["deleted"]), key=lambda c: c["ord"])
    return next(r["fields"] for r in rows if r["id"] == item), chunks


@pytest.fixture
def no_ai(monkeypatch):
    from orivyn.config import settings
    monkeypatch.setattr(settings(), "llm_url", None)
    monkeypatch.setattr(settings(), "embed_url", None)


async def test_files_are_encrypted_owned_and_verified(ana, make_account):
    data = b"The safe code is 4417"
    _, att, r = await add_file(ana, data, "note.txt")
    assert r.status_code == 200
    raw = next((Path(os.environ["ORIVYN_DATA_DIR"]) / "files" / ana.session["user_id"]).iterdir()).read_bytes()
    assert b"4417" not in raw
    assert (await ana.req("GET", f"/v1/attachments/{att}/content")).content == data
    bob = await make_account()
    assert (await bob.req("GET", f"/v1/attachments/{att}/content")).status_code == 404
    assert (await bob.req("PUT", f"/v1/attachments/{att}/content", content=data)).status_code == 404
    assert (await ana.req("PUT", f"/v1/attachments/{att}/content", content=b"tampered")).status_code == 409


async def test_upload_limits(ana, monkeypatch):
    from orivyn.config import settings
    monkeypatch.setattr(settings(), "max_upload_mb", 1)
    assert (await add_file(ana, b"a" * (1024 * 1024 + 1), "big.txt"))[2].status_code == 413
    assert (await add_file(ana, b"MZ\x90\x00\x03\x00\x00\x00", "invoice.pdf"))[2].status_code == 415


def test_sniff_ignores_claimed_names_and_blocks_hostile_archives():
    def zipped(files):
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
            for n, d in files.items():
                z.writestr(n, d)
        return b.getvalue()
    assert sniff(samples.pdf(["x"]), "a.txt")[1] == "pdf"
    for bad in (zipped({"a.txt": "x"}), zipped({"word/document.xml": "x", "word/vbaProject.bin": "x"}), b"PK\x03\x04broken", b"\0\1\2\3", b""):
        with pytest.raises(Unsupported):
            sniff(bad, "a.docx")
    bomb = zipped({f"f{i}": b"\0" * 45_000_000 for i in range(10)})
    with pytest.raises(Unsupported, match="unsafe"):
        sniff(bomb, "a.docx")


async def test_digital_pdf_keeps_pages_and_table_rows(ana, no_ai):
    item, chunks = await run(ana, samples.invoice_pdf(), "invoice.pdf")
    assert item["status"] == "ready"
    lines = [line.replace(" | ", " ") for line in chunks[0]["text"].splitlines()]
    assert "Logo design 1 $450.00" in lines and "Total $701.00" in lines  # a table row stays on one line
    assert [c["page"] for c in chunks] == [1, 2] and {c["source"] for c in chunks} == {"text"}
    assert "thirty days" in chunks[1]["text"]


async def test_mixed_pdf_only_reads_scanned_pages_with_ocr(ana, no_ai):
    _, chunks = await run(ana, samples.mixed_pdf(), "mixed.pdf")
    by_page = {c["page"]: c for c in chunks}
    assert by_page[1]["source"] == "text" and by_page[2]["source"] == "ocr"
    assert "warranty expires on 3 March 2028" in by_page[2]["text"] and by_page[2]["confidence"] > 0.8


async def test_photo_ocr(ana, no_ai):
    _, chunks = await run(ana, samples.image(["CORNER CAFE", "Flat white   4.50", "TOTAL GBP 4.50"]), "photo.png", "photo")
    text = " ".join(c["text"] for c in chunks)
    assert "CORNER CAFE" in text and "4.50" in text


@pytest.mark.parametrize("name,make,expect", [
    ("a.docx", samples.docx, ["Lease agreement", "Deposit | 1200 EUR"]),
    ("a.xlsx", samples.xlsx, ["Rent | 950"]),
    ("a.pptx", samples.pptx, ["Launch plan", "Ship the beta in March"]),
    ("a.md", lambda: b"# Recipe\n\nSoak the beans overnight.", ["Soak the beans overnight."]),
    ("a.html", lambda: b"<html><body><h1>Guide</h1><p>Turn left at the mill.</p><script>evil()</script></body></html>", ["Turn left at the mill."]),
])
async def test_other_formats(ana, no_ai, name, make, expect):
    item, chunks = await run(ana, make(), name)
    text = "\n".join(c["text"] for c in chunks)
    assert item["status"] == "ready" and all(e in text for e in expect), text
    assert "evil" not in text


async def test_unreadable_files_fail_with_a_clear_message(ana, no_ai):
    item, _ = await run(ana, samples.locked_pdf(), "locked.pdf")
    assert item["status"] == "failed" and "password" in item["error"]
    item, _ = await run(ana, b"%PDF-1.7\nnot really a pdf", "broken.pdf")
    assert item["status"] == "failed" and "damaged" in item["error"]


@pytest.mark.models
async def test_speech_is_transcribed(ana, no_ai):
    item, chunks = await run(ana, (Path(__file__).parent / "fixtures/jfk.wav").read_bytes(), "jfk.wav", "voice")
    text = " ".join(c["text"] for c in chunks).lower()
    assert "ask not what your country can do for you" in text and item["lang"] == "en"
    assert chunks[0]["source"] == "transcript" and chunks[-1]["t1"] > 5000


@pytest.mark.models
@pytest.mark.skipif(not (MODELS / "whisper-small-hi-q8_0.bin").exists(), reason="Hindi speech model not installed")
async def test_hindi_speech_uses_its_own_model(ana, no_ai):
    # From FLEURS (Google, CC BY 4.0): "The Internet combines elements of both mass and interpersonal communication."
    item, chunks = await run(ana, (Path(__file__).parent / "fixtures/hindi.wav").read_bytes(), "hindi.wav", "voice")
    assert item["lang"] == "hi"
    assert "इंटरनेट" in chunks[0]["text"] and "संचार" in chunks[0]["text"]


@pytest.mark.skipif(not (MODELS / "ocr-te.onnx").exists(), reason="Telugu text reader not installed")
async def test_telugu_photo(ana, no_ai):
    _, chunks = await run(ana, (Path(__file__).parent / "fixtures/telugu.png").read_bytes(), "bill.png")
    text = " ".join(c["text"] for c in chunks)
    assert "మొత్తం" in text and "1,314.00" in text


def test_a_hint_does_not_stay_for_the_next_request(tmp_path):
    # The library keeps every setting for later calls. So each call has to say it, also "no hint".
    np = pytest.importorskip("numpy")
    from orivyn.parse import HINT, transcribe

    class Keeps:
        given = {}

        def transcribe(self, audio, **kw):
            self.given = {**self.given, **kw}
            return []

    model, sound = Keeps(), np.ones(32000, np.float32)
    for lang, hint, want in (("hi", True, HINT["hi"]), ("en", True, ""), ("hi", True, HINT["hi"]), ("hi", False, "")):
        transcribe(sound, tmp_path / "base.bin", lambda _: model, lang, hint)
        assert model.given["initial_prompt"] == want
        (tmp_path / "whisper-small-hi-q8_0.bin").touch()  # from here on Hindi has its own model


def speech_card(folder, name="en-1", langs=("en",), vocab=51864, **other):
    """A file that has the head of a model and nothing else, and its card."""
    import struct
    raw = struct.pack("<I11i", 0x67676D6C, vocab, 1500, 768, 12, 12, 448, 768, 12, 12, 80, 2007) + name.encode()
    (folder / f"{name}.bin").write_bytes(raw)
    return {"id": name, "version": "1.0.0", "file": f"{name}.bin", "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw), "languages": list(langs), "base": "small.en",
            "trained_on": [], "licence": "MIT", "evaluated": {"verdict": "keep", "report": "x.md"}, "approved": "2026-12-29", **other}


def test_a_speech_model_is_only_taken_when_everything_holds(tmp_path):
    from orivyn.speech_model import LIST, check, use
    good = speech_card(tmp_path)
    assert check(tmp_path, good) == []
    for wrong, why in (({"sha256": "0" * 64}, "checksum"), ({"bytes": 5}, "bytes"), ({"file": "../en-1.bin"}, "plain name"), ({"file": "gone.bin"}, "not in the models"), ({"languages": ["en", "hi"]}, "only English"),
                       ({"languages": []}, "languages"), ({"version": "new"}, "version"), ({"evaluated": {}}, "not evaluated"), ({"approved": ""}, "approved"), ({"colour": 1}, "unknown"), ({"licence": None}, "licence")):
        assert why in "; ".join(check(tmp_path, good | wrong)), wrong
        with pytest.raises(ValueError):
            use(tmp_path, good | wrong)
    (tmp_path / "en-1.bin").write_bytes(b"x" * good["bytes"])
    assert "not a whisper.cpp model" in check(tmp_path, good)[0]
    assert not (tmp_path / LIST).exists()  # nothing that was refused left a trace


def test_the_way_back_from_a_speech_model(tmp_path):
    from orivyn.speech_model import LIST, for_request, rollback, use
    base = tmp_path / "ggml-base-q5_1.bin"
    assert for_request(base, "en") is None
    one, two = speech_card(tmp_path, "en-1"), speech_card(tmp_path, "en-2")
    use(tmp_path, one)
    use(tmp_path, two)
    use(tmp_path, two)  # once more by mistake: the way back stays
    assert for_request(base, "en") == (tmp_path / "en-2.bin", False) and for_request(base, "hi") is None
    assert rollback(tmp_path, "en") == "en-1" and for_request(base, "en")[0].name == "en-1.bin"
    assert rollback(tmp_path, "en") == "en-2"
    (tmp_path / "en-1.bin").unlink()
    with pytest.raises(ValueError):
        rollback(tmp_path, "en")  # not onto a model that is gone
    assert for_request(base, "en")[0].name == "en-2.bin"
    (tmp_path / "en-2.bin").write_bytes(b"half")
    assert for_request(base, "en") is None  # damaged: the usual model
    for damaged in ("{", "[]", '{"format": 9, "requests": {}}', '{"format": 1, "requests": {"en": 3}}'):
        (tmp_path / LIST).write_text(damaged)
        assert for_request(base, "en") is None
    (tmp_path / LIST).unlink()
    use(tmp_path, one := speech_card(tmp_path, "en-1"))
    assert rollback(tmp_path, "en") == "the usual model" and for_request(base, "en") is None


def test_the_chosen_model_writes_down_requests_and_nothing_else(tmp_path):
    np = pytest.importorskip("numpy")
    from orivyn.parse import transcribe
    from orivyn.speech_model import use
    base, used, broken = tmp_path / "ggml-base-q5_1.bin", [], set()

    class Silent:
        def transcribe(self, audio, **kw):
            return []

    def load(path):
        if Path(path).name in broken:
            raise RuntimeError("cannot be opened")
        used.append(Path(path).name)
        return Silent()

    use(tmp_path, speech_card(tmp_path))
    for lang, hint, want in (("en", True, "en-1.bin"), ("en", False, base.name), ("hi", True, base.name)):
        used.clear()
        transcribe(np.ones(32000, np.float32), base, load, lang, hint)
        assert used == [want], (lang, hint)
    broken.add("en-1.bin")
    used.clear()
    transcribe(np.ones(32000, np.float32), base, load, "en", True)
    assert used == [base.name]


def test_long_speech_is_cut_where_it_is_quiet():
    np = pytest.importorskip("numpy")
    from orivyn.parse import pieces
    a = np.ones(40 * 16000, np.float32)
    a[10 * 16000:10 * 16000 + 1600] = 0
    cuts = pieces(a)
    assert cuts[0] == (0, 10 * 16000 + 800) and cuts[-1][1] == len(a)
    assert all(b == c for (_, b), (c, _) in zip(cuts, cuts[1:])) and all(b - a <= 14 * 16000 for a, b in cuts)


@pytest.mark.models
async def test_silence_is_not_turned_into_words(ana, no_ai):
    item, chunks = await run(ana, samples.silent_wav(), "silence.wav", "voice")
    assert chunks == [] and item["status"] == "ready" and "No speech was heard" in item["error"]


@pytest.mark.models
async def test_real_extraction_and_embeddings(ana):
    item, chunks = await run(ana, samples.invoice_pdf(), "invoice.pdf")
    assert all(c["embedding"] and c["embed_model"] == "embeddinggemma-2" for c in chunks)
    assert item["engine"] == "hub" and item["extraction"]["category"] == "invoice", item["extraction"]


async def test_reprocessing_replaces_chunks(ana, no_ai):
    from orivyn.db import session
    from orivyn.models import Chunk, Item
    item, chunks = await run(ana, samples.invoice_pdf(), "invoice.pdf")
    iid = next(r["id"] for r in await ana.rows("item"))
    assert (await ana.req("POST", f"/v1/items/{iid}/process")).status_code == 202
    assert (await ana.req("POST", f"/v1/items/{iid}/process")).status_code == 202  # idempotent while active
    assert await worker.run_one() and not await worker.run_one()
    live = [r for r in await ana.rows("chunk") if not r["deleted"]]
    assert len(live) == len(chunks)
    async with session() as db:
        assert await db.get(Item, uuid.UUID(iid)) and await db.get(Chunk, uuid.UUID(live[0]["id"]))


async def test_reading_again_with_more_text_reaches_every_phone(ana, no_ai, monkeypatch):
    """A phone never takes back an id that it has seen deleted, so a passage that returns needs a new one."""
    def seg(*texts):
        return lambda *_: {"segments": [dict(text=t * 200, page=i + 1, section=None, source="text", confidence=None, t0=None, t1=None) for i, t in enumerate(texts)], "meta": {}}

    async def read(*texts):
        monkeypatch.setattr(worker, "run_parser", seg(*texts))
        assert (await ana.req("POST", f"/v1/items/{item}/process")).status_code == 202
        assert await worker.run_one()
        for r in await ana.rows("chunk"):  # what a phone does with it
            if r["deleted"]:
                gone.add(r["id"])
        return [r["fields"]["text"][0] for r in sorted(await ana.rows("chunk"), key=lambda r: r["fields"]["ord"] or 0) if not r["deleted"] and r["id"] not in gone]
    gone: set[str] = set()
    item, _, _ = await add_file(ana, b"hello there", "a.txt")
    assert await read("a ", "b ", "c ") == ["a", "b", "c"]
    assert await read("d ") == ["d"]
    assert await read("e ", "f ", "g ") == ["e", "f", "g"]
    # Passages that a phone made itself are replaced, not doubled.
    own = str(uuid.uuid4())
    await ana.sync(ana.op("chunk", own, item_id=item, ord=1, text="phone"))
    assert await read("h ", "i ") == ["h", "i"]
    # What an older hub had brought back under a deleted id reaches the phones too, once it is read again.
    from sqlalchemy import update

    from orivyn.db import session
    from orivyn.models import Chunk
    row = next(r for r in await ana.rows("chunk") if not r["deleted"] and r["fields"]["ord"] == 1)
    gone.add(row["id"])
    async with session() as db:
        await db.execute(update(Chunk).where(Chunk.id == uuid.UUID(row["id"])).values(clock={**row["clock"], "deleted": min(row["clock"].values())}))
        await db.commit()
    assert await read("j ", "k ") == ["j", "k"]


async def test_a_passage_too_long_for_the_model_does_not_stop_the_others(monkeypatch):
    """Numbers and emoji take a token each. Such a passage is indexed by its beginning, as the phone does it."""
    import httpx

    from orivyn import ai
    from orivyn.config import settings

    def model(request):
        texts = json.loads(request.content)["input"]
        if any(len(t) > 512 for t in texts):
            return httpx.Response(400, json={"error": {"type": "exceed_context_size_error"}})
        return httpx.Response(200, json={"data": [{"index": i, "embedding": [len(t), 1.0]} for i, t in enumerate(texts)]})
    real = httpx.AsyncClient
    monkeypatch.setattr(settings(), "embed_url", "http://embed/v1")
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(model), **kw))
    assert len(await ai.embed(["short"] * 17 + ["7" * 1260])) == 18
    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(lambda _: httpx.Response(500)), **kw))
    with pytest.raises(ai.AIUnavailable):
        await ai.embed(["short"])


async def test_crashed_worker_job_is_picked_up_again(ana, no_ai):
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import update

    from orivyn.db import session
    from orivyn.models import Job
    item, _, _ = await add_file(ana, b"hello there", "a.txt")
    await ana.req("POST", f"/v1/items/{item}/process")
    assert await worker.claim() is not None
    assert await worker.claim() is None  # leased
    async with session() as db:
        await db.execute(update(Job).values(lease_until=datetime.now(UTC) - timedelta(seconds=1)))
        await db.commit()
    assert await worker.run_one()
    assert (await ana.req("GET", "/v1/jobs")).json()[0] | {} and (await ana.req("GET", "/v1/jobs")).json()[0]["status"] == "done"


async def test_failures_retry_then_give_up(ana, monkeypatch):
    from sqlalchemy import func, update

    from orivyn.db import session
    from orivyn.models import Job
    item, _, _ = await add_file(ana, b"hello there", "a.txt")
    await ana.req("POST", f"/v1/items/{item}/process")

    def boom(*_):
        raise RuntimeError("model crashed")
    monkeypatch.setattr(worker, "run_parser", boom)
    for _ in range(3):
        async with session() as db:
            await db.execute(update(Job).values(run_after=func.now()))
            await db.commit()
        assert await worker.run_one()
    job = (await ana.req("GET", "/v1/jobs")).json()[0]
    assert (job["status"], job["attempts"]) == ("failed", 3)
    assert (await ana.rows("item"))[0]["fields"]["status"] == "failed"


async def test_deleting_an_item_removes_its_file(ana):
    item, att, _ = await add_file(ana, b"private", "a.txt")
    uid = uuid.UUID(ana.session["user_id"])
    assert storage.get(uid, uuid.UUID(att)) == b"private"
    await ana.sync(ana.op("item", item, deleted=True))
    assert storage.get(uid, uuid.UUID(att)) is None
    assert (await ana.req("GET", f"/v1/attachments/{att}/content")).status_code == 404


async def test_export_then_account_deletion_leaves_nothing(ana, client):
    from sqlalchemy import text

    from orivyn.db import session
    from orivyn.models import Base
    _, att, _ = await add_file(ana, b"keep me", "a.txt")
    r = await ana.req("GET", "/v1/me/export")
    assert r.status_code == 200, r.text
    z = zipfile.ZipFile(io.BytesIO(r.content))
    assert json.loads(z.read("item.json"))[0]["title"] == "a.txt"
    assert z.read(f"files/{att}-a.txt") == b"keep me"
    assert (await ana.req("POST", "/v1/me/delete", json={"password": "not the password"})).status_code == 403
    assert (await ana.req("POST", "/v1/me/delete", json={"password": ana.password})).status_code == 204
    assert (await ana.req("GET", "/v1/me")).status_code == 401
    assert not (Path(os.environ["ORIVYN_DATA_DIR"]) / "files" / ana.session["user_id"]).exists()
    async with session() as db:
        for t in Base.metadata.tables.values():
            if "user_id" in t.c:
                n = (await db.execute(text(f"select count(*) from {t.name} where user_id = :u"), {"u": uuid.UUID(ana.session["user_id"])})).scalar()
                assert n == 0, t.name


async def test_external_ai_needs_explicit_consent(ana, monkeypatch):
    from orivyn.config import settings
    monkeypatch.setattr(settings(), "llm_url", "https://api.example.com/v1")
    monkeypatch.setattr(worker.ai, "reachable", lambda url: _true())
    body = {"messages": [{"role": "user", "content": "hi"}]}
    r = await ana.req("POST", "/v1/ai/chat", json=body)
    assert r.status_code == 403 and r.json()["error"]["code"] == "external_ai_blocked"
    st = (await ana.req("GET", "/v1/ai/status")).json()
    assert st["llm"]["location"] == "external" and st["llm"]["host"] == "api.example.com"
    calls = []

    async def spy(*a, **k):
        calls.append(a)
        return "{}", {}
    monkeypatch.setattr(worker.ai, "chat", spy)
    monkeypatch.setattr(settings(), "embed_url", None)
    await run(ana, b"private diary", "a.txt")
    assert calls == []  # background jobs respect it too


async def _true():
    return True


async def test_text_is_available_before_the_model_has_run(ana, monkeypatch):
    from orivyn import worker as w

    async def fake_embed(texts, query=False):
        return [None] * len(texts)

    async def fake_chat(*a, **k):
        return '{"title": "From the model"}', {}
    monkeypatch.setattr(w.ai, "embed", fake_embed)
    monkeypatch.setattr(w.ai, "chat", fake_chat)
    item, _, _ = await add_file(ana, b"Bins go out on Tuesday.", "a.txt")
    await ana.req("POST", f"/v1/items/{item}/process")
    assert await worker.run_one("read") and not await worker.run_one("read")
    rows = await ana.rows()
    assert next(r["fields"] for r in rows if r["id"] == item) | {} and next(r["fields"]["engine"] for r in rows if r["id"] == item) == "pending"
    assert any("Tuesday" in r["fields"]["text"] for r in rows if r["kind"] == "chunk")
    assert await worker.run_one("understand")
    done = next(r["fields"] for r in await ana.rows("item") if r["id"] == item)
    assert (done["engine"], done["status"], done["extraction"]) == ("hub", "ready", {"title": "From the model"})


async def test_item_survives_a_failing_model(ana, monkeypatch):
    async def down(*a, **k):
        raise worker.ai.AIUnavailable("down")
    monkeypatch.setattr(worker.ai, "chat", down)
    item, chunks = await run(ana, b"Bins go out on Tuesday.", "a.txt")
    assert item["status"] == "ready" and item["engine"] is None and len(chunks) == 1


async def test_spoken_request_is_refused_without_sign_in_too_long_or_broken(ana, client, monkeypatch):
    import orivyn.api as api
    assert (await client.post("/v1/ai/speech", content=b"\0\0")).status_code == 401
    monkeypatch.setattr(api, "_words", lambda raw, lang: {"text": f"{len(raw)}", "lang": lang})
    monkeypatch.setattr(api.settings(), "whisper_model", Path(__file__))
    assert (await ana.req("POST", "/v1/ai/speech?lang=te", content=b"\0\0" * 100)).json() == {"text": "200", "lang": "te"}
    assert (await ana.req("POST", "/v1/ai/speech", content=b"\0" * 3)).status_code == 422
    assert (await ana.req("POST", "/v1/ai/speech?lang=xx", content=b"\0\0")).status_code == 422
    assert (await ana.req("POST", "/v1/ai/speech", content=b"\0" * (api.MAX_SPEECH + 2))).status_code == 413
    monkeypatch.setattr(api.settings(), "whisper_model", None)
    assert (await ana.req("POST", "/v1/ai/speech", content=b"\0\0")).status_code == 503


@pytest.mark.models
async def test_spoken_request_becomes_words_and_is_not_kept(ana, caplog):
    import wave

    from orivyn.config import settings
    with wave.open(str(Path(__file__).parent / "fixtures/jfk.wav")) as w:
        sound = w.readframes(w.getnframes())
    before = {p for p in settings().data_dir.rglob("*")}
    r = (await ana.req("POST", "/v1/ai/speech", content=sound)).json()
    assert "ask not what your country can do for you" in r["text"].lower() and r["lang"] == "en"
    assert (await ana.req("POST", "/v1/ai/speech", content=b"\0\0" * 32000)).json()["text"] == ""  # silence
    assert {p for p in settings().data_dir.rglob("*")} == before and "country" not in caplog.text
