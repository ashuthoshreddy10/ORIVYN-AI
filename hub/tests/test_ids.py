"""Ids that are calculated from words cannot be tested against guesses by someone who has the database, and sealing them loses nothing."""
import asyncio
import hashlib
import json
import uuid

import pytest
from sqlalchemy import select, text, update

from orivyn import ids
from orivyn.config import settings
from orivyn.db import session
from orivyn.models import SYNCED, User

from .test_sync import note, stamp


def calculated(*parts):
    """`derivedId` in app/core/ids.ts, as every app before the change stores it."""
    b = bytearray(hashlib.sha256("\x01".join(map(str, parts)).encode()).digest()[:16])
    b[6], b[8] = b[6] & 0x0F | 0x80, b[8] & 0x3F | 0x80
    return str(uuid.UUID(bytes=bytes(b)))


async def everything(acc):
    """All rows of the account in every table, as text."""
    async with session() as db:
        tables = (await db.execute(text("select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'"))).scalars().all()
        rows = [r for t in tables for r in (await db.execute(text(f'select x::text from "{t}" x where user_id = :u'), {"u": uuid.UUID(acc.session["user_id"])})).scalars()]
        return "\n".join([*rows, *(await db.execute(text("select u::text from users u where id = :u"), {"u": uuid.UUID(acc.session["user_id"])})).scalars()])


async def seal(acc, *keys):
    r = await acc.req("POST", "/v1/me/ids", json={"keys": list(keys)})
    assert r.status_code == 200, r.text
    return r.json()["keys"]


async def keyed(acc, keys, *ops, cursor=0):
    return await acc.req("POST", "/v2/sync", json={"cursor": cursor, "ops": list(ops), "ids": ids.mark(keys)})


async def filled(acc, code="4711", name="zebediah"):
    """One of everything whose id an older app calculates, some of it deleted."""
    n, gone, talk = (str(uuid.uuid4()) for _ in range(3))
    who, fact, asked = calculated("entity", "person", name), calculated("fact", n, code), calculated("suggestion", n, "task", "call")
    task, chunk = calculated("accepted", asked), calculated("chunk", n, 0)
    r = await acc.sync(
        note(acc, n, stamp(1), title="Trip", body="x"), note(acc, gone, stamp(1), title="Gone", body="x"),
        acc.op("entity", who, stamp(1), name=name, type="person"),
        acc.op("mention", calculated("mention", n, who), stamp(1), item_id=n, entity_id=who),
        acc.op("mention", calculated("mention", gone, who), stamp(1), item_id=gone, entity_id=who),
        acc.op("fact", fact, stamp(1), item_id=n, label="Door", value=code), acc.op("fact", calculated("fact", gone, code), stamp(1), item_id=gone, label="Door", value=code),
        acc.op("suggestion", asked, stamp(1), item_id=n, type="task", payload={"title": "Call"}), acc.op("chunk", chunk, stamp(1), item_id=n, ord=0, text="passage"),
        acc.op("task", task, stamp(1), item_id=n, title="Call"), acc.op("task", calculated("task", task, "2027-01-12"), stamp(1), title="Call", series_id=task),
        acc.op("conversation", talk, stamp(1), title="T"),
        acc.op("message", None, stamp(1), conversation_id=talk, role="assistant", content="Said", citations=[{"n": 1, "kind": "chunk", "id": chunk, "item_id": n, "label": "Trip", "page": None, "t0": None, "quote": "q"}]))
    assert {x["status"] for x in r["results"]} == {"applied"}
    await acc.sync(acc.op("item", gone, stamp(5), deleted=True))
    return n, gone


def test_the_app_and_the_hub_seal_alike():  # app/tests/integrity.test.ts has the same line
    open_id = calculated("fact", "00000000-0000-4000-8000-000000000001", "4711")
    assert str(ids.sealed("00112233445566778899aabbccddeeff" * 2, open_id)) == "d04e67a7-d90e-40bf-b6f6-ee1494dc5145"
    assert ids.is_open(open_id) and not any(map(ids.is_open, (uuid.uuid4(), uuid.uuid5(uuid.uuid4(), "x"), ids.sealed("00" * 32, open_id), None, "x")))


async def test_every_id_is_sealed_with_what_points_to_it_and_nothing_else_changes(ana):
    n, _ = await filled(ana)
    old = {r["id"]: r for r in await ana.rows()}
    [key] = await seal(ana)
    new = {r["id"]: r for r in (await keyed(ana, [key])).json()["changes"]}

    def to(i):
        return str(ids.sealed(key, i)) if ids.is_open(i) else i
    for r in old.values():  # what the change is, said once more in the simplest way
        r["id"] = to(r["id"])
        f = r["fields"]
        f.update({k: to(f[k]) for k in ("entity_id", "series_id") if k in f})
        for c in f.get("citations") or []:
            c["id"] = to(c["id"])
    assert new == {r["id"]: r for r in old.values()}
    assert len(old) == len(new) == 13 and sum(r["deleted"] for r in new.values()) == 3
    stored = await everything(ana)
    assert not any(ids.is_open(w) for w in stored.replace(",", " ").replace('"', " ").replace("(", " ").split())
    assert key not in stored
    assert await seal(ana) == [key]
    assert {r["id"]: r for r in (await keyed(ana, [key])).json()["changes"]} == new


async def test_guessing_finds_a_code_before_and_not_after(ana):
    items = await filled(ana)  # in a note, and in a deleted one

    async def guess(make):
        stored = await everything(ana)
        return [[c for c in (f"{i:04}" for i in range(10_000)) if str(make(calculated("fact", n, c))) in stored] for n in items]
    assert await guess(str) == [["4711"], ["4711"]]
    [key] = await seal(ana)
    assert await guess(str) == await guess(lambda i: ids.sealed("ab" * 32, i)) == [[], []]
    assert await guess(lambda i: ids.sealed(key, i)) == [["4711"], ["4711"]]  # the guesses were right ones: it is the key that is missing


async def test_an_older_app_goes_on_until_the_ids_are_sealed_and_then_nothing_of_it_is_taken(ana):
    n, _ = await filled(ana)
    await ana.sync(ana.op("item", n, title="Still fine"))
    [key] = await seal(ana)
    before = await everything(ana)
    for ops in ([], [ana.op("fact", calculated("fact", n, "4711"), item_id=n, label="Door", value="4711")]):
        r = await ana.req("POST", "/v1/sync", json={"cursor": 0, "ops": ops})
        assert (r.status_code, r.json()["error"]["code"]) == (426, "update_app")
    # An updated app with another key, with none, or that still sends an open id.
    for keys, op in ([key[::-1]], []), ([], []), ([key], [ana.op("fact", calculated("fact", n, "1"), item_id=n, value="1")]), ([key], [ana.op("mention", None, item_id=n, entity_id=calculated("entity", "person", "zebediah"))]):
        r = await keyed(ana, keys, *op)
        assert (r.status_code, r.json()["error"]["code"]) == (409, "ids")
    assert await everything(ana) == before


async def test_a_phone_that_sends_while_the_ids_are_sealed_leaves_no_open_one(make_account):
    for _ in range(5):
        acc = await make_account()
        n, _ = await filled(acc)
        sends = [acc.req("POST", "/v1/sync", json={"cursor": 0, "ops": [acc.op("fact", calculated("fact", n, i), item_id=n, label="x", value=str(i))]}) for i in range(4)]
        a, b, *rest = await asyncio.gather(seal(acc), seal(acc), *sends)
        assert a == b and {r.status_code for r in rest} <= {200, 426}
        rows = (await keyed(acc, a)).json()["changes"]
        assert not any(ids.is_open(r["id"]) for r in rows)
        assert len([r for r in rows if r["kind"] == "fact"]) == 2 + sum(r.status_code == 200 for r in rest)


async def test_the_key_is_only_there_with_the_secret_and_comes_back_from_a_phone(ana, monkeypatch):
    await filled(ana)
    keys = await seal(ana)
    rows = (await keyed(ana, keys)).json()["changes"]
    async with session() as db:
        kept = (await db.execute(select(User.id_keys).where(User.id == uuid.UUID(ana.session["user_id"])))).scalar_one()
    assert keys[0].encode() not in kept and bytes.fromhex(keys[0]) not in kept
    monkeypatch.setenv("ORIVYN_SECRET", "another secret of a hub that was set up again")
    settings.cache_clear()
    try:
        ana.session = (await ana.client.post("/v1/auth/login", json={"email": ana.email, "password": ana.password})).json()
        assert (await ana.req("POST", "/v1/sync", json={"cursor": 0, "ops": []})).status_code == 426  # still closed for older apps
        assert (await keyed(ana, keys)).status_code == 409
        assert await seal(ana, *keys) == keys
        assert (await keyed(ana, keys)).json()["changes"] == rows
    finally:
        monkeypatch.undo()
        settings.cache_clear()


async def test_a_wrong_secret_loses_nothing_whoever_comes_first(ana, monkeypatch):
    await filled(ana)
    [key] = await seal(ana)
    rows = (await keyed(ana, [key])).json()["changes"]

    async def under(secret):
        monkeypatch.setenv("ORIVYN_SECRET", secret) if secret else monkeypatch.undo()
        settings.cache_clear()
        ana.session = (await ana.client.post("/v1/auth/login", json={"email": ana.email, "password": ana.password})).json()
    try:
        await under("a secret with a typing mistake in it, long enough")
        [odd] = await seal(ana)  # a phone without a key asks first and is told another one
        assert odd != key and (await keyed(ana, [key])).status_code == 409
        assert await seal(ana, key) == [odd, key]  # the phone that has the right one brings it
        assert (await keyed(ana, [odd, key])).json()["changes"] == rows
    finally:
        await under(None)
    assert await seal(ana) == [key]  # the right secret again: the first key can always be made again from it
    assert await seal(ana, odd, key) == [key, odd]
    assert (await keyed(ana, [key, odd])).json()["changes"] == rows


async def test_without_any_phone_the_hub_makes_a_new_key_and_takes_the_old_one_when_a_phone_brings_it(ana, monkeypatch):
    await filled(ana)
    [old] = await seal(ana)
    async with session() as db:
        await db.execute(update(User).where(User.id == uuid.UUID(ana.session["user_id"])).values(id_keys=b"0" * 80))
        await db.commit()
    monkeypatch.setattr(ids, "first_key", lambda _: "cd" * 32)
    assert await seal(ana) == ["cd" * 32]
    assert await seal(ana, old) == ["cd" * 32, old] == await seal(ana)
    assert not any(ids.is_open(r["id"]) for r in (await keyed(ana, ["cd" * 32, old])).json()["changes"])


async def test_a_hub_restored_from_before_the_change_arrives_at_the_same_ids(ana):
    await filled(ana)
    async with session() as db:  # what a backup from before has: open ids and no key
        user = uuid.UUID(ana.session["user_id"])
        copy = {k: [dict(r) for r in (await db.execute(select(m.__table__).where(m.user_id == user))).mappings()] for k, m in SYNCED.items()}
    keys = await seal(ana)
    rows = (await keyed(ana, keys)).json()["changes"]
    for offered in ([], keys):  # whichever phone comes first
        async with session() as db:
            for m in reversed(SYNCED.values()):
                await db.execute(m.__table__.delete().where(m.user_id == user))
            await db.execute(update(User).where(User.id == user).values(id_keys=None))
            for k, m in SYNCED.items():
                if copy[k]:
                    await db.execute(m.__table__.insert(), copy[k])
            await db.commit()
        assert await seal(ana, *offered) == keys
        assert (await keyed(ana, keys)).json()["changes"] == rows


async def test_two_accounts_have_their_own_keys_and_the_same_name(make_account):
    ana, ben = await make_account(), await make_account()
    await filled(ana)
    [a] = await seal(ana)
    await filled(ben)  # the open id of the name is free again
    [b] = await seal(ben)
    assert a != b
    found = [[r for r in (await keyed(acc, [k])).json()["changes"] if r["kind"] == "entity"] for acc, k in ((ana, a), (ben, b))]
    assert [len(x) for x in found] == [1, 1] and found[0][0]["id"] != found[1][0]["id"]
    assert (await ana.req("POST", "/v1/me/ids", json={"keys": ["short"]})).status_code == 422


async def test_two_accounts_with_the_same_name_are_sealed_apart(make_account):
    """Before the change the name has the same id in both. What one does must not reach the other, whoever comes first."""
    ana, ben = await make_account(), await make_account()
    (n, _), (m, _) = await filled(ana), await filled(ben)
    who = calculated("entity", "person", "zebediah")
    before = await everything(ben)
    [a] = await seal(ana)
    assert await everything(ben) == before and who in before
    await ben.sync(ben.op("item", m, title="Still fine"))  # an older app of the other account goes on
    [b] = await seal(ben)
    for acc, key, item in (ana, a, n), (ben, b, m):
        rows = (await keyed(acc, [key])).json()["changes"]
        assert len(rows) == 13 and not any(ids.is_open(r["id"]) for r in rows)
        [name] = [r for r in rows if r["kind"] == "entity"]
        assert (name["id"], name["fields"]["name"]) == (str(ids.sealed(key, who)), "zebediah")
        assert [r["fields"]["item_id"] for r in rows if r["kind"] == "mention" and not r["deleted"] and r["fields"]["entity_id"] == name["id"]] == [item]
    # One account gives the name up; the other keeps it.
    assert (await keyed(ana, [a], ana.op("entity", str(ids.sealed(a, who)), deleted=True))).status_code == 200
    assert [r["deleted"] for r in (await keyed(ben, [b])).json()["changes"] if r["kind"] == "entity"] == [False]


async def test_phones_that_come_with_a_key_of_their_own(ana):
    mine, other = "11" * 32, "22" * 32
    assert await seal(ana, mine) == [mine]  # a new account takes the phone's
    assert await seal(ana, other) == [mine, other] == await seal(ana, other, mine)
    assert (await ana.req("POST", "/v1/me/ids", json={"keys": [f"{i:064x}" for i in range(19)]})).status_code == 409


@pytest.mark.parametrize("bad", [None, [], {}, [None, 1, {"id": None}, {"id": 5}]])
async def test_odd_citations_do_not_stop_it(ana, bad):
    talk = str(uuid.uuid4())
    await ana.sync(ana.op("conversation", talk, stamp(1), title="T"), ana.op("message", None, stamp(1), conversation_id=talk, role="user", content="x", citations=bad))
    r = await keyed(ana, await seal(ana))
    assert json.dumps(r.json()["changes"]).count('"message"') == 1
