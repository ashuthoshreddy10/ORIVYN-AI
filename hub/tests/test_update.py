"""The database changes themselves: one line of them, on an empty database, on one with data, and the way back."""
import asyncio
import json
import os
import subprocess
import sys
import uuid

import asyncpg
import pytest
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from orivyn import ids
from orivyn.models import SYNCED, Base, User

from .conftest import ADMIN
from .test_ids import calculated


@pytest.fixture
async def base():
    """An empty database of its own, and a way to run alembic on it."""
    name = f"orivyn_update_{uuid.uuid4().hex[:10]}"
    admin = await asyncpg.connect(ADMIN)
    await admin.execute(f"create database {name}")
    dsn = f"{ADMIN.rsplit('/', 1)[0]}/{name}"
    url = dsn.replace("postgresql://", "postgresql+asyncpg://")

    async def alembic(*args):
        return await asyncio.to_thread(subprocess.run, [sys.executable, "-m", "alembic", *args], env={**os.environ, "ORIVYN_DATABASE_URL": url}, capture_output=True, text=True)
    yield dsn, url, alembic
    await admin.execute(f"drop database {name} with (force)")
    await admin.close()


def test_there_is_one_line_of_changes():
    line = list(ScriptDirectory.from_config(Config("alembic.ini")).walk_revisions())
    assert [r.down_revision for r in line] == [*[r.revision for r in line[1:]], None]


async def test_an_empty_database_ends_up_as_the_models_say(base):
    _, url, alembic = base
    assert (r := await alembic("upgrade", "head")).returncode == 0, r.stderr
    engine = create_async_engine(url)
    async with engine.connect() as c:
        assert await c.run_sync(lambda s: compare_metadata(MigrationContext.configure(s, opts={"compare_type": True}), Base.metadata)) == []
    await engine.dispose()


async def put(c, table, **row):
    row = {"id": uuid.uuid4(), "seq": 1, "clock": {}, **row}
    await c.execute(f"insert into {table} ({', '.join(row)}) select {', '.join(row)} from json_populate_record(null::{table}, $1)", json.dumps(row, default=str))


async def fill(c, name):
    """An account as the version before 0003 stores it, with one of everything whose id is calculated."""
    u, n, talk = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    who, chunk, asked = calculated("entity", "person", name), calculated("chunk", n, 0), calculated("suggestion", n, "task", "call")
    task = calculated("accepted", asked)
    await c.execute("insert into users (id, email, password_hash, seq) values ($1, $2, '', 41)", u, f"{u}@example.com")
    await put(c, "items", id=n, user_id=u, title="Trip", deleted=False, created_at=0, kind="note", body="x", summary="", category="", status="ready")
    await put(c, "entities", id=who, user_id=u, name=name, type="person", deleted=False, created_at=0)
    await put(c, "mentions", id=calculated("mention", n, who), user_id=u, item_id=n, entity_id=who, deleted=False, created_at=0, origin="llm")
    await put(c, "facts", id=calculated("fact", n, "4711"), user_id=u, item_id=n, label="Door", value="4711", deleted=False, created_at=0, vtype="text", quote="", origin="llm", state="unverified")
    await put(c, "facts", id=calculated("fact", n, "8052"), user_id=u, item_id=n, label="", value="", deleted=True, created_at=0, vtype="text", quote="", origin="llm", state="unverified")
    await put(c, "suggestions", id=asked, user_id=u, item_id=n, type="task", deleted=False, created_at=0, quote="", origin="llm", state="accepted")
    await put(c, "chunks", id=chunk, user_id=u, item_id=n, ord=0, text="passage", deleted=False, created_at=0, source="text")
    for i, s in (task, None), (calculated("task", task, "2027-01-12"), task):
        await put(c, "tasks", id=i, user_id=u, item_id=n, title="Call", series_id=s, deleted=False, created_at=0, notes="", priority=0)
    await put(c, "conversations", id=talk, user_id=u, title="T", deleted=False, created_at=0)
    await put(c, "messages", user_id=u, conversation_id=talk, role="assistant", content="Said", citations=[{"n": 1, "kind": "chunk", "id": chunk, "item_id": str(n)}], deleted=False, created_at=0)
    return u


async def content(c):
    return {k: [dict(r) for r in await c.fetch(f"select * from {m.__tablename__} order by user_id, id")] for k, m in SYNCED.items()}


async def test_a_database_with_data_keeps_every_record_and_every_reference(base):
    dsn, url, alembic = base
    assert (await alembic("upgrade", "0002")).returncode == 0
    c = await asyncpg.connect(dsn)
    users = [await fill(c, "zebediah"), await fill(c, "ruth")]
    before = await content(c)
    assert (r := await alembic("upgrade", "head")).returncode == 0, r.stderr
    assert await content(c) == before  # the update of the hub changes no record
    assert [r[0] for r in await c.fetch("select sync_seq from users")] == [41, 41]
    # Before the ids are sealed there is a way back, and forward again.
    assert (await alembic("downgrade", "0002")).returncode == 0
    assert await content(c) == before and [r[0] for r in await c.fetch("select seq from users")] == [41, 41]
    assert (await alembic("upgrade", "head")).returncode == 0

    # The second account now has the name of the first as well, which 0003 allows. Then both are sealed.
    twin = calculated("entity", "person", "zebediah")
    await put(c, "entities", id=twin, user_id=users[1], name="zebediah", type="person", deleted=False, created_at=0)
    before, engine, to = await content(c), create_async_engine(url), {}
    for u in users:
        async with AsyncSession(engine) as db:
            user = (await db.execute(select(User).where(User.id == u))).scalar_one()
            to[u] = ids.first_key(user)
            await ids.use(db, user, [to[u]])
            await db.commit()
    await engine.dispose()

    def new(r, i):
        return type(i)(str(ids.sealed(to[r["user_id"]], i))) if ids.is_open(i) else i
    for rows in before.values():
        for r in rows:
            r.update({k: new(r, r[k]) for k in ("id", "entity_id", "series_id") if k in r})
            if r.get("citations"):
                r["citations"] = json.loads(r["citations"])
                for x in r["citations"]:
                    x["id"] = new(r, x["id"])
    after = await content(c)
    for r in after["message"]:
        r["citations"] = json.loads(r["citations"])
    for k in SYNCED:
        assert sorted(after[k], key=str) == sorted(before[k], key=str)
    assert sum(map(len, after.values())) == 23
    for sql in ("select count(*) from mentions m left join entities e on (e.id, e.user_id) = (m.entity_id, m.user_id) where e.id is null",
                "select count(*) from tasks t left join tasks s on s.id::text = t.series_id::text where t.series_id is not null and s.id is null",
                "select count(*) from messages m left join chunks k on k.id::text = m.citations->0->>'id' where k.id is null"):
        assert await c.fetchval(sql) == 0

    # From here on the only way back is a backup.
    r = await alembic("downgrade", "0002")
    assert r.returncode != 0 and "sealed ids" in r.stderr
    assert await c.fetchval("select version_num from alembic_version") == "0004" and (await content(c))["fact"] == after["fact"]
    await c.close()


async def test_an_older_hub_can_read_no_phone_and_no_account(base):
    """Its server reads the one for every request with a sign-in, its worker the other. It would take open ids again, next to the sealed ones."""
    dsn, _, alembic = base
    await alembic("upgrade", "head")
    c = await asyncpg.connect(dsn)
    for sql in "select id, user_id, name, created_at, last_seen_at from devices", "select id, email, password_hash, seq from users":
        with pytest.raises(asyncpg.UndefinedColumnError):
            await c.fetch(sql)
    await c.close()
