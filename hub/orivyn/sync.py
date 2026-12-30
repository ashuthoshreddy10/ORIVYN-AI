"""Field-level last-writer-wins sync.

Every op carries one hybrid logical clock stamp for the fields it changes. A
field is replaced only by a higher stamp, so replaying or reordering ops always
converges to the same row. Two exceptions protect the user:

* Deletion is final, in whatever order things arrive. It scrubs the content at
  once and later edits cannot resurrect half a row.
* When concurrent edits collide on an item's `body` (or edit a deleted item),
  the losing text is kept as a separate "conflicted copy" item.
"""
import re
import time
import uuid
from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy import BigInteger, Boolean, Float, Integer, String, select
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from . import storage
from .models import CHILDREN, PARENTS, SYNCED, SyncOp, User, fields_of

HLC = re.compile(r"^\d{13}-\d{4}-[0-9a-z]{1,12}$")
MAX_DRIFT_MS = 24 * 3600 * 1000
MAX_TEXT = 2_000_000


class Op(BaseModel):
    op_id: uuid.UUID
    kind: str
    id: uuid.UUID
    clock: str
    fields: dict[str, Any] = Field(default_factory=dict)
    deleted: bool = False
    # Stamp of the body text this edit started from; lets the hub spot concurrent edits.
    base_body: str | None = None


class Invalid(Exception):
    pass


def now_ms() -> int:
    return time.time_ns() // 1_000_000


def hub_stamp(after: str = "") -> str:
    ms = now_ms()
    if after:
        prev_ms, prev_n = int(after[:13]), int(after[14:18])
        if prev_ms >= ms:
            ms, n = (prev_ms, prev_n + 1) if prev_n < 9999 else (prev_ms + 1, 0)
            return f"{ms:013d}-{n:04d}-hub"
    return f"{ms:013d}-0000-hub"


UNSOUND = re.compile("[\ud800-\udfff\x00]")


def sound(value: Any) -> Any:
    """Half an emoji, which phones that cut a text used to send, and NUL cannot be stored. Everything around them is kept."""
    if isinstance(value, str):
        return UNSOUND.sub("\ufffd", value)
    if isinstance(value, list):
        return [sound(v) for v in value]
    return {sound(k): sound(v) for k, v in value.items()} if isinstance(value, dict) else value


def coerce(kind: str, name: str, value: Any) -> Any:
    col = fields_of(kind).get(name)
    if col is None:
        raise Invalid(f"unknown field {name}")
    if value is None:
        if not col.nullable:
            raise Invalid(f"{name} is required")
        return None
    t = col.type
    if isinstance(t, UUID):
        try:
            return uuid.UUID(str(value))
        except ValueError:
            raise Invalid(f"{name} must be an id") from None
    if isinstance(t, Boolean):
        ok = isinstance(value, bool)
    elif isinstance(t, (Integer, BigInteger)):
        ok = isinstance(value, int) and not isinstance(value, bool) and abs(value) < (2**63 if isinstance(t, BigInteger) else 2**31)
    elif isinstance(t, Float):
        ok = isinstance(value, (int, float)) and not isinstance(value, bool) and value == value and abs(value) != float("inf")
    elif isinstance(t, JSONB):
        ok = isinstance(value, (dict, list)) and len(str(value)) < MAX_TEXT
    elif isinstance(t, String):  # Text is a String
        ok = isinstance(value, str) and "\x00" not in value and len(value) <= (t.length or MAX_TEXT)
    else:
        ok = False
    if not ok:
        raise Invalid(f"{name} has an invalid value")
    return sound(value)


def _empty(col) -> Any:
    if col.nullable:
        return None
    default = str(col.server_default.arg) if col.server_default is not None else ""
    if isinstance(col.type, Boolean):
        return False
    if isinstance(col.type, (Integer, BigInteger, Float)):
        return 0
    return default if col.name in ("kind", "type", "state", "status", "origin", "vtype", "mime", "source", "period", "role", "currency") else ""


async def lock_user(db: AsyncSession, user_id: uuid.UUID) -> User:
    """Serialises writes per user, so `seq` is handed out in commit order and pulls never skip a row."""
    return (await db.execute(select(User).where(User.id == user_id).with_for_update())).scalar_one()


def _touch(user: User, row) -> None:
    user.seq += 1
    row.seq = user.seq


async def tombstone(db: AsyncSession, user: User, kind: str, row, clock: str) -> None:
    for child in CHILDREN.get(kind, []):
        model = SYNCED[child]
        fk = next(f for f, parent in PARENTS.items() if parent == kind)
        rows = (await db.execute(select(model).where(
            getattr(model, fk) == row.id, model.user_id == user.id, model.deleted.is_(False)))).scalars().all()
        for r in rows:
            await tombstone(db, user, child, r, clock)
    for name, col in fields_of(kind).items():
        if name not in PARENTS and name != "created_at":
            setattr(row, name, _empty(col))
    row.deleted = True
    row.clock = {**row.clock, "deleted": clock}
    _touch(user, row)
    if kind == "attachment":
        db.info.setdefault("files_to_delete", []).append((user.id, row.id))


async def commit(db: AsyncSession) -> None:
    """Commit, then remove files whose rows are now durably gone."""
    await db.commit()
    for user_id, att_id in db.info.pop("files_to_delete", []):
        storage.delete(user_id, att_id)


def write_fields(user: User, row, values: dict[str, Any], clock: str) -> list[str]:
    """Applies the fields whose stamp wins. Returns the names that lost."""
    lost, clocks = [], dict(row.clock or {})
    for name, value in values.items():
        if clock > clocks.get(name, ""):
            setattr(row, name, value)
            clocks[name] = clock
        elif clock != clocks.get(name):
            lost.append(name)
    row.clock = clocks
    _touch(user, row)
    return lost


async def _keep_copy(db: AsyncSession, user: User, seed: uuid.UUID, title: str, body: str, clock: str) -> None:
    copy_id = uuid.uuid5(seed, "conflict")
    if not body.strip() or await db.get(SYNCED["item"], copy_id):
        return
    values = {"kind": "note", "title": (title[:270] or "Note") + " (conflicted copy)", "body": body, "status": "ready", "created_at": now_ms()}
    row = SYNCED["item"](id=copy_id, user_id=user.id, clock={}, seq=0)
    write_fields(user, row, values, clock)
    db.add(row)


async def apply(db: AsyncSession, user: User, op: Op) -> dict:
    if (done := await db.get(SyncOp, (user.id, op.op_id))) is not None:
        return done.result
    files = list(db.info.get("files_to_delete", []))
    try:
        async with db.begin_nested():  # one that cannot be stored is undone alone; the others in the batch stay
            result = await _apply(db, user, op)
    except (Invalid, DataError, IntegrityError) as e:  # any other error, such as a lost connection, is not the op's fault: the phone sends it again
        result = {"status": "rejected", "reason": sound(str(e)) if isinstance(e, Invalid) else "could not be stored"}
        db.info["files_to_delete"] = files
        await db.refresh(user)
    result = {"op_id": str(op.op_id), **result}
    db.add(SyncOp(user_id=user.id, op_id=op.op_id, result=result))
    await db.flush()
    return result


async def _apply(db: AsyncSession, user: User, op: Op) -> dict:
    model = SYNCED.get(op.kind)
    if model is None:
        raise Invalid("unknown kind")
    if not HLC.match(op.clock):
        raise Invalid("bad clock")
    clock = op.clock
    if int(clock[:13]) > now_ms() + MAX_DRIFT_MS:  # a wrong device clock must not win for ever
        clock = f"{now_ms():013d}{clock[13:]}"
    values = {k: coerce(op.kind, k, v) for k, v in op.fields.items()}
    values.pop("uploaded", None)  # only the upload itself says so: a phone may mean an earlier hub
    for name, parent in PARENTS.items():
        if (pid := values.get(name)) is not None:
            p = await db.get(SYNCED[parent], pid)
            if p is None or p.user_id != user.id:
                raise Invalid(f"missing {parent}")

    row = await db.get(model, op.id)
    if row is not None and row.user_id != user.id:
        raise Invalid("not found")

    if row is None:
        if op.deleted and not values:
            # Kept, so that it also holds when a phone that still has the record comes later. What is part of something else goes with that.
            if all(col.nullable for name, col in fields_of(op.kind).items() if name in PARENTS):
                seen = {"body": op.base_body} if op.base_body and HLC.match(op.base_body) else {}
                row = model(id=op.id, user_id=user.id, clock={**seen, "deleted": clock}, seq=0, deleted=True)
                _touch(user, row)
                db.add(row)
                await db.flush()
            return {"status": "applied"}
        for name, col in fields_of(op.kind).items():
            if name not in values and not col.nullable and col.server_default is None:
                raise Invalid(f"{name} is required")
        row = model(id=op.id, user_id=user.id, clock={}, seq=0, deleted=False)
        write_fields(user, row, values, clock)
        db.add(row)
        await db.flush()
        if op.deleted:
            await tombstone(db, user, op.kind, row, clock)
        return {"status": "applied"}

    if row.deleted:
        # A phone that connects again sends all it has. The very text that was deleted must not come back; words the hub never saw are kept.
        if op.kind == "item" and not op.deleted and values.get("body") and (op.base_body is not None or clock > row.clock.get("body", "")):
            await _keep_copy(db, user, op.op_id, values.get("title") or "", values["body"], clock)
            return {"status": "conflict", "reason": "deleted elsewhere; your text was kept as a copy"}
        return {"status": "applied" if op.deleted else "conflict", "reason": "deleted"}

    if op.deleted:
        if op.kind == "item" and (written := row.clock.get("body", "")) > clock:  # on another device, after this deletion was made
            await _keep_copy(db, user, op.op_id, row.title, row.body, written)
        await tombstone(db, user, op.kind, row, clock)
        return {"status": "applied"}

    conflict = False
    if op.kind == "item" and "body" in values:
        current = row.clock.get("body", "")
        if op.base_body is not None and current not in ("", op.base_body, clock) and row.body != values["body"]:
            conflict = True
            loser = row.body if clock > current else values["body"]
            await _keep_copy(db, user, op.op_id, row.title, loser, clock)
    lost = write_fields(user, row, values, clock)
    if conflict:
        return {"status": "conflict", "reason": "edited on two devices; both versions were kept"}
    return {"status": "merged", "lost": lost} if lost else {"status": "applied"}


def serialize(kind: str, row) -> dict:
    out = {}
    for name in fields_of(kind):
        v = getattr(row, name)
        out[name] = str(v) if isinstance(v, uuid.UUID) else v
    return {"kind": kind, "id": str(row.id), "seq": row.seq, "deleted": row.deleted, "clock": row.clock, "fields": out}


async def pull(db: AsyncSession, user_id: uuid.UUID, cursor: int, limit: int) -> tuple[list[dict], int, bool]:
    rows: list[dict] = []
    for kind, model in SYNCED.items():
        found = (await db.execute(select(model).where(model.user_id == user_id, model.seq > cursor)
                                  .order_by(model.seq).limit(limit + 1))).scalars()
        rows += [serialize(kind, r) for r in found]
    rows.sort(key=lambda r: r["seq"])
    page = rows[:limit]
    return page, (page[-1]["seq"] if page else cursor), len(rows) > limit
