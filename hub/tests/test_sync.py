import itertools
import random
import uuid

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
