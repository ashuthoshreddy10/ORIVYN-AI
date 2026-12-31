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
from orivyn.sync import now_ms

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
        acc.op("entity", who, clock=stamp(at, dev), name=f"{WORD} Sam", type="person"),
        acc.op("mention", clock=stamp(at, dev), item_id=n, entity_id=who),
    ]


async def names(acc):
    """What a phone could show. An entity that lost its name is an empty row without a clock, which phones pass over."""
    rows = await live(acc, "entity")
    assert all(r["fields"]["name"] or (r["clock"], r["fields"]["type"], r["fields"]["created_at"]) == ({}, "topic", 0) for r in rows)
    return sorted(r["fields"]["name"] for r in rows if r["fields"]["name"])


def days(n, dev="b"):
    """The stamp of a phone whose clock is wrong by this much."""
    return f"{now_ms() + n * 86_400_000:013d}-0000-{dev}"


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
    assert [x["status"] for x in r["results"]].count("applied") == 1  # the person: only what comes after it says that no other note mentions them
    assert await stored(ana) == []
    assert {x["kind"] for x in await live(ana)} == {"entity"} and await names(ana) == []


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
        ops.sort(key=lambda o: o["kind"] == "mention")  # a phone never sends one before the name it is about
        for i in range(0, len(ops), 3):
            await ana.sync(*ops[i:i + 3])
    assert await stored(ana) == []


async def test_words_written_after_the_deletion_make_no_note_here(ana):
    """The phone they were written on keeps them, for the person to decide. Nothing of it is on the hub, in whatever order it arrives."""
    for order in itertools.permutations(range(3)):
        n = str(uuid.uuid4())
        await ana.sync(note(ana, n, stamp(1), title="Trip", body="old"))
        later = {"title": "Trip", "body": f"{WORD} after", "base_body": stamp(1)}
        ops = [ana.op("item", n, stamp(5), deleted=True), note(ana, n, stamp(8, "b"), **later), note(ana, n, stamp(8, "b"), **later)]
        await ana.sync(*(ops[i] for i in order))
        await ana.sync(note(ana, n, stamp(8, "b"), **later))  # from a phone that connects again
        assert await live(ana, "item") == [] and await stored(ana) == []


@pytest.mark.parametrize("deleting", [-3650, -1, 0, 1, 3650])
@pytest.mark.parametrize("writing", [-3650, -1, 0, 1, 3650])
async def test_no_wrong_clock_brings_a_note_back(ana, deleting, writing):
    for order in (0, 1):
        n, first = str(uuid.uuid4()), days(writing, "a")
        await ana.sync(note(ana, n, first, title=WORD, body=WORD), *parts(ana, n))
        first = next(r["clock"]["body"] for r in await ana.rows("item") if r["id"] == n)
        gone, more = [ana.op("item", n, days(deleting, "a"), deleted=True)], [note(ana, n, days(writing), title=WORD, body=f"{WORD} more", base_body=first), *parts(ana, n)]
        for ops in (gone, more, more) if order else (more, gone, more):
            await ana.sync(*({**o, "op_id": str(uuid.uuid4())} for o in ops))
    assert await live(ana, "item") == [] and await stored(ana) == []


async def test_a_copy_made_while_the_note_was_still_there_is_a_note_of_its_own(ana):
    """Two people changed it, and the hub kept both versions before it heard of a deletion. Whoever deletes one of the two may want the other."""
    n = str(uuid.uuid4())
    await ana.sync(note(ana, n, stamp(1), title="Trip", body="old"), note(ana, n, stamp(3, "b"), body="one", base_body=stamp(1)), note(ana, n, stamp(4, "c"), body="two", base_body=stamp(1)))
    await ana.sync(ana.op("item", n, stamp(5), deleted=True))
    assert [x["fields"]["title"] for x in await live(ana, "item")] == ["Trip (conflicted copy)"]


async def test_a_name_goes_with_the_last_note_that_has_it(ana):
    a, b, c, e = (str(uuid.uuid4()) for _ in range(4))
    name, in_a, in_b = ana.op("entity", e, stamp(1), name=WORD, type="person", created_at=5), ana.op("mention", item_id=a, entity_id=e), ana.op("mention", item_id=b, entity_id=e)
    again = lambda *ops: ana.sync(*({**o, "op_id": str(uuid.uuid4())} for o in ops))  # noqa: E731
    await ana.sync(note(ana, a), note(ana, b), name, in_a, in_b)
    await ana.sync(ana.op("item", a, deleted=True))
    assert await names(ana) == [WORD]  # b has it too
    await ana.sync(ana.op("mention", in_b["id"], deleted=True))  # b was changed, and no longer has it
    assert await names(ana) == [] and await stored(ana) == []
    await again(name, in_a, in_b)  # from a phone that was away
    assert await names(ana) == [] and await stored(ana) == []
    assert (await ana.sync(ana.op("mention", in_a["id"], item_id=a)))["results"][0]["reason"] == "deleted"  # a change of one field
    await again(name)  # that phone heard of the deletion half way, and says that it let go of the name
    await ana.sync(ana.op("entity", e, stamp(1), name=""))
    assert await names(ana) == [] and await stored(ana) == []
    # A note of its own has the name: nothing about the deleted ones stands in the way.
    await ana.sync(note(ana, c), {**name, "op_id": str(uuid.uuid4())}, ana.op("mention", item_id=c, entity_id=e))
    assert await names(ana) == [WORD]
    await again(in_a)
    await ana.sync(ana.op("item", a, deleted=True), ana.op("entity", e, stamp(1), name=""))
    assert await names(ana) == [WORD]


async def test_an_entry_the_person_removed_stays_removed(ana):
    a, e = str(uuid.uuid4()), str(uuid.uuid4())
    await ana.sync(note(ana, a), ana.op("entity", e, name=WORD), ana.op("mention", item_id=a, entity_id=e))
    await ana.sync(ana.op("entity", e, deleted=True))
    r = await ana.sync(ana.op("entity", e, name=WORD), ana.op("mention", item_id=a, entity_id=e))
    assert {x["reason"] for x in r["results"]} == {"deleted"} and await stored(ana) == []


async def test_names_an_older_hub_kept_are_cleaned_up(ana, make_account):
    from orivyn.sync import sweep
    bob = await make_account()
    a, b, old, shared, coming = (str(uuid.uuid4()) for _ in range(5))
    await ana.sync(note(ana, a), note(ana, b), *(ana.op("entity", e, name=x) for e, x in ((old, WORD), (shared, "Shared"), (coming, "Coming"))),
                   *(ana.op("mention", item_id=n, entity_id=e) for n, e in ((a, old), (a, shared), (b, shared))))
    await bob.sync(note(bob, str(uuid.uuid4())), bob.op("entity", name="Bob's"))
    await ana.sync(ana.op("item", a, deleted=True))
    async with session() as db:  # as the hub left it until now
        row = await db.get(SYNCED["entity"], {"id": uuid.UUID(old), "user_id": uuid.UUID(ana.session["user_id"])})
        row.name, row.clock = WORD, {"name": stamp(1)}
        await db.commit()
    assert await stored(ana) == ["entities"]
    assert await sweep() == 1
    assert await names(ana) == ["Coming", "Shared"]  # no note mentions the first one yet: a phone may just be sending it
    assert await names(bob) == ["Bob's"] and await sweep() == 0


async def test_two_accounts_can_have_the_same_name(ana, make_account):
    """Phones calculate the id of a name from the name, so it is the same in every account of the hub."""
    from orivyn.sync import sweep
    bob, e = await make_account(), str(uuid.uuid4())
    n = {ana: str(uuid.uuid4()), bob: str(uuid.uuid4())}

    async def has(acc):
        return [(r["kind"], r["fields"].get("type"), r["id"]) for r in await live(acc, "entity", "mention") if r["clock"]]
    for acc, kind in ((ana, "person"), (bob, "org")):
        r = await acc.sync(note(acc, n[acc]), acc.op("entity", e, name=WORD, type=kind), acc.op("mention", item_id=n[acc], entity_id=e))
        assert [(x["status"], x.get("reason")) for x in r["results"]] == [("applied", None)] * 3
        assert [x[:2] for x in await has(acc)] == [("entity", kind), ("mention", None)]
    hers = await has(ana)

    await bob.sync(bob.op("entity", e, name=f"{WORD} of Bob"))  # a change
    assert (await names(ana), await names(bob)) == ([WORD], [f"{WORD} of Bob"])
    await bob.sync(bob.op("item", n[bob], deleted=True))  # the last note with the name
    assert (await names(bob), await has(ana)) == ([], hers)
    m = str(uuid.uuid4())
    await bob.sync(note(bob, m), bob.op("entity", e, name=WORD), bob.op("mention", item_id=m, entity_id=e))
    await bob.sync(bob.op("entity", e, deleted=True))  # the entry itself, for good
    assert await stored(bob) == []
    assert (await sweep(), await names(ana), await has(ana)) == (0, [WORD], hers)
    assert (await ana.sync(ana.op("mention", item_id=n[ana], entity_id=e)))["results"][0]["status"] == "applied"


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
