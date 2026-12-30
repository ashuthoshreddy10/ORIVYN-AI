import hashlib
import itertools
import json
import random
import uuid

from sqlalchemy import text

from orivyn.sync import now_ms

T0 = now_ms() - 100_000


def stamp(n, dev="a"):
    return f"{T0 + n:013d}-0000-{dev}"


async def test_create_edit_and_incremental_pull(ana):
    item = note(ana, title="Milk", body="Buy milk")
    r = await ana.sync(item)
    assert r["results"][0]["status"] == "applied"
    assert r["changes"][0]["fields"]["title"] == "Milk"
    assert (await ana.sync(cursor=r["cursor"]))["changes"] == []
    r2 = await ana.sync(ana.op("item", item["id"], title="Oat milk"), cursor=r["cursor"])
    assert [c["fields"]["title"] for c in r2["changes"]] == ["Oat milk"]
    assert r2["changes"][0]["fields"]["body"] == "Buy milk"


async def test_replayed_ops_have_no_second_effect(ana):
    op = ana.op("task", title="Call Sam")
    first = await ana.sync(op)
    again = await ana.sync(op, op)
    assert again["results"][0] == again["results"][1] == first["results"][0]
    assert again["cursor"] == first["cursor"]
    assert len(await ana.rows("task")) == 1


async def test_edits_to_different_fields_both_survive(ana):
    t = str(uuid.uuid4())
    await ana.sync(ana.op("task", t, stamp(1), title="Draft", priority=0))
    await ana.sync(ana.op("task", t, stamp(3, "a"), title="Draft report"), ana.op("task", t, stamp(2, "b"), priority=3))
    row = (await ana.rows("task"))[0]["fields"]
    assert (row["title"], row["priority"]) == ("Draft report", 3)


async def test_older_edit_loses_and_is_reported(ana):
    t = str(uuid.uuid4())
    await ana.sync(ana.op("task", t, stamp(5), title="New"))
    r = await ana.sync(ana.op("task", t, stamp(4, "b"), title="Old"))
    assert r["results"][0] | {"op_id": 0} == {"op_id": 0, "status": "merged", "lost": ["title"]}
    assert (await ana.rows("task"))[0]["fields"]["title"] == "New"


async def test_any_arrival_order_converges(ana):
    """The core promise of the sync design, checked over random interleavings."""
    rng = random.Random(7)
    edits = [(stamp(i, d), {f: f"{f}-{i}{d}" if f != "priority" else i for f in rng.sample(["title", "notes", "priority", "category"], 2)})
             for i, d in itertools.product(range(1, 6), "ab")]
    finals = set()
    for _ in range(8):
        t = str(uuid.uuid4())
        await ana.sync(ana.op("task", t, stamp(0), title="start"))
        rng.shuffle(edits)
        await ana.sync(*[ana.op("task", t, c, **f) for c, f in edits])
        row = next(r for r in await ana.rows("task") if r["id"] == t)
        finals.add(str(sorted((k, v) for k, v in row["fields"].items() if k != "created_at")))
    assert len(finals) == 1


def note(ana, id=None, clock=None, **fields):
    base = fields.pop("base_body", None)
    op = ana.op("item", id, clock, base_body=base)
    op["fields"] = {"kind": "note", **fields} if id is None or "title" in fields else fields
    return op


async def test_concurrent_text_edits_keep_both_versions(ana):
    n = str(uuid.uuid4())
    c0, ca, cb = stamp(1), stamp(5, "a"), stamp(6, "b")
    await ana.sync(note(ana, n, c0, title="Trip", body="Pack bags"))
    await ana.sync(note(ana, n, ca, body="Pack bags and passport", base_body=c0))
    r = await ana.sync(note(ana, n, cb, body="Pack bags and charger", base_body=c0))
    assert r["results"][0]["status"] == "conflict"
    bodies = {x["fields"]["title"]: x["fields"]["body"] for x in await ana.rows("item")}
    assert bodies == {"Trip": "Pack bags and charger", "Trip (conflicted copy)": "Pack bags and passport"}


async def test_sequential_text_edits_are_not_conflicts(ana):
    n = str(uuid.uuid4())
    c0, c1, c2 = stamp(1), stamp(2), stamp(3, "b")
    await ana.sync(note(ana, n, c0, title="Trip", body="one"), note(ana, n, c1, body="two", base_body=c0), note(ana, n, c2, body="three", base_body=c1))
    assert len(await ana.rows("item")) == 1


async def test_delete_scrubs_content_cascades_and_wins(ana):
    n, chunk = str(uuid.uuid4()), str(uuid.uuid4())
    await ana.sync(note(ana, n, stamp(1), title="Secret", body="private text"), ana.op("chunk", chunk, item_id=n, text="private text"))
    r = await ana.sync(ana.op("item", n, stamp(2), deleted=True))
    gone = {c["kind"]: c for c in r["changes"] if c["deleted"]}
    assert set(gone) == {"item", "chunk"} and "private" not in str(gone) and "Secret" not in str(gone)
    late = await ana.sync(note(ana, n, stamp(9, "b"), title="Secret", body="edited offline"))
    assert late["results"][0]["status"] == "conflict"
    live = [x["fields"] for x in await ana.rows("item") if not x["deleted"]]
    assert [x["body"] for x in live] == ["edited offline"]


async def test_bad_ops_are_rejected_without_blocking_good_ones(ana):
    r = await ana.sync(
        ana.op("task", title=5), ana.op("nope"), ana.op("task", title="x", bogus=1), ana.op("task", clock="yesterday", title="x"),
        ana.op("chunk", item_id=str(uuid.uuid4()), text="orphan"), ana.op("task", title="nul\x00byte"), ana.op("task", title="Good"))
    assert [x["status"] for x in r["results"]] == ["rejected"] * 6 + ["applied"]


async def test_far_future_clock_cannot_win_for_ever(ana):
    t = str(uuid.uuid4())
    await ana.sync(ana.op("task", t, "9999999999999-0000-bad", title="From a broken clock"))
    assert (await ana.rows("task"))[0]["clock"]["title"] < f"{now_ms() + 1000:013d}"


async def test_paging_never_skips_rows(ana):
    await ana.sync(*[ana.op("task", title=f"t{i}") for i in range(25)])
    cursor, seen = 0, []
    while True:
        r = (await ana.req("POST", "/v1/sync", json={"cursor": cursor, "limit": 7})).json()
        seen += [c["id"] for c in r["changes"]]
        cursor = r["cursor"]
        if not r["more"]:
            break
    assert len(seen) == len(set(seen)) == 25


async def test_concurrent_devices_get_distinct_ordered_changes(ana):
    import asyncio
    await asyncio.gather(*[ana.sync(ana.op("task", title=f"p{i}"), cursor=0) for i in range(12)])
    seqs = [r["seq"] for r in await ana.rows("task")]
    assert len(set(seqs)) == 12 and max(seqs) - min(seqs) == 11


async def test_tenants_are_isolated(ana, make_account):
    bob = await make_account()
    n = str(uuid.uuid4())
    await ana.sync(note(ana, n, title="Ana's note", body="hers"))
    assert await bob.rows() == []
    r = await bob.sync(note(bob, n, title="hijack"), bob.op("item", n, deleted=True), bob.op("task", title="x", item_id=n),
                       bob.op("chunk", item_id=n, text="injected"))
    assert {x["status"] for x in r["results"]} == {"rejected"}
    assert (await ana.rows("item"))[0]["fields"]["title"] == "Ana's note"
    assert (await bob.req("POST", f"/v1/items/{n}/process")).status_code == 404


# --- one bad record, deletions in any order, and what only the hub can know ---------------------------------------------------

HALF = "\ud83d"  # half an emoji, as a phone that cuts a text leaves it


async def post_raw(acc, *ops):
    """As a phone sends it: JSON may hold half an emoji, which httpx itself refuses to encode."""
    r = await acc.client.post("/v1/sync", headers={**acc.headers, "Content-Type": "application/json"}, content=json.dumps({"cursor": 0, "ops": list(ops)}))
    assert r.status_code == 200, r.text
    return r.json()


async def test_half_an_emoji_does_not_stop_the_batch_nor_lose_the_text(ana):
    r = await post_raw(ana, note(ana, title="Good", body="one"), note(ana, title="a" * 79 + HALF, body="two" + HALF),
                       ana.op("suggestion", type="task", payload={"title": "x" + HALF, "deep": [{"k" + HALF: "nul\x00"}]}, quote="q" + HALF))
    assert [x["status"] for x in r["results"]] == ["applied"] * 3
    rows = await ana.rows()
    assert [x["fields"]["title"] for x in rows if x["kind"] == "item"] == ["Good", "a" * 79 + "\ufffd"]
    assert next(x["fields"]["body"] for x in rows if x["fields"].get("body", "").startswith("two")) == "two\ufffd"
    assert next(x["fields"]["payload"] for x in rows if x["kind"] == "suggestion") == {"title": "x\ufffd", "deep": [{"k\ufffd": "nul\ufffd"}]}


async def test_a_reason_can_always_be_stored(ana):
    r = await post_raw(ana, ana.op("task", **{"bad" + HALF: 1}), ana.op("task", title="Good"))
    assert [x["status"] for x in r["results"]] == ["rejected", "applied"]


async def test_an_op_the_database_refuses_is_undone_alone(ana, monkeypatch):
    from orivyn import sync
    n, att, body = str(uuid.uuid4()), str(uuid.uuid4()), b"keep me"
    await ana.sync(note(ana, n, title="Photo"), ana.op("attachment", att, item_id=n, name="a.txt", sha256=hashlib.sha256(body).hexdigest()))
    assert (await ana.req("PUT", f"/v1/attachments/{att}/content", content=body)).status_code == 200
    real = sync._apply

    async def refuses(db, user, op):
        result = await real(db, user, op)
        if op.deleted or op.fields.get("title") == "Bad":
            await db.execute(text("select '{\"a\": \"\\u0000\"}'::jsonb ->> 'a'"))  # Postgres: "unsupported Unicode escape sequence"
        return result
    monkeypatch.setattr(sync, "_apply", refuses)
    r = await ana.sync(ana.op("task", title="Before"), ana.op("task", title="Bad"), ana.op("item", n, deleted=True), ana.op("task", title="After"))
    assert [x["status"] for x in r["results"]] == ["applied", "rejected", "rejected", "applied"]
    rows = await ana.rows()
    assert sorted(x["fields"]["title"] for x in rows if x["kind"] == "task") == ["After", "Before"]
    assert len({x["seq"] for x in rows}) == len(rows)
    assert (await ana.req("GET", f"/v1/attachments/{att}/content")).content == body  # the deletion was undone, so the file stays


async def test_a_database_that_is_away_is_not_a_refusal(ana, monkeypatch):
    from orivyn import sync

    async def away(db, user, op):
        await db.execute(text("select pg_terminate_backend(pg_backend_pid())"))
    monkeypatch.setattr(sync, "_apply", away)
    op = ana.op("task", title="Keep")
    try:
        assert (await ana.req("POST", "/v1/sync", json={"cursor": 0, "ops": [op]})).status_code >= 500
    except Exception:  # the test client hands the error on instead of a 500
        pass
    monkeypatch.undo()
    assert (await ana.sync(op))["results"][0]["status"] == "applied"


async def test_a_deletion_is_final_also_when_it_comes_first(ana):
    t, n = str(uuid.uuid4()), str(uuid.uuid4())
    r = await ana.sync(ana.op("task", t, stamp(5), deleted=True), ana.op("item", n, stamp(5), deleted=True, base_body=stamp(1)))
    assert {x["status"] for x in r["results"]} == {"applied"}
    r = await ana.sync(ana.op("task", t, stamp(9, "b"), title="Again"), note(ana, n, stamp(1), title="Secret", body="private"))
    assert {x["status"] for x in r["results"]} == {"conflict"}
    assert [x for x in await ana.rows() if not x["deleted"]] == []
    assert (await ana.sync(ana.op("chunk", deleted=True)))["results"][0]["status"] == "applied"  # cannot stand alone: nothing to keep


async def test_an_accepted_task_outlives_its_deleted_note_on_a_new_hub(ana):
    n = str(uuid.uuid4())
    r = await ana.sync(ana.op("item", n, stamp(5), deleted=True), ana.op("task", title="Stays", item_id=n))
    assert [x["status"] for x in r["results"]] == ["applied", "applied"]


async def test_the_deleted_text_itself_does_not_come_back_as_a_copy(ana):
    """A phone that was away sends everything it has, also what was deleted meanwhile. Only what was written after the deletion is kept."""
    n = str(uuid.uuid4())
    await ana.sync(note(ana, n, stamp(1), title="Secret", body="private text"))
    await ana.sync(ana.op("item", n, stamp(5), deleted=True))
    assert (await ana.sync(note(ana, n, stamp(1), title="Secret", body="private text")))["results"][0]["status"] == "conflict"
    assert [x for x in await ana.rows("item") if not x["deleted"]] == []
    await ana.sync(note(ana, n, stamp(3, "b"), title="Secret", body="private text, and more"))
    assert [x for x in await ana.rows("item") if not x["deleted"]] == []
    await ana.sync(note(ana, n, stamp(7, "b"), title="Secret", body="written on the other phone before it knew"))
    assert [x["fields"]["body"] for x in await ana.rows("item") if not x["deleted"]] == ["written on the other phone before it knew"]


async def test_words_written_after_a_deletion_that_arrives_late_are_kept(ana):
    n = str(uuid.uuid4())
    await ana.sync(note(ana, n, stamp(1), title="Trip", body="old"), note(ana, n, stamp(8, "b"), body="written later", base_body=stamp(1)))
    await ana.sync(ana.op("item", n, stamp(5), deleted=True))
    assert [(x["fields"]["title"], x["fields"]["body"]) for x in await ana.rows("item") if not x["deleted"]] == [("Trip (conflicted copy)", "written later")]


async def test_only_the_hub_says_that_it_has_a_file(ana):
    n, att, body = str(uuid.uuid4()), str(uuid.uuid4()), b"hello"
    sha = hashlib.sha256(body).hexdigest()
    r = await ana.sync(note(ana, n, title="Photo"), ana.op("attachment", att, stamp(1), item_id=n, name="a.txt", sha256=sha, uploaded=True))
    assert [x["status"] for x in r["results"]] == ["applied", "applied"]
    assert (await ana.rows("attachment"))[0]["fields"]["uploaded"] is None
    assert (await ana.req("POST", f"/v1/items/{n}/process")).status_code == 409
    await ana.req("PUT", f"/v1/attachments/{att}/content", content=body)
    assert (await ana.rows("attachment"))[0]["fields"]["uploaded"] is True


async def test_a_file_that_is_missing_is_asked_for_again(ana):
    """Hubs before this believed phones that said "uploaded" of a file only an earlier hub had."""
    from orivyn import storage
    n, att, body = str(uuid.uuid4()), str(uuid.uuid4()), b"hello"
    await ana.sync(note(ana, n, title="Photo"), ana.op("attachment", att, item_id=n, name="a.txt", sha256=hashlib.sha256(body).hexdigest()))
    await ana.req("PUT", f"/v1/attachments/{att}/content", content=body)
    storage.delete(uuid.UUID(ana.session["user_id"]), uuid.UUID(att))
    assert (await ana.req("GET", f"/v1/attachments/{att}/content")).status_code == 404
    assert (await ana.rows("attachment"))[0]["fields"]["uploaded"] is None
    await ana.req("PUT", f"/v1/attachments/{att}/content", content=body)
    assert (await ana.req("GET", f"/v1/attachments/{att}/content")).content == body


async def test_a_number_the_database_cannot_hold_is_refused_alone(ana):
    """It passes every check of ours, and only the database finds out."""
    n, s, good = (str(uuid.uuid4()) for _ in range(3))
    ops = [note(ana, n, stamp(1)), ana.op("suggestion", s, stamp(1), item_id=n, type="task", payload={"title": "T", "x": "HUGE"}, quote="", created_at=1), note(ana, good, stamp(1), title="Good")]
    r = await ana.client.post("/v1/sync", headers={**ana.headers, "Content-Type": "application/json"}, content=json.dumps({"cursor": 0, "ops": ops}).replace('"HUGE"', "1e999"))
    assert r.status_code == 200, r.text
    assert [x["status"] for x in r.json()["results"]] == ["applied", "rejected", "applied"]
