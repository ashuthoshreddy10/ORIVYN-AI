"""Field-level last-writer-wins sync.

Every op carries one hybrid logical clock stamp for the fields it changes. A
field is replaced only by a higher stamp, so replaying or reordering ops always
converges to the same row. Two exceptions protect the user:

* Deletion is final, in whatever order things arrive and whatever the clocks
  say. It scrubs the content at once, and nothing that belongs to a deleted row
  is taken any more. What stays is the id and the time, for as long as the
  account exists: a phone may have been away for any length of time. A text
  written after the deletion, by someone who did not know, stays on the phone it
  was written on (`applyRemote` in app/core/repo.ts).
* When concurrent edits collide on the `body` of an item that is not deleted,
  the losing text is kept as a separate "conflicted copy" item.
"""
import re
import time
import uuid
from typing import Any

from pydantic import BaseModel, Field
from sqlalchemy import BigInteger, Boolean, Float, Integer, String, and_, func, or_, select, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from . import storage
from .db import session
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


async def _find(db: AsyncSession, user: User, kind: str, row_id: uuid.UUID):
    """A name is looked up in this account only: another one may have it with the same id. Any other row may turn out to be another account's."""
    return await db.get(SYNCED[kind], {"id": row_id, "user_id": user.id} if kind == "entity" else row_id)


def _touch(user: User, row) -> None:
    user.seq += 1
    row.seq = user.seq


def _quotes(item_id: Any):
    """An answer that was made from this item, and so repeats its words. One that only names an accepted task does not."""
    return or_(*(SYNCED["message"].citations.contains(func.jsonb_build_array(func.jsonb_build_object("kind", k, "item_id", item_id))) for k in ("item", "chunk")))


async def tombstone(db: AsyncSession, user: User, kind: str, row, clock: str) -> None:
    for child in CHILDREN.get(kind, []):
        model = SYNCED[child]
        fk = next(f for f, parent in PARENTS.items() if parent == kind)
        rows = (await db.execute(select(model).where(
            getattr(model, fk) == row.id, model.user_id == user.id, model.deleted.is_(False)))).scalars().all()
        for r in rows:
            await tombstone(db, user, child, r, clock)
    if kind == "item":
        message = SYNCED["message"]
        for r in (await db.execute(select(message).where(message.user_id == user.id, message.deleted.is_(False), _quotes(str(row.id))))).scalars().all():
            await tombstone(db, user, "message", r, clock)
    for name, col in fields_of(kind).items():
        if name not in PARENTS:
            setattr(row, name, _empty(col))
    row.deleted = True
    row.clock = {"deleted": clock}
    _touch(user, row)
    if kind == "attachment":
        db.info.setdefault("files_to_delete", []).append((user.id, row.id))
    if kind == "mention":
        await _forget_name(db, user, row.entity_id)


async def _forget_name(db: AsyncSession, user: User, entity_id: Any) -> None:
    """Empties a name that no note mentions any more. It is not marked as deleted: a later note may have it again. Without a clock it tells
    the phones to do the same, unless they have such a note, and the next phone that sends the name fills it. Older apps pass over it."""
    row, mention = await _find(db, user, "entity", entity_id) if entity_id else None, SYNCED["mention"]
    if row is None or row.deleted or not row.clock:
        return
    if (await db.execute(select(mention.id).where(mention.user_id == user.id, mention.entity_id == row.id, mention.deleted.is_(False)).limit(1))).first():
        return
    for name, col in fields_of("entity").items():
        setattr(row, name, _empty(col))
    row.clock = {}
    _touch(user, row)


async def _belongs_to_deleted(db: AsyncSession, user: User, kind: str, values: dict[str, Any]) -> bool:
    parents = [(parent, values.get(name)) for name, parent in PARENTS.items() if kind in CHILDREN[parent]]
    if kind == "message":
        parents += [("item", c.get("item_id")) for c in values.get("citations") or [] if isinstance(c, dict) and c.get("kind") in ("item", "chunk")]
    for parent, pid in parents:
        model = SYNCED[parent]
        try:
            pid = uuid.UUID(str(pid))
        except ValueError:
            continue
        if (await db.execute(select(model.id).where(model.id == pid, model.user_id == user.id, model.deleted))).first():
            return True
    return False


async def sweep() -> int:
    """Until 31 December 2026 the hub took what belonged to a deleted row. That is deleted now, and the phones hear of it."""
    left: dict[uuid.UUID, list[tuple[str, uuid.UUID]]] = {}
    async with session() as db:
        for parent, children in CHILDREN.items():
            up, fk = SYNCED[parent], next(f for f, p in PARENTS.items() if p == parent)
            for child in children:
                model = SYNCED[child]
                for user_id, row_id in (await db.execute(select(model.user_id, model.id).join(up, and_(up.id == getattr(model, fk), up.user_id == model.user_id)).where(up.deleted, model.deleted.is_(False)))).all():
                    left.setdefault(user_id, []).append((child, row_id))
        for user_id, row_id in (await db.execute(text("""
                select distinct m.user_id, m.id from messages m
                cross join lateral jsonb_array_elements(case jsonb_typeof(m.citations) when 'array' then m.citations else '[]' end) c
                join items i on i.user_id = m.user_id and i.id::text = c->>'item_id'
                where i.deleted and not m.deleted and c->>'kind' in ('item', 'chunk')"""))).all():
            left.setdefault(user_id, []).append(("message", row_id))
        # Only a name that was mentioned: a phone that is sending its notes sends the names first.
        entity, mention = SYNCED["entity"], SYNCED["mention"]
        of = select(mention.id).where(mention.user_id == entity.user_id, mention.entity_id == entity.id)
        for user_id, row_id in (await db.execute(select(entity.user_id, entity.id).where(
                entity.deleted.is_(False), entity.name != "", of.where(mention.deleted).exists(), ~of.where(mention.deleted.is_(False)).exists()))).all():
            left.setdefault(user_id, []).append(("entity", row_id))
    n = 0
    for user_id, rows in left.items():
        async with session() as db:
            user = await lock_user(db, user_id)
            for kind, row_id in rows:
                row = await _find(db, user, kind, row_id)
                if kind == "entity":
                    await _forget_name(db, user, row_id)
                    n += 1
                elif row and not row.deleted:
                    await tombstone(db, user, kind, row, hub_stamp(max(row.clock.values(), default="")))
                    n += 1
            await commit(db)
    return n


async def commit(db: AsyncSession) -> None:
    """Commit, then remove files whose rows are now durably gone."""
    await db.commit()
    for user_id, att_id in db.info.pop("files_to_delete", []):
        storage.delete(user_id, att_id)


def write_fields(user: User, row, values: dict[str, Any], clock: str) -> list[str]:
    """Applies the fields whose stamp wins. Returns the names that lost. A deleted row takes none."""
    if row.deleted:
        return list(values)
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


async def _keep_copy(db: AsyncSession, user: User, item_id: uuid.UUID, title: str, body: str, clock: str) -> None:
    copy_id = uuid.uuid5(item_id, clock)  # one copy for one edit, however often and in whatever order it arrives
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
            p = await _find(db, user, parent, pid)
            if p is None or p.user_id != user.id:
                raise Invalid(f"missing {parent}")
    if not op.deleted and await _belongs_to_deleted(db, user, op.kind, values):
        if op.kind == "mention":  # the name came just before it
            await _forget_name(db, user, values.get("entity_id"))
        return {"status": "conflict", "reason": "deleted"}  # not "rejected": there is nothing for the person to put right

    row = await _find(db, user, op.kind, op.id)
    if row is not None and row.user_id != user.id:
        raise Invalid("not found")
    if op.kind == "entity" and values.get("name") == "":  # a phone has let go of the name
        await _forget_name(db, user, op.id)
        return {"status": "applied"}

    if row is None:
        if op.deleted and not values:
            # Kept, so that it also holds when a phone that still has the record comes later. What is part of something else goes with that.
            if all(col.nullable for name, col in fields_of(op.kind).items() if name in PARENTS):
                row = model(id=op.id, user_id=user.id, clock={"deleted": clock}, seq=0, deleted=True)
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
        return {"status": "applied" if op.deleted else "conflict", "reason": "deleted"}

    if op.deleted:
        await tombstone(db, user, op.kind, row, clock)
        return {"status": "applied"}

    conflict = False
    if op.kind == "item" and "body" in values:
        current = row.clock.get("body", "")
        if op.base_body is not None and current not in ("", op.base_body, clock) and row.body != values["body"]:
            conflict = True
            loser = row.body if clock > current else values["body"]
            await _keep_copy(db, user, op.id, row.title, loser, clock)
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
