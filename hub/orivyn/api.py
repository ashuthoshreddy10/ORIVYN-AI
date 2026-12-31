import asyncio
import hashlib
import json
import logging
import tempfile
import time
import traceback
import uuid
import zipfile
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Annotated, Any, Literal

from fastapi import Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, EmailStr, Field, StringConstraints
from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.exceptions import HTTPException

from . import __version__, ai, ids, storage, sync
from .config import settings
from .db import dispose, get_db
from .filetypes import Unsupported, sniff
from .models import SYNCED, Attachment, AuditEvent, Device, Item, Job, SyncOp, User, fields_of
from .parse import load_whisper, transcribe
from .security import (
    MIN_PASSWORD,
    Principal,
    audit,
    client_ip,
    error,
    hash_password,
    limiter,
    load_user,
    make_access,
    new_refresh,
    principal,
    rotate_refresh,
    verify_password,
)

log = logging.getLogger("orivyn.api")
MAX_SPEECH = 45 * 16_000 * 2
DB = Annotated[AsyncSession, Depends(get_db)]
Me = Annotated[Principal, Depends(principal)]


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await dispose()


app = FastAPI(title="ORIVYN Hub", version=__version__, lifespan=lifespan)


@app.middleware("http")
async def observe(request: Request, call_next):
    rid, t0 = uuid.uuid4().hex[:12], time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as e:  # noqa: BLE001 - last resort; log the type, never the content
        last = traceback.extract_tb(e.__traceback__)[-1]
        log.error("unhandled %s %s %s at %s:%s rid=%s", request.method, request.url.path, type(e).__name__, last.filename, last.lineno, rid)
        response = JSONResponse({"error": {"code": "internal", "message": "Something went wrong on the hub.", "request_id": rid}}, 500)
    response.headers.update({"X-Request-Id": rid, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"})
    log.info("%s %s %s %.0fms rid=%s", request.method, request.url.path, response.status_code, (time.perf_counter() - t0) * 1000, rid)
    return response


@app.exception_handler(HTTPException)
async def on_http(_: Request, e: HTTPException):
    detail = e.detail if isinstance(e.detail, dict) else {"code": "http_error", "message": str(e.detail)}
    return JSONResponse({"error": detail}, e.status_code, headers=getattr(e, "headers", None))


@app.exception_handler(RequestValidationError)
async def on_invalid(_: Request, e: RequestValidationError):
    # Field paths only: echoing input back would put private content in responses and logs.
    where = [".".join(str(p) for p in x["loc"]) + ": " + x["msg"] for x in e.errors()[:5]]
    return JSONResponse({"error": {"code": "invalid_request", "message": "; ".join(where)}}, 422)


# --- health ---------------------------------------------------------------

@app.get("/healthz")
async def healthz(db: DB):
    await db.execute(text("select 1"))
    return {"ok": True, "version": __version__}


@app.get("/v1/schema")
async def schema():
    """Field names per synced kind. The app's contract test compares its own tables with this."""
    return {k: sorted(fields_of(k)) for k in SYNCED}


# --- accounts -------------------------------------------------------------

class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=MIN_PASSWORD, max_length=200)
    device_name: str = Field(default="Phone", max_length=100)


class Refresh(BaseModel):
    refresh_token: str = Field(max_length=200)


class Session(BaseModel):
    access_token: str
    refresh_token: str
    user_id: uuid.UUID
    device_id: uuid.UUID
    expires_in: int


async def _open_session(db: AsyncSession, user: User, name: str) -> Session:
    device = Device(id=uuid.uuid4(), user_id=user.id, name=name)
    db.add(device)
    await db.flush()
    token = new_refresh(db, user.id, device.id)
    return Session(access_token=make_access(user.id, device.id), refresh_token=token, user_id=user.id,
                   device_id=device.id, expires_in=settings().access_minutes * 60)


@app.post("/v1/auth/register", response_model=Session, status_code=201)
async def register(body: Credentials, request: Request, db: DB):
    limiter.check(f"reg:{client_ip(request)}", settings().signups_per_hour, 3600)
    if not settings().allow_signup:
        raise error(403, "signup_closed", "This hub is not accepting new accounts.")
    user = User(id=uuid.uuid4(), email=body.email.lower(), password_hash=hash_password(body.password))
    db.add(user)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise error(409, "email_taken", "An account with this email already exists on this hub.") from None
    session = await _open_session(db, user, body.device_name)
    audit(db, user.id, "register")
    await db.commit()
    return session


@app.post("/v1/auth/login", response_model=Session)
async def login(body: Credentials, request: Request, db: DB):
    limiter.check(f"login-ip:{client_ip(request)}", 30, 600)
    limiter.check(f"login:{body.email.lower()}", 8, 600)
    user = (await db.execute(select(User).where(User.email == body.email.lower()))).scalar_one_or_none()
    if not verify_password(body.password, user.password_hash if user else None) or user is None:
        audit(db, user.id if user else None, "login_failed")
        await db.commit()
        raise error(401, "bad_credentials", "The email or password is not right.")
    session = await _open_session(db, user, body.device_name)
    audit(db, user.id, "login")
    await db.commit()
    return session


@app.post("/v1/auth/refresh", response_model=Session)
async def refresh(body: Refresh, request: Request, db: DB):
    limiter.check(f"refresh:{client_ip(request)}", 120, 600)
    user_id, device_id, token = await rotate_refresh(db, body.refresh_token)
    await db.commit()
    return Session(access_token=make_access(user_id, device_id), refresh_token=token, user_id=user_id,
                   device_id=device_id, expires_in=settings().access_minutes * 60)


@app.post("/v1/auth/logout", status_code=204)
async def logout(me: Me, db: DB):
    await db.execute(delete(Device).where(Device.id == me.device_id, Device.user_id == me.user_id))
    audit(db, me.user_id, "logout")
    await db.commit()
    return Response(status_code=204)


class Preferences(BaseModel):
    allow_external_ai: bool


@app.get("/v1/me")
async def me_get(me: Me, db: DB):
    user = await load_user(db, me)
    devices = (await db.execute(select(Device).where(Device.user_id == user.id).order_by(Device.created_at))).scalars().all()
    size, files = (await db.execute(select(func.coalesce(func.sum(Attachment.size), 0), func.count()).where(
        Attachment.user_id == user.id, Attachment.uploaded.is_(True), Attachment.deleted.is_(False)))).one()
    backup = (await db.execute(select(func.max(AuditEvent.at)).where(AuditEvent.action == "backup"))).scalar_one()
    return {"email": user.email, "allow_external_ai": user.allow_external_ai, "last_backup_at": backup, "stored_bytes": int(size), "stored_files": files,
            "devices": [{"id": d.id, "name": d.name, "last_seen_at": d.last_seen_at, "current": d.id == me.device_id} for d in devices]}


@app.patch("/v1/me")
async def me_patch(body: Preferences, me: Me, db: DB):
    user = await load_user(db, me)
    user.allow_external_ai = body.allow_external_ai
    audit(db, user.id, "external_ai", allowed=body.allow_external_ai)
    await db.commit()
    return {"allow_external_ai": user.allow_external_ai}


@app.delete("/v1/me/devices/{device_id}", status_code=204)
async def revoke_device(device_id: uuid.UUID, me: Me, db: DB):
    await db.execute(delete(Device).where(Device.id == device_id, Device.user_id == me.user_id))
    audit(db, me.user_id, "device_revoked")
    await db.commit()
    return Response(status_code=204)


class ChangePassword(BaseModel):
    password: str = Field(max_length=200)
    new_password: str = Field(min_length=MIN_PASSWORD, max_length=200)


@app.post("/v1/me/password", status_code=204)
async def change_password(body: ChangePassword, me: Me, db: DB):
    limiter.check(f"password:{me.user_id}", 8, 600)
    user = await load_user(db, me)
    if not verify_password(body.password, user.password_hash):
        audit(db, user.id, "password_change_failed")
        await db.commit()
        raise error(403, "bad_credentials", "The present password is not right.")
    user.password_hash = hash_password(body.new_password)
    # Whoever knew the old password must not stay in. This phone goes on without a new sign-in.
    await db.execute(delete(Device).where(Device.user_id == user.id, Device.id != me.device_id))
    audit(db, user.id, "password_changed")
    await db.commit()
    return Response(status_code=204)


class DeleteAccount(BaseModel):
    password: str = Field(max_length=200)


@app.post("/v1/me/delete", status_code=204)
async def delete_account(body: DeleteAccount, me: Me, db: DB):
    limiter.check(f"delete:{me.user_id}", 8, 600)
    user = await load_user(db, me)
    if not verify_password(body.password, user.password_hash):
        raise error(403, "bad_credentials", "The password is not right.")
    await db.execute(delete(User).where(User.id == user.id))  # every owned row cascades
    audit(db, None, "account_deleted")
    await db.commit()
    storage.delete_user(me.user_id)
    return Response(status_code=204)


@app.get("/v1/me/export")
async def export(me: Me, db: DB):
    limiter.check(f"export:{me.user_id}", 10, 3600)
    user = await load_user(db, me)
    buf = tempfile.SpooledTemporaryFile(max_size=32 * 1024 * 1024)  # noqa: SIM115 - closed by the generator below
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("account.json", json.dumps({"email": user.email, "created_at": user.created_at.isoformat()}))
        for kind, model in SYNCED.items():
            rows = (await db.execute(select(model).where(model.user_id == user.id, model.deleted.is_(False)).order_by(model.seq))).scalars()
            data = [{"id": r["id"], **{k: v for k, v in r["fields"].items() if k != "embedding"}} for r in (sync.serialize(kind, x) for x in rows)]
            z.writestr(f"{kind}.json", json.dumps(data, ensure_ascii=False, indent=1))
        for a in (await db.execute(select(Attachment).where(Attachment.user_id == user.id, Attachment.deleted.is_(False)))).scalars():
            if (data := storage.get(user.id, a.id)) is not None:
                safe = "".join(c if c.isalnum() or c in "-_. " else "_" for c in a.name)[-80:].strip(". ") or "file"
                z.writestr(f"files/{a.id}-{safe}", data)
    audit(db, user.id, "export")
    await db.commit()
    buf.seek(0)

    def stream():
        with buf:
            while part := buf.read(1 << 18):
                yield part
    return StreamingResponse(stream(), media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="orivyn-export.zip"'})


# --- sync -----------------------------------------------------------------

class SyncRequest(BaseModel):
    cursor: int = Field(default=0, ge=0)
    ops: list[sync.Op] = Field(default_factory=list, max_length=200)
    limit: int = Field(default=300, ge=1, le=500)


class KeyedSyncRequest(SyncRequest):
    ids: str | None = Field(default=None, max_length=64)  # `ids.mark` of the phone's keys


class IdKeys(BaseModel):
    keys: list[Annotated[str, StringConstraints(pattern="^[0-9a-f]{64}$")]] = Field(default_factory=list, max_length=20)


@app.post("/v1/me/ids")
async def id_keys(body: IdKeys, me: Me, db: DB):
    """Tells a phone the keys of the account, and learns those the phone has. The first phone that asks brings the change about."""
    limiter.check(f"ids:{me.user_id}", 60, 600)
    user = await sync.lock_user(db, me.user_id)
    known = ids.keys_of(user)
    keys = list(dict.fromkeys([*known, *body.keys])) or [ids.first_key(user)]
    if len(keys) > 20:
        raise error(409, "too_many_keys", "Too many different accounts were joined in this one.")
    if keys != known:
        if user.id_keys and not known:
            audit(db, user.id, "id_keys_replaced")  # ORIVYN_SECRET has changed
        audit(db, user.id, "ids_sealed", changed=await ids.use(db, user, keys), keys=len(keys))
        await db.commit()
    return {"keys": keys}


def _open_ids(op: sync.Op) -> bool:
    cited = op.fields.get("citations")
    return any(ids.is_open(i) for i in (op.id, op.fields.get("entity_id"), op.fields.get("series_id"),
                                        *(c.get("id") for c in (cited if isinstance(cited, list) else []) if isinstance(c, dict))))


@app.post("/v1/sync")
async def sync_older(body: SyncRequest, me: Me, db: DB) -> dict[str, Any]:
    """For apps that calculate ids without a key. They would add every such record a second time, so this ends when the ids are sealed."""
    if (await sync.lock_user(db, me.user_id)).id_keys:
        raise error(426, "update_app", "Update ORIVYN on this phone to go on syncing. Everything on it is kept, and is sent after the update.")
    return await _sync(body, me, db)


@app.post("/v2/sync")
async def sync_keyed(body: KeyedSyncRequest, me: Me, db: DB) -> dict[str, Any]:
    keys = ids.keys_of(await sync.lock_user(db, me.user_id))
    if not keys or body.ids != ids.mark(keys) or any(_open_ids(op) for op in body.ops):
        raise error(409, "ids", "This phone and the hub do not have the same keys yet.")
    return await _sync(body, me, db)


async def _sync(body: SyncRequest, me: Principal, db: AsyncSession) -> dict[str, Any]:
    limiter.check(f"sync:{me.user_id}", 600, 60)
    results = []
    if body.ops:
        user = await sync.lock_user(db, me.user_id)
        for op in body.ops:
            results.append(await sync.apply(db, user, op))
    device = await db.get(Device, me.device_id)
    if device:
        device.last_seen_at = datetime.now(UTC)
    await db.execute(delete(SyncOp).where(SyncOp.user_id == me.user_id, SyncOp.created_at < datetime.now(UTC) - timedelta(days=30)))
    changes, cursor, more = await sync.pull(db, me.user_id, body.cursor, body.limit)  # before the lock goes: the ids may be sealed right after it
    await sync.commit(db)
    return {"results": results, "changes": changes, "cursor": cursor, "more": more, "server_time": sync.now_ms()}


# --- files ----------------------------------------------------------------

async def _own_attachment(db: AsyncSession, me: Principal, attachment_id: uuid.UUID) -> Attachment:
    a = await db.get(Attachment, attachment_id)
    if a is None or a.user_id != me.user_id or a.deleted:
        raise error(404, "not_found", "That file does not exist.")
    return a


@app.put("/v1/attachments/{attachment_id}/content")
async def upload(attachment_id: uuid.UUID, request: Request, me: Me, db: DB):
    limiter.check(f"upload:{me.user_id}", 120, 60)
    a = await _own_attachment(db, me, attachment_id)
    limit = settings().max_upload_mb * 1024 * 1024
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > limit:
            raise error(413, "too_large", f"Files can be up to {settings().max_upload_mb} MB.")
    data = bytes(data)
    digest = hashlib.sha256(data).hexdigest()
    if digest != a.sha256:
        raise error(409, "checksum_mismatch", "The file did not arrive whole. Try again.")
    try:
        mime, _ = sniff(data, a.name)
    except Unsupported as e:
        raise error(415, "unsupported_file", str(e)) from None
    storage.put(me.user_id, a.id, data)
    user = await sync.lock_user(db, me.user_id)
    await db.refresh(a)
    if a.deleted:
        storage.delete(me.user_id, a.id)
        raise error(404, "not_found", "That file does not exist.")
    sync.write_fields(user, a, {"mime": mime, "size": len(data), "uploaded": True}, sync.hub_stamp(max(a.clock.values(), default="")))
    await db.commit()
    return {"mime": mime, "size": len(data), "sha256": digest}


@app.get("/v1/attachments/{attachment_id}/content")
async def download(attachment_id: uuid.UUID, me: Me, db: DB):
    a = await _own_attachment(db, me, attachment_id)
    if (data := storage.get(me.user_id, a.id)) is None:
        if a.uploaded:  # an older hub believed a phone that meant another hub; now the phone that has the file sends it
            user = await sync.lock_user(db, me.user_id)
            await db.refresh(a)
            if storage.get(me.user_id, a.id) is None:  # it may have come in just now
                sync.write_fields(user, a, {"uploaded": None}, sync.hub_stamp(max(a.clock.values(), default="")))
            await db.commit()
        raise error(404, "not_uploaded", "That file is not on the hub yet.")
    # Always a download, never rendered: a stored HTML file must not run in the hub's origin.
    return Response(data, media_type="application/octet-stream", headers={"Content-Disposition": "attachment"})


# --- processing -----------------------------------------------------------

@app.post("/v1/items/{item_id}/process", status_code=202)
async def process(item_id: uuid.UUID, me: Me, db: DB):
    limiter.check(f"process:{me.user_id}", 120, 60)
    item = await db.get(Item, item_id)
    if item is None or item.user_id != me.user_id or item.deleted:
        raise error(404, "not_found", "That item does not exist.")
    missing = (await db.execute(select(func.count()).select_from(Attachment).where(
        Attachment.item_id == item.id, Attachment.deleted.is_(False), Attachment.uploaded.is_not(True)))).scalar_one()
    if missing:
        raise error(409, "not_uploaded", "Upload the files first.")
    # The partial unique index makes this idempotent while a job is active.
    await db.execute(insert(Job).values(id=uuid.uuid4(), user_id=me.user_id, item_id=item.id).on_conflict_do_nothing())
    user = await sync.lock_user(db, me.user_id)
    await db.refresh(item)
    if item.status != "processing":
        sync.write_fields(user, item, {"status": "processing", "error": None}, sync.hub_stamp(max(item.clock.values(), default="")))
    await db.commit()
    return {"status": "processing"}


@app.get("/v1/jobs")
async def jobs(me: Me, db: DB):
    rows = (await db.execute(select(Job).where(Job.user_id == me.user_id).order_by(Job.created_at.desc()).limit(50))).scalars()
    return [{"id": j.id, "kind": j.kind, "item_id": j.item_id, "status": j.status, "attempts": j.attempts, "error": j.error, "metrics": j.metrics,
             "created_at": j.created_at, "finished_at": j.finished_at} for j in rows]


# --- AI -------------------------------------------------------------------

@app.get("/v1/ai/status")
async def ai_status(me: Me, db: DB):
    """Tells the app exactly where text would go, so it can tell the user."""
    from urllib.parse import urlparse
    s, user = settings(), await load_user(db, me)

    def place(url):
        return {"location": "external" if s.is_external(url) else "hub", "host": urlparse(url).hostname if url else None}
    return {"llm": {"available": await ai.reachable(s.llm_url), "model": s.llm_model, **place(s.llm_url)},
            "embed": {"available": await ai.reachable(s.embed_url), "model": s.embed_model, **place(s.embed_url)},
            "speech": {"available": bool(s.whisper_model and s.whisper_model.exists()), "model": s.whisper_model.stem if s.whisper_model else None, "location": "hub"},
            "allow_external_ai": user.allow_external_ai}


async def _guard_external(db: AsyncSession, me: Principal, url: str | None):
    if settings().is_external(url) and not (await load_user(db, me)).allow_external_ai:
        raise error(403, "external_ai_blocked", "This hub uses an outside AI provider. Allow it in Privacy settings first.")


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(max_length=40_000)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=40)
    max_tokens: int = Field(default=500, ge=1, le=2000)
    schema_: dict | None = Field(default=None, alias="schema")


@app.post("/v1/ai/chat")
async def ai_chat(body: ChatRequest, me: Me, db: DB):
    limiter.check(f"chat:{me.user_id}", 90, 60)  # one question can take two calls: the answer, and the check on it
    await _guard_external(db, me, settings().llm_url)
    messages = [m.model_dump() for m in body.messages]
    if body.schema_:
        try:
            content, usage = await ai.chat(messages, body.schema_, body.max_tokens)
        except ai.AIUnavailable:
            raise error(503, "ai_unavailable", "The language model is not running on the hub.") from None
        return {"content": content, "usage": usage}

    async def events():
        try:
            async for e in ai.chat_stream(messages, body.max_tokens):
                yield f"data: {json.dumps(e)}\n\n"
            yield "data: {\"done\": true}\n\n"
        except ai.AIUnavailable:
            yield 'data: {"error": "ai_unavailable"}\n\n'
    return StreamingResponse(events(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"})


_speech = asyncio.Lock()


@lru_cache(maxsize=4)  # the usual one, Hindi, Telugu, and one chosen for requests
def _whisper(path: str):
    return load_whisper(path)


def _words(raw: bytes, lang: str | None) -> dict:
    import numpy as np
    audio = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768
    # Whisper invents text on silence, and needs at least a second.
    if len(audio) < 4800 or float(np.sqrt(np.mean(audio**2))) < 1e-3:
        return {"text": "", "lang": lang}
    if len(audio) < 1.2 * 16000:
        audio = np.pad(audio, (0, int(1.2 * 16000) - len(audio)))
    found, lang = transcribe(audio, settings().whisper_model, lambda p: _whisper(str(p)), lang, hint=True)
    return {"text": " ".join(s["text"] for s in found), "lang": lang}


@app.post("/v1/ai/speech")
async def ai_speech(request: Request, me: Me, lang: Literal["en", "hi", "te"] | None = None):
    """One spoken request as 16-bit mono sound at 16 kHz. Neither the sound nor the words are stored or logged."""
    limiter.check(f"speech:{me.user_id}", 60, 60)
    model = settings().whisper_model
    if not (model and model.exists()):
        raise error(503, "ai_unavailable", "No speech model is installed on this hub.")
    raw = bytearray()
    async for part in request.stream():
        raw += part
        if len(raw) > MAX_SPEECH:
            raise error(413, "too_large", "This is too long for a spoken request.")
    if len(raw) % 2:
        raise error(422, "invalid", "This is not 16-bit sound.")
    async with _speech:
        return await asyncio.to_thread(_words, bytes(raw), lang)


class EmbedRequest(BaseModel):
    texts: list[Annotated[str, StringConstraints(max_length=8000)]] = Field(min_length=1, max_length=64)
    query: bool = False


@app.post("/v1/ai/embed")
async def ai_embed(body: EmbedRequest, me: Me, db: DB):
    limiter.check(f"embed:{me.user_id}", 240, 60)
    await _guard_external(db, me, settings().embed_url)
    try:
        return {"model": settings().embed_model, "vectors": await ai.embed(body.texts, body.query)}
    except ai.AIUnavailable:
        raise error(503, "ai_unavailable", "The embedding model is not running on the hub.") from None
