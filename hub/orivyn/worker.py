"""Background worker. Run with: python -m orivyn.worker

The queue is the `ai_jobs` table: SKIP LOCKED to claim, a lease to survive
crashes, exponential backoff for retries.
"""
import asyncio
import json
import logging
import os
import re
import subprocess
import sys
import tempfile
import time
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import and_, or_, select, true, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import DBAPIError

from . import ai, storage
from .config import settings
from .db import dispose, session
from .filetypes import Unsupported, sniff
from .models import Attachment, Chunk, Item, Job, User
from .sync import commit, hub_stamp, lock_user, now_ms, sweep, tombstone, write_fields

log = logging.getLogger("orivyn.worker")
CONTRACT = json.loads((Path(__file__).parent / "contract.json").read_text(encoding="utf-8"))
CHUNK_CHARS = 900


class Permanent(Exception):
    """Retrying will not help. The message is shown to the user."""


def embed_text(title: str, text: str) -> str:
    """A title gives a passage its subject. File names do not. Same rule as `embedText` in app/core/pipeline.ts."""
    return text if not title or re.search(r"\.\w{2,5}$", title) or text.startswith(title) else f"{title}\n{text}"


def chunk(segments: list[dict]) -> list[dict]:
    """Merge segments up to ~900 characters without crossing a page, section or source boundary."""
    out: list[dict] = []
    for s in segments:
        text = s["text"]
        pieces = [text]
        while len(pieces[-1]) > CHUNK_CHARS * 1.4:
            head, tail = pieces[-1][:CHUNK_CHARS], pieces[-1][CHUNK_CHARS:]
            cut = max(head.rfind(". "), head.rfind("\n"), head.rfind("? "), head.rfind("! "), head.rfind("। "))
            cut = cut + 1 if cut > CHUNK_CHARS // 2 else (head.rfind(" ") if " " in head[CHUNK_CHARS // 2:] else CHUNK_CHARS)
            pieces[-1:] = [pieces[-1][:cut].strip(), (head[cut:] + tail).strip()]
        for p in pieces:
            last = out[-1] if out else None
            if last and len(last["text"]) + len(p) < CHUNK_CHARS and all(last[k] == s[k] for k in ("page", "section", "source")):
                last["text"] += ("\n" if s["source"] != "transcript" else " ") + p
                last["t1"] = s["t1"]
                last["_c"].append(s["confidence"])
            else:
                out.append({**s, "text": p, "_c": [s["confidence"]]})
    for i, c in enumerate(out):
        known = [x for x in c.pop("_c") if x is not None]
        c["confidence"] = round(min(known), 3) if known else None
        c["ord"] = i
    return out


def excerpt(chunks: list[dict], limit: int) -> str:
    """Start and end of long documents: titles and parties sit at the front, totals and signatures at the back."""
    text = "\n".join(c["text"] for c in chunks)
    if len(text) <= limit:
        return text
    return text[: limit * 3 // 4] + "\n[…]\n" + text[-limit // 4:]


def run_parser(kind: str, data: bytes) -> dict:
    with tempfile.TemporaryDirectory(prefix="orivyn-") as tmp:
        src, dst = Path(tmp) / f"input.{'bin' if kind in ('image', 'audio') else {'text': 'txt'}.get(kind, kind)}", Path(tmp) / "out.json"
        src.write_bytes(data)
        env = {k: v for k, v in os.environ.items() if not k.startswith("ORIVYN_")}  # the parser never sees secrets
        env |= {"ORIVYN_MAX_PAGES": str(settings().max_pages), "OMP_NUM_THREADS": "4"}
        if settings().whisper_model:
            env["ORIVYN_WHISPER_MODEL"] = str(settings().whisper_model.resolve())
            env["ORIVYN_MODELS_DIR"] = str(settings().whisper_model.resolve().parent)
        try:
            p = subprocess.run([  # noqa: S603 - fixed argv, no shell
                sys.executable, "-m", "orivyn.parse", kind, str(src), str(dst)], env=env,
                               cwd=Path(__file__).parent.parent, timeout=settings().parse_timeout_s * (12 if kind == "audio" else 1), capture_output=True)
        except subprocess.TimeoutExpired:
            raise Permanent("This file took too long to read.") from None
        if not dst.exists():
            raise RuntimeError(f"parser exited with {p.returncode}")
        out = json.loads(dst.read_text(encoding="utf-8"))
    if "error" in out:
        raise Permanent(out["error"])
    if "crash" in out:
        raise RuntimeError(out["crash"])
    return out


async def extract(text: str, captured_ms: int, lang_hint: str | None = None) -> dict | None:
    day = datetime.fromtimestamp(captured_ms / 1000, UTC).strftime("%Y-%m-%d (%A)")
    raw, _ = await ai.chat([{"role": "system", "content": CONTRACT["system"]},
                            {"role": "user", "content": f"Capture date: {day}\n\n<text>\n{text}\n</text>"}],
                           CONTRACT["schema"], 1200)
    try:
        out = json.loads(raw)
        return out if isinstance(out, dict) else None
    except ValueError:
        return None


async def understand(job: Job) -> dict:
    """Second stage. The item is already readable and searchable; this only adds what the model noticed."""
    t0 = time.monotonic()
    async with session() as db:
        item, user = await db.get(Item, job.item_id), await db.get(User, job.user_id)
        if item is None or item.deleted or user is None:
            return {"skipped": "deleted"}
        external = settings().is_external(settings().llm_url)
        if external and not user.allow_external_ai:  # consent may have been withdrawn since the job was queued
            return {"skipped": "external_ai_not_allowed"}
        rows = (await db.execute(select(Chunk).where(Chunk.item_id == item.id, Chunk.deleted.is_(False)).order_by(Chunk.ord))).scalars().all()
        text, captured = excerpt([{"text": c.text} for c in rows], CONTRACT["max_chars"]), item.occurred_at or item.created_at or now_ms()
    try:
        extraction = await extract(text, captured)
        engine = "external" if external else "hub"
    except ai.AIUnavailable:
        extraction, engine = None, None  # the device's rule-based reading stands
    await _write_item(job, {"extraction": extraction, "engine": engine, "reviewed": False})
    return {"llm_s": round(time.monotonic() - t0, 2), "chars": len(text), "ok": extraction is not None}


async def read(job: Job) -> dict:
    t0 = time.monotonic()
    metrics: dict = {}
    async with session() as db:
        item = await db.get(Item, job.item_id)
        user = await db.get(User, job.user_id)
        if item is None or item.deleted or user is None:
            return {"skipped": "deleted"}
        atts = (await db.execute(select(Attachment).where(
            Attachment.item_id == item.id, Attachment.deleted.is_(False)).order_by(Attachment.ord, Attachment.id))).scalars().all()
        allow_external, body = user.allow_external_ai, item.body
    segments, lang, att_pages = [], None, {}
    if not atts and body.strip():
        segments = [dict(text=p.strip(), page=None, section=None, source="text", confidence=None, t0=None, t1=None)
                    for p in body.split("\n\n") if p.strip()]
    offset = 0
    for att in atts:
        data = storage.get(job.user_id, att.id)
        if data is None:
            raise Permanent("The file has not been uploaded.")
        try:
            _, kind = sniff(data, att.name)
        except Unsupported as e:
            raise Permanent(str(e)) from None
        parsed = await asyncio.to_thread(run_parser, kind, data)
        meta = parsed["meta"]
        for s in parsed["segments"]:
            if s["page"] is not None:
                s["page"] += offset
        offset += meta.get("pages") or 0
        att_pages[att.id] = meta.get("pages")
        lang = meta.get("lang") or lang
        segments += parsed["segments"]
        metrics.setdefault("files", []).append({"kind": kind, **{k: v for k, v in meta.items() if k != "lang"}})
    chunks = chunk(segments)
    metrics["parse_s"] = round(time.monotonic() - t0, 2)
    metrics["chunks"] = len(chunks)

    vectors: list[str | None] = [None] * len(chunks)
    embed_ok = not settings().is_external(settings().embed_url) or allow_external
    if chunks and embed_ok:
        try:
            vectors = list(await ai.embed([embed_text(item.title, c["text"]) for c in chunks]))
        except ai.AIUnavailable:
            metrics["embed"] = "unavailable"  # the device fills missing vectors in later
    understand = bool(chunks and settings().llm_url and (not settings().is_external(settings().llm_url) or allow_external))

    async with session() as db:
        user = await lock_user(db, job.user_id)
        item = await db.get(Item, job.item_id, populate_existing=True)
        if item is None or item.deleted:  # deleted while we worked: discard everything
            return {"skipped": "deleted"}
        stamp = hub_stamp(max((v for v in item.clock.values()), default=""))
        # One passage for each place. The one that is there is kept, whichever device made it. A phone never takes back an id that it has
        # seen deleted, so a passage that returns gets a new id, and one that an older hub revived is replaced.
        there: dict[int, Chunk] = {}
        for old in (await db.execute(select(Chunk).where(Chunk.item_id == item.id, Chunk.deleted.is_(False)).order_by(Chunk.ord, Chunk.id))).scalars().all():
            if 0 <= old.ord < len(chunks) and old.ord not in there and "deleted" not in old.clock:
                there[old.ord] = old
            else:
                await tombstone(db, user, "chunk", old, stamp)
        for c, v in zip(chunks, vectors):
            row = there.get(c["ord"])
            if row is None:
                n, cid = 0, uuid.uuid5(item.id, f"chunk-{c['ord']}")
                while await db.get(Chunk, cid) is not None:
                    n += 1
                    cid = uuid.uuid5(item.id, f"chunk-{c['ord']}-{n}")
                row = Chunk(id=cid, user_id=user.id, clock={}, seq=0, item_id=item.id)
                db.add(row)
            write_fields(user, row, {**{k: c[k] for k in ("ord", "page", "section", "text", "source", "confidence", "t0", "t1")},
                                     "item_id": item.id, "embedding": v, "embed_model": settings().embed_model if v else None,
                                     "created_at": now_ms()}, hub_stamp(max((x for x in row.clock.values()), default="")))
        for att in (await db.execute(select(Attachment).where(Attachment.item_id == item.id, Attachment.deleted.is_(False)))).scalars():
            if att_pages.get(att.id):
                write_fields(user, att, {"pages": att_pages[att.id]}, hub_stamp(max(att.clock.values(), default="")))
        fields = {"status": "ready", "extraction": None, "engine": "pending" if understand else None, "lang": lang,
                  "reviewed": False, "error": None if chunks else "No speech was heard in this recording." if item.kind == "voice" else "No readable text was found."}
        write_fields(user, item, fields, stamp)
        if understand:
            await db.execute(insert(Job).values(id=uuid.uuid4(), user_id=user.id, item_id=item.id, kind="understand").on_conflict_do_nothing())
        await commit(db)
    metrics["total_s"] = round(time.monotonic() - t0, 2)
    return metrics


async def claim(kind: str | None = None) -> Job | None:
    now = datetime.now(UTC)
    async with session() as db:
        ready = or_(and_(Job.status == "queued", Job.run_after <= now), and_(Job.status == "running", Job.lease_until < now))
        job = (await db.execute(select(Job).where(ready, Job.kind == kind if kind else true()).order_by(Job.run_after).limit(1).with_for_update(skip_locked=True))).scalar_one_or_none()
        if job is None:
            return None
        job.status, job.attempts = "running", job.attempts + 1
        job.lease_until = now + timedelta(seconds=90)
        await db.commit()
        return job


async def _heartbeat(job_id):
    while True:
        await asyncio.sleep(30)
        async with session() as db:
            await db.execute(update(Job).where(Job.id == job_id).values(lease_until=datetime.now(UTC) + timedelta(seconds=90)))
            await db.commit()


async def _write_item(job: Job, fields: dict) -> None:
    async with session() as db:
        user = await lock_user(db, job.user_id)
        item = await db.get(Item, job.item_id)
        if item and not item.deleted:
            write_fields(user, item, fields, hub_stamp(max(item.clock.values(), default="")))
        await commit(db)


async def fail_item(job: Job, message: str) -> None:
    # A failed second stage leaves a perfectly usable item behind.
    await _write_item(job, {"status": "failed", "error": message[:300]} if job.kind == "read" else {"engine": None})


async def run_one(kind: str | None = None) -> bool:
    job = await claim(kind)
    if job is None:
        return False
    beat = asyncio.create_task(_heartbeat(job.id))
    values: dict
    try:
        if job.attempts > settings().job_attempts:  # the process died on every earlier attempt
            raise Permanent("This file could not be processed.")
        metrics = await (read if job.kind == "read" else understand)(job)
        values = {"status": "done", "metrics": metrics, "error": None, "finished_at": datetime.now(UTC)}
        log.info("job done %s %s %s", job.kind, job.id, json.dumps(metrics))
    except Permanent as e:
        await fail_item(job, str(e))
        values = {"status": "failed", "error": str(e)[:300], "finished_at": datetime.now(UTC)}
        log.warning("job failed %s", job.id)
    except Exception as e:  # noqa: BLE001 - the queue owns retry policy
        log.warning("job error %s attempt %s: %s", job.id, job.attempts, type(e).__name__)
        if job.attempts >= settings().job_attempts:
            await fail_item(job, "This file could not be processed.")
            values = {"status": "failed", "error": f"{type(e).__name__}"[:300], "finished_at": datetime.now(UTC)}
        else:
            values = {"status": "queued", "error": type(e).__name__, "run_after": datetime.now(UTC) + timedelta(seconds=5 * 4 ** job.attempts)}
    finally:
        beat.cancel()
    async with session() as db:
        await db.execute(update(Job).where(Job.id == job.id).values(**values))
        await db.commit()
    return True


async def lane(kind: str) -> None:
    while True:
        try:
            if not await run_one(kind):
                await asyncio.sleep(0.5)
        except (OSError, DBAPIError) as e:  # database restart
            log.warning("queue unavailable: %s", type(e).__name__)
            await asyncio.sleep(5)


async def clean() -> None:
    while True:
        try:
            log.info("removed %s records of deleted notes", await sweep())
            return
        except (OSError, DBAPIError) as e:  # the database may still be starting
            log.warning("clean-up waits: %s", type(e).__name__)
            await asyncio.sleep(5)


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    log.info("worker started")
    try:
        # Separate lanes, so a slow model never delays the next file from becoming searchable.
        await asyncio.gather(clean(), lane("read"), *(lane("understand") for _ in range(settings().llm_lanes)))
    finally:
        await dispose()


if __name__ == "__main__":
    asyncio.run(main())
