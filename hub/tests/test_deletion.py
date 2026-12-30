"""A deleted note stays deleted: whatever a phone that was away still sends, in whatever order, and however often."""
import hashlib
import itertools
import random
import uuid

import pytest
from sqlalchemy import delete, select, text

from orivyn import storage, worker
from orivyn.db import session
from orivyn.models import SYNCED, Chunk, Item, Job, SyncOp

from .test_sync import note, stamp

WORD = "zanzibar"  # in everything that must not survive


async def stored(acc) -> list[str]:
    """Every table that holds the word anywhere in a row of this account. Not only what a phone is shown."""
    async with session() as db:
        tables = (await db.execute(text("select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'"))).scalars().all()
        assert set(m.__tablename__ for m in (*SYNCED.values(), SyncOp, Job)) <= set(tables)
        return [t for t in tables if (await db.execute(text(f'select count(*) from "{t}" x where user_id = :u and x::text ilike :w'),
                                                       {"u": uuid.UUID(acc.session["user_id"]), "w": f"%{WORD}%"})).scalar_one()]


async def live(acc, *kinds):
    return [r for r in await acc.rows() if not r["deleted"] and (not kinds or r["kind"] in kinds)]


def parts(acc, n, at=2, dev="b"):
    """Everything a phone derives from a note, with that note's words in it."""
    who = str(uuid.uuid4())
    return [
        acc.op("chunk", clock=stamp(at, dev), item_id=n, ord=0, text=f"{WORD} passage", embedding=f"{WORD}vector", embed_model="m"),
        acc.op("suggestion", clock=stamp(at, dev), item_id=n, type="task", payload={"title": WORD}, quote=WORD),
        acc.op("fact", clock=stamp(at, dev), item_id=n, label="Where", value=WORD, quote=WORD),
        acc.op("attachment", clock=stamp(at, dev), item_id=n, name=f"{WORD}.txt", mime="text/plain", size=5, sha256=hashlib.sha256(b"hello").hexdigest()),
        acc.op("entity", who, clock=stamp(at, dev), name="Sam", type="person"),
        acc.op("mention", clock=stamp(at, dev), item_id=n, entity_id=who),
    ]


def answer(acc, n, conversation, at=2):
    return acc.op("message", clock=stamp(at, "b"), conversation_id=conversation, role="assistant", content=f"It is {WORD} [1]",
                  citations=[{"n": 1, "kind": "chunk", "id": str(uuid.uuid4()), "item_id": n, "label": WORD, "page": None, "t0": None, "quote": WORD}])


async def forget_answers(acc):
    """Thirty days later the hub no longer knows which operations it has seen."""
    async with session() as db:
        await db.execute(delete(SyncOp).where(SyncOp.user_id == uuid.UUID(acc.session["user_id"])))
        await db.commit()


@pytest.fixture
async def gone(ana):
    """A note that one phone has deleted."""
    n = str(uuid.uuid4())
    await ana.sync(note(ana, n, stamp(1), title=WORD, body=f"{WORD} body"), *parts(ana, n))
    await ana.sync(ana.op("item", n, stamp(5), deleted=True))
    return n


async def test_a_phone_that_was_away_brings_nothing_of_a_deleted_note_back(ana, gone):
    assert await stored(ana) == []
    r = await ana.sync(note(ana, gone, stamp(1), title=WORD, body=f"{WORD} body"), *parts(ana, gone))
    assert {(x["status"], x["reason"]) for x in r["results"] if x["status"] != "applied"} == {("conflict", "deleted")}
    assert [x["status"] for x in r["results"]].count("applied") == 1  # the person, who is not part of the note
    assert await stored(ana) == []
    assert {x["kind"] for x in await live(ana)} == {"entity"}


async def test_it_also_holds_for_a_note_the_hub_never_had(ana):
    n = str(uuid.uuid4())
    await ana.sync(ana.op("item", n, stamp(5), deleted=True))
    await ana.sync(note(ana, n, stamp(1), title=WORD, body=WORD), *parts(ana, n))
    assert await stored(ana) == []


async def test_a_later_change_of_a_refused_passage_does_not_slip_in_alone(ana, gone):
    c = str(uuid.uuid4())
    r = await ana.sync(ana.op("chunk", c, item_id=gone, ord=0, text=WORD), ana.op("chunk", c, embedding=f"{WORD}vector", embed_model="m"), ana.op("chunk", c, text=WORD))
    assert [x["status"] for x in r["results"]] == ["conflict", "rejected", "rejected"]
    assert await stored(ana) == [] and await live(ana, "chunk") == []


async def test_an_edit_from_before_the_deletion_goes_with_the_note(ana, gone):
    r = await ana.sync(note(ana, gone, stamp(3, "b"), title=WORD, body=f"{WORD} and more", base_body=stamp(1)))
    assert (r["results"][0]["status"], r["results"][0]["reason"]) == ("conflict", "deleted")
    assert await stored(ana) == []


async def test_a_deletion_keeps_ids_and_its_time_and_nothing_else(ana, gone):
    dead = [r for r in await ana.rows() if r["deleted"]]
    assert {r["kind"] for r in dead} == {"item", "chunk", "suggestion", "fact", "attachment", "mention"}
    for r in dead:
        assert list(r["clock"]) == ["deleted"], r["kind"]
        assert all(v in (None, "", 0, False, [], {}) or k in ("item_id", "entity_id") or v in ("text", "note", "ready", "task", "rules", "llm", "pending", "unverified", "application/octet-stream")
                   for k, v in r["fields"].items()), r


async def test_sent_again_and_again_even_after_the_hub_forgot_the_operations(ana, gone):
    late = [note(ana, gone, stamp(3, "b"), title=WORD, body=f"{WORD} body", base_body=stamp(1)), *parts(ana, gone)]
    before = {r["id"]: r["seq"] for r in await ana.rows() if r["deleted"]}
    for _ in range(3):
        await ana.sync(*late)
        await ana.sync(*({**op, "op_id": str(uuid.uuid4())} for op in late))  # a phone that connects again
        r = await ana.sync(ana.op("item", gone, stamp(6, "c"), deleted=True))  # deleted on another phone too
        assert r["results"][0]["status"] == "applied"
        await forget_answers(ana)
    assert await stored(ana) == []
    assert {r["id"]: r["seq"] for r in await ana.rows() if r["deleted"]} == before  # nothing new for the phones to fetch


async def test_no_order_of_arrival_brings_words_back(ana):
    rnd = random.Random(7)
    for _ in range(25):
        n = str(uuid.uuid4())
        ops = [note(ana, n, stamp(1), title=WORD, body=WORD), note(ana, n, stamp(3, "b"), title=WORD, body=f"{WORD} more", base_body=stamp(1)),
               ana.op("item", n, stamp(5), deleted=True), ana.op("item", n, stamp(6, "c"), deleted=True), *parts(ana, n)]
        rnd.shuffle(ops)
        for i in range(0, len(ops), 3):
            await ana.sync(*ops[i:i + 3])
    assert await stored(ana) == []


async def test_words_written_after_the_deletion_are_kept_once_under_their_own_name(ana):
    """Somebody who writes on, not knowing, must not lose that. It is a new note, the same one in every order, and it can be deleted like any other."""
    for order in itertools.permutations(range(3)):
        n = str(uuid.uuid4())
        await ana.sync(note(ana, n, stamp(1), title="Trip", body="old"))
        later = {"title": "Trip", "body": "written after", "base_body": stamp(1)}
        ops = [ana.op("item", n, stamp(5), deleted=True), note(ana, n, stamp(8, "b"), **later), note(ana, n, stamp(8, "b"), **later)]
        await ana.sync(*(ops[i] for i in order))
        copies = await live(ana, "item")
        assert [(c["fields"]["title"], c["fields"]["body"]) for c in copies] == [("Trip (conflicted copy)", "written after")]
        assert copies[0]["id"] != n
        await ana.sync(ana.op("item", copies[0]["id"], stamp(9), deleted=True))
        await ana.sync(note(ana, n, stamp(8, "b"), **later))  # from a phone that connects again
        assert await live(ana, "item") == []


async def test_a_passage_cannot_be_moved_to_a_deleted_note(ana, gone):
    n, c = str(uuid.uuid4()), str(uuid.uuid4())
    await ana.sync(note(ana, n, title="Other", body="b"), ana.op("chunk", c, item_id=n, ord=0, text="stays"))
    assert (await ana.sync(ana.op("chunk", c, item_id=gone, text=WORD)))["results"][0]["reason"] == "deleted"
    assert await stored(ana) == []
    assert [(x["fields"]["item_id"], x["fields"]["text"]) for x in await live(ana, "chunk")] == [(n, "stays")]


@pytest.mark.parametrize(("parent", "child", "fk"), [("conversation", "message", "conversation_id"), ("entity", "mention", "entity_id")])
async def test_the_same_holds_for_conversations_and_people(ana, parent, child, fk):
    p, n = str(uuid.uuid4()), str(uuid.uuid4())
    await ana.sync(ana.op("item", n), ana.op(parent, p), ana.op(parent, p, deleted=True))
    more = {"item_id": n} if child == "mention" else {"content": WORD}
    assert (await ana.sync(ana.op(child, **{fk: p}, **more)))["results"][0]["reason"] == "deleted"
    assert await live(ana, child) == [] and await stored(ana) == []


async def test_answers_that_quote_a_note_go_with_it(ana):
    n, other, c = (str(uuid.uuid4()) for _ in range(3))
    asked, also = ana.op("message", conversation_id=c, role="user", content="Where to?"), answer(ana, other, c)
    also["fields"]["content"] = also["fields"]["citations"][0]["quote"] = also["fields"]["citations"][0]["label"] = "another"
    about_task = ana.op("message", conversation_id=c, role="assistant", content="Due today", citations=[{"n": 1, "kind": "task", "id": str(uuid.uuid4()), "item_id": n, "label": "Pack", "quote": ""}])
    await ana.sync(note(ana, n, stamp(1), title=WORD, body=WORD), note(ana, other, title="Other", body="b"), ana.op("conversation", c, title="Trip"),
                   asked, answer(ana, n, c), also, about_task)
    await ana.sync(ana.op("item", n, stamp(5), deleted=True))
    assert await stored(ana) == []
    assert (await ana.sync(answer(ana, n, c)))["results"][0]["reason"] == "deleted"  # from a phone that was away
    assert await stored(ana) == []
    assert {x["fields"]["content"] for x in await live(ana, "message")} == {"Where to?", "another", "Due today"}


async def test_a_file_of_a_deleted_note_is_not_taken(ana, gone):
    op = next(o for o in parts(ana, gone) if o["kind"] == "attachment")
    await ana.sync(op)
    assert (await ana.req("PUT", f"/v1/attachments/{op['id']}/content", content=b"hello")).status_code == 404
    assert storage.get(uuid.UUID(ana.session["user_id"]), uuid.UUID(op["id"])) is None
    assert (await ana.req("POST", f"/v1/items/{gone}/process")).status_code == 404


@pytest.mark.parametrize("stage", ["read", "understand"])
async def test_deleted_while_the_hub_is_reading_it(ana, monkeypatch, stage):
    from orivyn.config import settings
    monkeypatch.setattr(settings(), "llm_url", "http://127.0.0.1/v1")
    monkeypatch.setattr(settings(), "embed_url", "http://127.0.0.1/v1")
    n = str(uuid.uuid4())
    await ana.sync(note(ana, n, stamp(1), title=WORD, body=f"{WORD} body"))
    assert (await ana.req("POST", f"/v1/items/{n}/process")).status_code == 202

    async def deleted_now(result):
        await ana.sync(ana.op("item", n, deleted=True))
        return result

    async def embed(texts):
        return await deleted_now([f"{WORD}vector"] * len(texts)) if stage == "read" else [None] * len(texts)

    async def extract(*_):
        return await deleted_now({"title": WORD})
    monkeypatch.setattr(worker.ai, "embed", embed)
    monkeypatch.setattr(worker, "extract", extract)
    while await worker.run_one():
        pass
    assert await live(ana) == [] and await stored(ana) == []


async def test_what_the_hub_itself_writes_never_reaches_a_deleted_row(ana, gone):
    """A request to read a note, and its deletion, at the same moment."""
    from orivyn.sync import hub_stamp, lock_user, write_fields
    async with session() as db:
        user, item = await lock_user(db, uuid.UUID(ana.session["user_id"])), await db.get(Item, uuid.UUID(gone))
        seq = user.seq
        assert write_fields(user, item, {"status": "processing", "summary": WORD}, hub_stamp()) == ["status", "summary"]
        assert (user.seq, item.summary, list(item.clock)) == (seq, "", ["deleted"])


async def test_what_an_older_hub_let_in_is_cleaned_up(ana, make_account, gone):
    from orivyn.sync import sweep
    bob, uid = await make_account(), uuid.UUID(ana.session["user_id"])
    kept, c = str(uuid.uuid4()), str(uuid.uuid4())
    for acc in (ana, bob):
        i, k = (kept, c) if acc is ana else (str(uuid.uuid4()), str(uuid.uuid4()))
        await acc.sync(note(acc, i, title="Kept", body="b"), acc.op("chunk", item_id=i, ord=0, text="stays"), acc.op("conversation", k), acc.op("task", title="Accepted", item_id=i))
    before = {acc.email: await live(acc) for acc in (ana, bob)}
    cursor = (await ana.sync(cursor=0))["cursor"]
    late = [o for o in (*parts(ana, gone), answer(ana, gone, c)) if o["kind"] not in ("entity", "mention")]
    async with session() as db:  # as the hub stored them until now
        for o in late:
            f = {k: uuid.UUID(v) if k in ("item_id", "conversation_id") else v for k, v in o["fields"].items()}
            db.add(SYNCED[o["kind"]](id=uuid.UUID(o["id"]), user_id=uid, clock={k: o["clock"] for k in f}, seq=0, deleted=False, **f))
        db.add(SYNCED["message"](id=uuid.uuid4(), user_id=uid, clock={"content": stamp(1)}, seq=0, conversation_id=uuid.UUID(c), content="odd", citations={"item_id": gone}))  # not a list: left alone
        await db.commit()
    before[ana.email] = await live(ana, "item", "chunk", "conversation", "task", "message", "entity")
    before[ana.email] = [r for r in before[ana.email] if r["id"] not in {o["id"] for o in late}]
    file = uuid.UUID(next(o["id"] for o in late if o["kind"] == "attachment"))
    storage.put(uid, file, b"hello")
    assert len(await stored(ana)) == 5

    assert await sweep() == len(late)
    assert await stored(ana) == [] and storage.get(uid, file) is None
    told = (await ana.sync(cursor=cursor))["changes"]  # phones that took it hear of it
    assert {(x["id"], x["deleted"]) for x in told} == {(o["id"], True) for o in late}
    assert {acc.email: await live(acc) for acc in (ana, bob)} == before
    assert await sweep() == 0


async def test_everything_else_in_the_same_round_still_arrives(ana, gone):
    n = str(uuid.uuid4())
    r = await ana.sync(*parts(ana, gone)[:3], note(ana, n, title="Good", body="Good words"), ana.op("chunk", item_id=n, ord=0, text="Good words"),
                       ana.op("fact", item_id=n, label="a", value="b"), ana.op("task", title="Accepted earlier", item_id=gone), ana.op("expense", merchant="Shop"))
    assert [x["status"] for x in r["results"]] == ["conflict"] * 3 + ["applied"] * 5
    assert (await ana.sync(ana.op("item", n, title="Better")))["results"][0]["status"] == "applied"
    async with session() as db:
        assert (await db.execute(select(Chunk.text).where(Chunk.item_id == uuid.UUID(n)))).scalars().all() == ["Good words"]
