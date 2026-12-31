"""Ids that are calculated from words, sealed with a secret key of the account.

Two phones that read the same note must arrive at the same records, so the ids of those are calculated. A bare hash of the words could be
tested against guesses by anyone with a copy of the database. So the id that is stored is an HMAC of that hash. app/core/ids.ts does the same.

An account may have more than one key, after two accounts were joined on one phone or a key was lost. New ids are made with the first.
The keys are in the database only sealed, with a key that comes from ORIVYN_SECRET. That one is in `.env` and in no backup.
"""
import hashlib
import hmac
import json
import os
import uuid

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from .models import SYNCED, Task, User, fields_of
from .security import derive_key


def is_open(value: object) -> bool:
    """Calculated without a key. Only those have version 8; a sealed one looks like a random id."""
    return len(s := str(value)) == 36 and s[14] == "8"


def sealed(key: str, value: object) -> uuid.UUID:
    return uuid.UUID(bytes=hmac.digest(bytes.fromhex(key), str(value).encode(), "sha256")[:16], version=4)


def mark(keys: list[str]) -> str | None:
    """Says which keys somebody has without telling them."""
    return hashlib.sha256(",".join(keys).encode()).hexdigest()[:32] if keys else None


def keys_of(user: User) -> list[str]:
    """Empty if the account has none, and also if ORIVYN_SECRET is not the one they were sealed with. The phones have them too."""
    try:
        return json.loads(AESGCM(derive_key("ids")).decrypt(user.id_keys[:12], user.id_keys[12:], user.id.bytes)) if user.id_keys else []
    except InvalidTag:
        return []


def first_key(user: User) -> str:
    """Not random: a hub that is restored from a backup from before the change arrives at the same key again."""
    return derive_key(f"ids/{user.id}").hex()


async def use(db: AsyncSession, user: User, keys: list[str]) -> int:
    """Stores the keys and seals every id that is still open. The caller holds the account's lock. Returns how many ids changed."""
    nonce = os.urandom(12)
    user.id_keys = nonce + AESGCM(derive_key("ids")).encrypt(nonce, json.dumps(keys).encode(), user.id.bytes)
    n = 0
    for kind, model in SYNCED.items():
        old = [i for i in (await db.execute(select(model.id).where(model.user_id == user.id))).scalars() if is_open(i)]
        if not old:
            continue
        n += len(old)
        t, args = model.__tablename__, {"u": user.id, "old": old, "new": [sealed(keys[0], i) for i in old]}
        ids = "unnest(cast(:old as uuid[]), cast(:new as uuid[])) m(old, new)"
        if kind != "entity":
            await db.execute(text(f"update {t} t set id = m.new from {ids} where t.id = m.old and t.user_id = :u"), args)  # noqa: S608 - names of our own tables
            continue
        cols = ", ".join(f'"{c}"' for c in ("user_id", "seq", "clock", "deleted", *fields_of(kind)))  # mentions point here, so it is a copy, then the pointers, then the old row
        await db.execute(text(f"insert into {t} (id, {cols}) select m.new, {cols} from {t} t join {ids} on t.id = m.old where t.user_id = :u"), args)  # noqa: S608
        await db.execute(text(f"update mentions t set entity_id = m.new from {ids} where t.entity_id = m.old and t.user_id = :u"), args)  # noqa: S608
        await db.execute(text(f"delete from {t} where user_id = :u and id = any(cast(:old as uuid[]))"), args)  # noqa: S608
    for series in (await db.execute(select(Task.series_id).where(Task.user_id == user.id, Task.series_id.is_not(None)).distinct())).scalars().all():
        if is_open(series):
            await db.execute(update(Task).where(Task.user_id == user.id, Task.series_id == series).values(series_id=str(sealed(keys[0], series))))
    message = SYNCED["message"]
    for row_id, cited in (await db.execute(select(message.id, message.citations).where(message.user_id == user.id, message.citations.is_not(None)))).all():
        if isinstance(cited, list) and any(isinstance(c, dict) and is_open(c.get("id")) for c in cited):
            new = [{**c, "id": str(sealed(keys[0], c["id"]))} if isinstance(c, dict) and is_open(c.get("id")) else c for c in cited]
            await db.execute(update(message).where(message.id == row_id).values(citations=new))
    return n
