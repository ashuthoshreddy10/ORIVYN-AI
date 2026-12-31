/** What is saved stays, what is deleted goes, and one bad record holds up nothing else: on one phone, on two, and with a new hub. */
import { randomUUID } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { LLMProvider } from '../core/ai';
import { Hub, HubError } from '../core/hub';
import { converse } from '../core/assistant';
import { migrate } from '../core/db';
import { createBackup, exportZip, restoreBackup } from '../core/backup';
import { saveDraft, type Draft } from '../core/extract';
import { derivedId, isOpenId, markOf, newKey, sealedId } from '../core/ids';
import { embedPending, enrich, indexText, itemText, repairPassages, reviewPending, storeParsed } from '../core/pipeline';
import { Repo, type Change, type OutOp } from '../core/repo';
import { CHILDREN, KINDS, quotedItems, type Citation, type Kind } from '../core/schema';
import { search } from '../core/search';
import { SyncEngine } from '../core/sync';
import { acceptSuggestion, completeTask, reopenTask } from '../core/tasks';
import { promisedToMe, settlePromise } from '../core/week';
import { memoryFiles, newRepo, nodeDb, note } from './helpers';

const CHILDREN_OF: Partial<Record<Kind, [Kind, string][]>> = {};
for (const [parent, list] of Object.entries(CHILDREN)) for (const [child, fk] of list) (CHILDREN_OF[child] ??= []).push([parent as Kind, fk]);

// --- a hub in memory ------------------------------------------------------------------------------------------------------

/** The rules of hub/orivyn/sync.py that matter here. hub/tests has the tests of the hub itself. */
function newHub(older = false) {
  const rows = new Map<string, Required<Change>>(), files = new Map<string, number>(), sent: OutOp[] = [], uploads: string[] = [], started: string[] = [];
  const refuse = new Map<string, [number, string]>(); // files the hub does not take
  let seq = 0, keys: string[] = [];
  const limits: Record<string, number> = { title: 300, source_url: 2048, name: 255 };
  const drop = (r: Required<Change>, stamp: string) => {
    for (const [kind, fk] of CHILDREN[r.kind] ?? []) for (const c of rows.values()) if (c.kind === kind && c.fields[fk] === r.id && !c.deleted) drop(c, stamp);
    Object.assign(r, { deleted: true, fields: Object.fromEntries((CHILDREN_OF[r.kind] ?? []).map(([, fk]) => [fk, r.fields[fk]])), clock: { deleted: stamp }, seq: ++seq });
    if (r.kind === 'mention') forget(r.fields.entity_id);
  };
  /** A name that no note mentions any more: the row stays, empty and without a clock. */
  const forget = (id: unknown) => {
    const r = rows.get(`entity:${String(id)}`);
    if (r && !older && !r.deleted && ![...rows.values()].some((m) => m.kind === 'mention' && !m.deleted && m.fields.entity_id === id) && Object.keys(r.clock).length) Object.assign(r, { fields: {}, clock: {}, seq: ++seq });
  };
  const apply = (o: OutOp): { status: string; reason?: string } => {
    for (const [f, v] of Object.entries(o.fields)) {
      if (typeof v === 'string' && v.length > (limits[f] ?? Infinity)) return { status: 'rejected', reason: `${f} has an invalid value` };
      const parent = { item_id: 'item', entity_id: 'entity', conversation_id: 'conversation' }[f];
      if (parent && v && !rows.has(`${parent}:${v as string}`)) return { status: 'rejected', reason: `missing ${parent}` };
    }
    const key = `${o.kind}:${o.id}`, cur = rows.get(key);
    if (cur?.deleted) return { status: o.deleted ? 'applied' : 'conflict' };
    const row = cur ?? { kind: o.kind, id: o.id, deleted: false, clock: {}, fields: {}, seq: 0 };
    rows.set(key, row);
    if (o.deleted) { drop(row, o.clock); return { status: 'applied' }; }
    if (!cur) for (const [, fk] of CHILDREN_OF[o.kind] ?? []) if (!o.fields[fk]) { rows.delete(key); return { status: 'rejected', reason: `${fk} is required` }; }
    // A hub from before 31 December 2026 takes what belongs to a deleted note.
    const lost = (CHILDREN_OF[o.kind] ?? []).some(([parent, fk]) => rows.get(`${parent}:${String(o.fields[fk])}`)?.deleted) || quotedItems(o.fields.citations).some((id) => rows.get(`item:${id}`)?.deleted);
    if (lost && !older) { if (!cur) rows.delete(key); if (o.kind === 'mention') forget(o.fields.entity_id); return { status: 'conflict', reason: 'deleted' }; }
    if (o.kind === 'entity' && o.fields.name === '' && !older) { if (cur) forget(o.id); else rows.delete(key); return { status: 'applied' }; }
    for (const [f, v] of Object.entries(o.fields)) if (o.clock > (row.clock[f] ?? '')) { row.clock[f] = o.clock; row.fields[f] = v; }
    row.seq = ++seq;
    return { status: 'applied' };
  };
  /** What the hub itself writes. */
  const say = (r: Required<Change>, fields: Record<string, unknown>) => {
    const stamp = `${String(Date.now() + 1).padStart(13, '0')}-0000-hub`;
    Object.assign(r, { seq: ++seq, clock: { ...r.clock, ...Object.fromEntries(Object.keys(fields).map((f) => [f, stamp])) }, fields: { ...r.fields, ...fields } });
  };
  const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  const no = (status: number, message: string) => answer(status, { error: { code: 'no', message } });
  const fetcher = async (url: string, init: Record<string, unknown>) => {
    const path = new URL(url).pathname, id = path.split('/')[3]!;
    if (path === '/v1/me/ids' && !older) {
      const had = keys;
      keys = [...new Set([...keys, ...(JSON.parse(init.body as string) as { keys: string[] }).keys])];
      if (!keys.length) keys = [newKey()];
      const seal = (id: unknown) => (isOpenId(id) ? sealedId(keys[0]!, id) : id);
      if (!had.length) for (const [k, r] of [...rows]) { rows.delete(k); r.id = seal(r.id) as string; for (const f of ['entity_id', 'series_id']) if (r.fields[f]) r.fields[f] = seal(r.fields[f]); if (Array.isArray(r.fields.citations)) r.fields.citations = (r.fields.citations as Citation[]).map((c) => ({ ...c, id: seal(c.id) })); rows.set(`${r.kind}:${r.id}`, r); }
      return answer(200, { keys });
    }
    if (path === '/v1/sync' && keys.length) return no(426, 'Update ORIVYN on this phone.');
    if (path === '/v2/sync' && !older && (!keys.length || (JSON.parse(init.body as string) as { ids: string }).ids !== markOf(keys))) return answer(409, { error: { code: 'ids', message: 'keys' } });
    if (path === '/v1/sync' || (path === '/v2/sync' && !older)) {
      if (/\\ud[89a-f]|\\u0000/i.test(init.body as string)) return no(500, 'Something went wrong on the hub.'); // Postgres cannot store these
      const { cursor, ops } = JSON.parse(init.body as string) as { cursor: number; ops: OutOp[] };
      sent.push(...ops);
      const results = ops.map((o) => ({ op_id: o.op_id, ...apply(o) }));
      return answer(200, { results, changes: structuredClone([...rows.values()].filter((r) => r.seq > cursor).sort((a, b) => a.seq - b.seq)), cursor: seq, more: false });
    }
    if (path.endsWith('/content')) {
      uploads.push(id);
      const r = rows.get(`attachment:${id}`), bad = refuse.get(id);
      if (!r || r.deleted) return no(404, 'That file does not exist.');
      if (bad) return no(...bad);
      files.set(id, (init.body as Uint8Array).length);
      say(r, { uploaded: true });
      return answer(200, {});
    }
    if (path.endsWith('/process')) {
      started.push(id);
      const r = rows.get(`item:${id}`);
      if (!r || r.deleted) return no(404, 'That item does not exist.');
      say(r, { status: 'processing' });
      return answer(202, {});
    }
    return no(404, path);
  };
  const live = (kind: Kind) => [...rows.values()].filter((r) => r.kind === kind && !r.deleted);
  return { rows, files, sent, uploads, started, refuse, fetcher, live, update: () => { older = false; }, forgetKeys: () => { keys = []; } };
}
type FakeHub = ReturnType<typeof newHub>;
const client = (hub: FakeHub) => new Hub({ url: 'http://localhost', email: '', access_token: 'a', refresh_token: 'r', user_id: '', device_id: '' }, hub.fetcher, () => undefined);

async function phone(hub?: FakeHub, now?: () => number) {
  const repo = await newRepo(now), files = memoryFiles(), kicked = { n: 0 };
  const p = { repo, files, kicked, engine: null as SyncEngine | null, sync: () => p.engine!.run(), async join(h: FakeHub) { await repo.connect(); p.engine = new SyncEngine(repo, client(h), files); await p.sync(); } };
  repo.subscribe(() => { kicked.n++; }); // the app starts a round after every one of these
  if (hub) await p.join(hub);
  return p;
}
async function photo(p: Awaited<ReturnType<typeof phone>>, status: 'queued' | 'ready' = 'queued', size = 3): Promise<{ item: string; file: string }> {
  const item = await p.repo.put('item', null, { kind: 'photo', title: 'Photo', status }), file = await p.repo.put('attachment', null, { item_id: item, name: 'a.jpg', mime: 'image/jpeg', size, sha256: 'x', ord: 0 });
  p.files.data.set(file, new Uint8Array(size));
  await p.repo.db.run('INSERT INTO file VALUES (?, ?)', [file, file]);
  return { item, file };
}
const edit = async (repo: Repo, id: string, body: string) => { await repo.put('item', id, { body }); await indexText(repo, id); };
const open = (repo: Repo) => repo.list('task', 'done_at IS NULL');
const model = (json: LLMProvider['json']): LLMProvider => ({ place: 'hub', label: 'test', budget: 7000, json, async *stream() { yield ''; } });
const nothing = { title: null, summary: null, category: null, tasks: [], facts: [], entities: [], expense: null, subscription: null };

// --- finding 2 ------------------------------------------------------------------------------------------------------------

describe('a repeating task', () => {
  const now = new Date(2026, 11, 23, 9);
  const plants = (repo: Repo) => repo.put('task', null, { title: 'Water plants', due_date: '2026-12-22', recurrence: 'daily' });

  it('comes back each time it is done, also after "undo"', async () => {
    const repo = await newRepo(), id = await plants(repo);
    for (let i = 0; i < 3; i++) {
      await completeTask(repo, id, now);
      expect((await open(repo)).map((t) => [t.title, t.due_date, t.series_id])).toEqual([['Water plants', '2026-12-23', id]]);
      await reopenTask(repo, id);
      expect((await open(repo)).map((t) => t.id)).toEqual([id]);
    }
  });

  it('is there once on every phone after undo and redo', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), id = await plants(a.repo);
    await a.sync(); await b.sync();
    await completeTask(a.repo, id, now); await a.sync(); await b.sync();
    await reopenTask(a.repo, id); await completeTask(a.repo, id, now);
    await completeTask(b.repo, id, now); // the other phone has nothing new to do
    await a.sync(); await b.sync(); await a.sync();
    const [x, y] = [await open(a.repo), await open(b.repo)];
    expect(x.map((t) => t.due_date)).toEqual(['2026-12-23']);
    expect(y).toEqual(x);
  });
});

// --- finding 3 ------------------------------------------------------------------------------------------------------------

describe('a note that is edited', () => {
  const part = (word: string) => `${word} `.repeat(120).trim(), long = [part('alder'), part('birch'), part('cedar')].join('\n\n');
  const whole = async (repo: Repo, id: string, body: string) => {
    expect((await itemText(repo, id)).split(/\s+/)).toEqual(body.split(/\s+/));
    const ords = (await repo.list('chunk', 'item_id = ?', [id], 'ORDER BY ord')).map((c) => c.ord);
    expect(ords).toEqual(ords.map((_, i) => i)); // each place once
  };

  it('keeps every passage when it gets shorter and then longer again', async () => {
    const repo = await newRepo(), id = await note(repo, 'Trees', long);
    for (let i = 0; i < 3; i++) {
      await edit(repo, id, 'Only this.'); await whole(repo, id, 'Only this.');
      await edit(repo, id, long); await whole(repo, id, long);
      expect((await search(repo, 'cedar')).length).toBeGreaterThan(0);
    }
  });

  it('is the same on the second phone, with no passage twice', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), id = await note(a.repo, 'Trees', long);
    await a.sync(); await edit(a.repo, id, 'Only this.'); await edit(a.repo, id, long); await a.sync(); await b.sync();
    await whole(b.repo, id, long);
    await edit(b.repo, id, `${long}\n\n${part('damson')}`); await b.sync(); await a.sync();
    for (const p of [a, b]) await whole(p.repo, id, `${long}\n\n${part('damson')}`);
  });

  it('gets its suggestions and details back when the words come back', async () => {
    const repo = await newRepo(), body = 'I need to call the bank by 5 January 2027. The total is $40.00.', id = await note(repo, 'Bank', body);
    const found = async () => [(await repo.list('suggestion', "state = 'pending'")).map((s) => s.quote), (await repo.list('fact')).map((f) => f.norm).sort()];
    const first = await found();
    expect(first[0]).toHaveLength(1); expect(first[1]!.length).toBeGreaterThan(0);
    await edit(repo, id, 'Nothing to do.'); expect(await found()).toEqual([[], []]);
    await edit(repo, id, body); expect(await found()).toEqual(first);
  });

  it('gets back what the model found, and the people in it', async () => {
    const repo = await newRepo(), body = 'Lena wrote about the garden. The roof wants a look before the winter.', id = await note(repo, 'Letter', body);
    const llm = model(async () => ({ ...nothing, tasks: [{ title: 'Look at the roof', due: null, quote: 'The roof wants a look before the winter.' }], entities: [{ name: 'Lena', type: 'person' }] }));
    const found = async () => [(await repo.list('suggestion', "state = 'pending'")).map((s) => (s.payload as { title: string }).title), await repo.count('mention'), (await repo.list('entity')).map((e) => e.name)];
    await enrich(repo, llm); const first = await found();
    expect(first).toEqual([['Look at the roof'], 1, ['Lena']]);
    await edit(repo, id, `${body} Thanks!`); // only the quick rules have read this version yet
    await enrich(repo, llm); expect(await found()).toEqual(first);
  });

  it('does not bring back what the person has answered or removed', async () => {
    const repo = await newRepo(), body = 'I need to call the bank tomorrow. Lena wrote about the garden.', id = await note(repo, 'Bank', body);
    const llm = model(async () => ({ ...nothing, entities: [{ name: 'Lena', type: 'person' }] }));
    await enrich(repo, llm);
    await repo.put('suggestion', (await repo.list('suggestion'))[0]!.id, { state: 'dismissed' });
    await repo.remove('entity', (await repo.list('entity'))[0]!.id);
    await edit(repo, id, 'Empty.'); await edit(repo, id, body); await enrich(repo, llm);
    expect((await repo.list('suggestion')).map((s) => s.state)).toEqual(['dismissed']);
    expect([await repo.count('entity'), await repo.count('mention')]).toEqual([0, 0]);
  });

  it.each(['rejected', 'confirmed'] as const)('keeps a detail %s, also when another phone that has not heard of it edits the note', async (state) => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), body = 'The plumber was here. The total is 80.52 dollars.', id = await note(a.repo, 'Plumber', body);
    await a.sync(); await b.sync();
    const marks = async (p: typeof a) => (await p.repo.list('fact', 'item_id = ?', [id])).map((f) => [f.norm, f.state]), [fact] = await a.repo.list('fact', 'item_id = ?', [id]);
    await a.repo.put('fact', fact!.id, { state });
    for (const more of ['One.', 'One. Two.']) { await edit(a.repo, id, `${body} ${more}`); expect(await marks(a)).toEqual([['8052 USD', state]]); }
    await edit(b.repo, id, `${body} Three.`); // before it hears of the answer
    await a.sync(); await b.sync(); await a.sync();
    for (const p of [a, b]) expect(await marks(p)).toEqual([['8052 USD', state]]);
    await edit(b.repo, id, 'The total is 90 dollars.'); expect(await marks(b)).toContainEqual(['9000 USD', 'unverified']); // another amount is a new detail
  });

  it('that lost passages before this was repaired gets them back, once', async () => {
    const repo = await newRepo(), id = await note(repo, 'Trees', long), whole1 = await note(repo, 'Whole', long);
    for (const c of await repo.list('chunk', 'item_id = ? AND ord > 0', [id])) await repo.remove('chunk', c.id); // as older versions left it
    const untouched = (await repo.list('chunk', 'item_id = ?', [whole1])).map((c) => c.id);
    expect(await repairPassages(repo)).toBe(1);
    await whole(repo, id, long);
    expect((await repo.list('chunk', 'item_id = ?', [whole1])).map((c) => c.id)).toEqual(untouched);
    expect(await repairPassages(repo)).toBe(0);
  });
});

// --- finding 5 -----------------------------------------------------------------------------------------------------

describe('files on their way to the hub', () => {
  it('a file the hub refuses is sent once, and the others arrive', async () => {
    const hub = newHub(), a = await phone(hub), bad = await photo(a, 'queued', 1), good = await photo(a);
    hub.refuse.set(bad.file, [413, 'Files can be up to 50 MB.']);
    await a.sync();
    expect(await a.repo.get('item', bad.item)).toMatchObject({ status: 'failed', error: 'Files can be up to 50 MB.' });
    a.kicked.n = 0;
    for (let i = 0; i < 4; i++) await a.sync();
    expect(hub.uploads).toEqual([bad.file, good.file]);
    expect(a.kicked.n).toBe(0); // nothing that would start another round
    expect(hub.started).toEqual([good.item]);
  });

  it('"Try again" sends it once more', async () => {
    const hub = newHub(), a = await phone(hub), { item, file } = await photo(a);
    hub.refuse.set(file, [413, 'Too large.']); await a.sync(); await a.sync();
    await a.repo.put('item', item, { status: 'queued', error: null, engine: null }); // what the button does
    await a.sync(); await a.sync();
    expect(hub.uploads).toEqual([file, file]);
    hub.refuse.clear(); await a.repo.put('item', item, { status: 'queued', error: null, engine: null }); await a.sync();
    expect([hub.files.has(file), hub.started]).toEqual([true, [item]]);
    expect(await a.repo.refused()).toEqual([]); // it is on the hub now
  });

  it('a refused original does not spoil an item that was read on the phone', async () => {
    const hub = newHub(), a = await phone(hub), { item, file } = await photo(a, 'ready');
    hub.refuse.set(file, [415, 'This type of file is not supported.']); await a.sync();
    expect(await a.repo.get('item', item)).toMatchObject({ status: 'ready', error: 'This type of file is not supported.' });
  });

  it('a file that is gone from the phone holds up nothing else', async () => {
    const hub = newHub(), a = await phone(hub), gone = await photo(a, 'queued', 1), good = await photo(a);
    a.files.data.delete(gone.file);
    await a.sync(); await a.sync();
    expect([...hub.files.keys()]).toEqual([good.file]);
    expect(await a.repo.get('item', gone.item)).toMatchObject({ status: 'failed', error: expect.stringMatching(/phone/) });
  });

  it('a busy hub is not a refusal: the file goes later', async () => {
    const hub = newHub(), a = await phone(hub), { file } = await photo(a);
    hub.refuse.set(file, [503, 'Busy.']);
    await expect(a.sync()).rejects.toMatchObject({ status: 503 });
    hub.refuse.clear(); await a.sync();
    expect(hub.files.has(file)).toBe(true);
  });

});

// --- finding 6 ------------------------------------------------------------------------------------------------------------

describe('a phone that gets another hub', () => {
  it('sends it the files that the earlier hub already had', async () => {
    const first = newHub(), a = await phone(first), { file } = await photo(a);
    await a.sync();
    expect((await a.repo.get('attachment', file))!.uploaded).toBe(true);
    await a.repo.disconnect();
    const second = newHub(); await a.join(second);
    expect([...second.files.keys()]).toEqual([file]);
    expect(second.sent.filter((o) => 'uploaded' in o.fields)).toEqual([]); // only a hub can say what it has
    await a.repo.disconnect(); await a.join(second);
    expect(second.uploads).toEqual([file]); // the same hub again: it has it
  });
});

// --- finding 7 ------------------------------------------------------------------------------------------------------------

describe('what is deleted while the phone has no hub', () => {
  it('is deleted on the hub and on the other phone after connecting again', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), id = await note(a.repo, 'Secret', 'Private words.'), kept = await note(a.repo, 'Kept', 'Still here.');
    await a.sync(); await b.sync();
    await a.repo.disconnect(); await a.repo.remove('item', id);
    await a.join(hub); await b.sync();
    expect(hub.live('item').map((r) => r.id)).toEqual([kept]);
    expect(JSON.stringify([...hub.rows.values()])).not.toContain('Private');
    for (const p of [a, b]) expect((await p.repo.list('item')).map((i) => i.id)).toEqual([kept]);
  });

  it('is deleted too when the deletion was still waiting while the phone was disconnected', async () => {
    const hub = newHub(), a = await phone(hub), id = await a.repo.put('task', null, { title: 'Old' });
    await a.sync(); await a.repo.remove('task', id);
    await a.repo.disconnect(); await a.join(hub);
    expect(hub.live('task')).toEqual([]);
  });

  it('reaches the hub before what refers to it, so that an accepted task is not lost with a new hub', async () => {
    const a = await phone(), item = await note(a.repo, 'Plan', 'Text.'), task = await a.repo.put('task', null, { title: 'Stays', item_id: item });
    await a.repo.remove('item', item);
    const hub = newHub(); await a.join(hub);
    expect(hub.live('task').map((r) => r.id)).toEqual([task]);
  });

  it('carries only ids, never words', async () => {
    const a = await phone(), id = await note(a.repo, 'Secret', 'I need to call Zebediah by Friday.');
    await a.repo.remove('item', id); await a.repo.connect();
    const ops = await a.repo.outbox(100);
    expect(ops.find((o) => o.id === id)).toMatchObject({ kind: 'item', deleted: true, fields: {} });
    expect(JSON.stringify(ops)).not.toMatch(/Secret|Zebediah/);
  });
});

// --- finding 12 -----------------------------------------------------------------------------------------------------------

describe('a deleted note', () => {
  const secret = 'I need to call Zebediah by 5 January 2027. The code is 4711.', trace = /Zebediah|Hideout|(?<![\w-])4711(?![\w-])/;
  /** Every table of the phone, not only what a screen shows. */
  const everything = async (repo: Repo) => JSON.stringify(await Promise.all([...KINDS, 'outbox', 'kv', 'search', 'search_ref', 'file'].map((k) => repo.db.all(`SELECT * FROM "${k}"`))));
  /** What the search index itself has on disk: a word that no search finds may still be in it. */
  const index = async (repo: Repo) => (await repo.db.all<{ block: Uint8Array }>('SELECT block FROM search_data')).map((r) => Buffer.from(r.block).toString('latin1')).join(' ');
  const clean = async (p: Awaited<ReturnType<typeof phone>>) => {
    expect(await everything(p.repo)).not.toMatch(trace);
    expect(await index(p.repo)).not.toMatch(/zebediah|4711|hideout/);
    const items = (await p.repo.list('item')).map((i) => i.id), indexed = [...(await p.repo.allVectors()).values()].map((v) => v.item);
    expect([await search(p.repo, 'Zebediah'), indexed.filter((i) => !items.includes(i)), await p.repo.refused()]).toEqual([[], [], []]);
  };
  const cited = (item: string): Citation[] => [{ n: 1, kind: 'chunk', id: 'x', item_id: item, label: 'Hideout', page: null, t0: null, quote: secret }];

  it.each([['', false], [' and the hub is an older one', true]])('stays deleted on three phones when one was away with its own changes%s', async (_, older) => {
    const hub = newHub(older), a = await phone(hub), b = await phone(hub), c = await phone(hub), id = await note(a.repo, 'Hideout', secret), kept = await note(a.repo, 'Kept', 'Still here.');
    await a.sync(); await b.sync(); await c.sync();
    // b is away: it reads the note again, answers a question from it and adds a file. a deletes the note, also after b's last change.
    await b.repo.put('item', id, { title: 'Hideout 2' }); await edit(b.repo, id, `${secret}\n\n${'Zebediah '.repeat(200)}`); await embedPending(b.repo, { model: 'm', embed: async (t: string[]) => t.map(() => 'AAAA') } as never);
    const chat = await b.repo.put('conversation', null, { title: 'Q' }); await b.repo.put('message', null, { conversation_id: chat, role: 'assistant', content: secret, citations: cited(id) });
    const file = await b.repo.put('attachment', null, { item_id: id, name: 'Hideout.jpg', mime: 'image/jpeg', size: 3, sha256: 'x', ord: 0 }); b.files.data.set(file, new Uint8Array(3)); await b.repo.db.run('INSERT INTO file VALUES (?, ?)', [file, file]);
    const fresh = await note(b.repo, 'New', 'Written while away.');
    await new Promise((r) => setTimeout(r, 5));
    await a.repo.remove('item', id); await a.sync();
    for (let i = 0; i < 2; i++) for (const p of [b, c, a]) await p.sync();
    for (const p of [a, b, c]) { await clean(p).catch((e) => { if (p !== b) throw e; }); expect((await p.repo.list('item')).map((i) => i.id).sort()).toEqual([fresh, kept].sort()); }
    expect((await b.repo.db.all("SELECT value FROM kv WHERE key LIKE 'trash:%'"))).toHaveLength(1); // the app removes that file next
    await b.repo.db.run("DELETE FROM kv WHERE key LIKE 'trash:%'"); await clean(b);
    if (!older) expect(JSON.stringify([...hub.rows.values()])).not.toMatch(trace);
    expect(hub.uploads).toEqual([]);
    // Connecting again sends everything that a phone has.
    for (const p of [c, b]) { await p.repo.disconnect(); await p.join(hub); await clean(p); }
    if (!older) expect(JSON.stringify([...hub.rows.values()])).not.toMatch(trace);
    expect(hub.live('item').map((r) => r.id).sort()).toEqual([fresh, kept].sort());
  });

  it('leaves no word in what waits to be sent', async () => {
    const hub = newHub(), a = await phone(hub), id = await note(a.repo, 'Hideout', secret);
    await a.repo.remove('item', id);
    expect(await everything(a.repo)).not.toMatch(trace);
    await a.sync();
    expect(JSON.stringify(hub.sent)).not.toMatch(trace);
  });

  it('gets nothing back from work that was still going on', async () => {
    const a = await phone(newHub()), id = await note(a.repo, 'Hideout', 'x'), item = (await a.repo.get('item', id))!;
    await a.repo.remove('item', id);
    await storeParsed(a.repo, item, { segments: [{ text: secret, page: null, section: null, source: 'transcript', confidence: null, t0: 0, t1: 1 }], pages: null, lang: null }, null);
    await clean(a);
    expect(await a.repo.count('chunk')).toBe(0);
  });

  it('takes the answers that quote it along, and those that repeat such an answer, but no others', async () => {
    const a = await phone(), id = await note(a.repo, 'Hideout', secret), other = await note(a.repo, 'Garden', 'The roses are red.');
    let at = Date.now() - 1000;
    const chat = await a.repo.put('conversation', null, { title: 'Q' }), say = (content: string, citations: Citation[] | null, role: 'user' | 'assistant' = 'assistant') => a.repo.put('message', null, { conversation_id: chat, role, content, citations, state: 'grounded', created_at: at++ });
    await say('Whom do I call?', null, 'user'); await say(secret, cited(id));
    await say('Red [1]', cited(other).map((c) => ({ ...c, label: 'Garden', quote: 'red' }))); await say('Due today', cited(id).map((c) => ({ ...c, kind: 'task' as const, label: 'Call', quote: '' })));
    const { answer } = await converse('Show my earlier questions', null, { repo: a.repo, llm: null, embedder: null } as never);
    expect(answer.content).toMatch(trace);
    await a.repo.remove('item', id);
    await clean(a);
    expect((await a.repo.list('message')).map((m) => m.content).sort()).toEqual(['Due today', 'Red [1]', 'Show my earlier questions', 'Whom do I call?']);
  });

  it('leaves an id and a time, and that stays', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), id = await note(a.repo, 'Hideout', secret);
    await a.sync(); await b.sync(); await a.repo.remove('item', id); await a.sync(); await b.sync();
    for (const p of [a, b]) for (const k of KINDS) for (const { id: _i, deleted: _d, clock, ...rest } of await p.repo.db.all<Record<string, unknown>>(`SELECT * FROM "${k}" WHERE deleted = 1`)) {
      expect(Object.keys(JSON.parse(clock as string) as object)).toEqual(['deleted']);
      expect(Object.values(rest).every((v) => v === null)).toBe(true);
    }
  });

  it('loses what an earlier version left of it, here and on the hub, and nothing else goes', async () => {
    const hub = newHub(true), a = await phone(hub), id = await note(a.repo, 'Hideout', secret), other = await note(a.repo, 'Garden', 'The roses are red.');
    const chat = await a.repo.put('conversation', null, { title: 'Q' }), say = (item: string, content: string) => a.repo.put('message', null, { conversation_id: chat, role: 'assistant', content, citations: cited(item).map((c) => ({ ...c, label: '', quote: '' })) });
    await say(id, secret); await say(other, 'Red'); await a.sync();
    // As versions until 31 December 2026 did it: only the note itself is marked.
    await a.repo.db.run("UPDATE item SET deleted = 1, title = NULL, body = NULL, summary = NULL, clock = '{\"deleted\":\"1\"}' WHERE id = ?", [id]);
    await a.repo.db.run('DELETE FROM search_ref WHERE ref = ?', [id]); await a.repo.db.run("DELETE FROM search WHERE title = 'Hideout'");
    expect(await a.repo.sweep()).toBeGreaterThan(2);
    await clean(a); expect(await a.repo.sweep()).toBe(0);
    await a.sync();
    expect([hub.live('message').map((m) => m.fields.content), hub.live('chunk').map((c) => c.fields.item_id)]).toEqual([['Red'], [other]]);
    expect([(await a.repo.list('message')).map((m) => m.content), await itemText(a.repo, other)]).toEqual([['Red'], 'The roses are red.']);
  });

  it('does not come back from a backup of this phone, nor from one that a new phone brings to the hub', async () => {
    const hub = newHub(), a = await phone(hub), id = await note(a.repo, 'Hideout', secret), save = async (n: string) => n;
    await a.sync();
    const backup = await createBackup(a.repo, a.files, 'a long passphrase');
    await a.repo.remove('item', id); await a.sync();
    const b = await phone(); await restoreBackup(b.repo, backup, 'a long passphrase', save);
    expect(await b.repo.count('item')).toBe(1); // it cannot know yet
    await b.join(hub);
    await restoreBackup(a.repo, backup, 'a long passphrase', save); await a.sync();
    for (const p of [a, b]) await clean(p);
    expect(JSON.stringify([...hub.rows.values()])).not.toMatch(trace);
  });

  // --- text written in a note that is gone --------------------------------------------------------------------------------

  const later = () => Date.now() + 60_000;
  /** a deletes the note, and b, who does not know, writes on afterwards. */
  async function writtenAfter(hub = newHub()) {
    const a = await phone(hub), b = await phone(hub, later), c = await phone(hub), id = await note(a.repo, 'Trip', 'old');
    await a.sync(); await b.sync(); await c.sync(); await a.repo.remove('item', id);
    await b.repo.writeNote(id, 'Trip', 'old and Zebediah'); await indexText(b.repo, id);
    return { hub, a, b, c, id };
  }
  const elsewhere = async (hub: FakeHub, ...others: Awaited<ReturnType<typeof phone>>[]) => { for (const p of others) { await clean(p); expect(await p.repo.drafts()).toEqual([]); } expect(JSON.stringify([...hub.rows.values()])).not.toMatch(trace); };

  it.each([['the deletion reaches the hub first', true], ['the text reaches the hub and the other phone first', false]])('text written after the deletion stays on that phone alone, when %s', async (_, first) => {
    const { hub, a, b, c, id } = await writtenAfter();
    if (!first) { await b.sync(); await c.sync(); expect((await c.repo.get('item', id))!.body).toMatch(trace); }
    for (let i = 0; i < 2; i++) for (const p of [a, b, c]) await p.sync();
    expect(await b.repo.drafts()).toEqual([{ id, title: 'Trip', body: 'old and Zebediah', at: expect.any(Number) }]);
    await elsewhere(hub, a, c);
    // Nothing on this phone uses it: no list, search, answer, export or backup.
    expect([await b.repo.count('item'), await b.repo.count('chunk'), await b.repo.pending(), (await b.repo.allVectors()).size, await search(b.repo, 'Zebediah')]).toEqual([0, 0, 0, 0, []]);
    expect((await converse('Who is Zebediah?', null, { repo: b.repo, llm: null, embedder: null } as never)).answer.state).toBe('no_evidence');
    const out = Object.values(unzipSync(await exportZip(b.repo, b.files))).map((x) => strFromU8(x)).join(' '), copy = await phone();
    expect(out).not.toContain('old and'); expect(out).toContain('Who is Zebediah?'); // the question is the person's own
    await restoreBackup(copy.repo, await createBackup(b.repo, b.files, 'a long passphrase'), 'a long passphrase', async (n) => n);
    expect([await copy.repo.drafts(), await copy.repo.count('item')]).toEqual([[], 0]);
    // Nor does it leave when everything is sent again.
    await b.repo.disconnect(); await b.join(hub); await b.sync();
    expect([hub.live('item'), (await b.repo.drafts()).length]).toEqual([[], 1]);
  });

  it('that text can be restored as a new note, once, which every phone gets, while the deleted one stays deleted', async () => {
    const { hub, a, b, c, id } = await writtenAfter();
    await a.sync(); await b.sync();
    const made = (await b.repo.restoreDraft(id))!;
    expect([made === id, await b.repo.restoreDraft(id), await b.repo.drafts()]).toEqual([false, null, []]);
    await indexText(b.repo, made); // as the app does
    expect(JSON.stringify([await b.repo.get('item', made), await b.repo.outbox(100)])).not.toContain(id); // nothing ties it to the deleted note
    for (const p of [b, a, c]) { await p.sync(); expect((await p.repo.list('item')).map((i) => [i.id, i.title, i.body])).toEqual([[made, 'Trip', 'old and Zebediah']]); expect(await p.repo.get('item', id)).toBeNull(); }
    // From here on it is a note like any other: found, exported, and in a backup that a new phone can be set up from.
    expect((await search(b.repo, 'Zebediah')).length).toBe(1);
    expect(JSON.parse(strFromU8(unzipSync(await exportZip(b.repo, b.files))['item.json']!))).toMatchObject([{ id: made, body: 'old and Zebediah' }]);
    const copy = await phone(); await restoreBackup(copy.repo, await createBackup(b.repo, b.files, 'a long passphrase'), 'a long passphrase', async (n) => n);
    expect((await copy.repo.list('item')).map((i) => [i.id, i.body])).toEqual([[made, 'old and Zebediah']]);
    await a.repo.remove('item', made); for (const p of [a, b, c]) await p.sync();
    expect(await b.repo.drafts()).toEqual([]); await elsewhere(hub, a, b, c);
  });

  it('or be thrown away for good', async () => {
    const { hub, a, b, c, id } = await writtenAfter();
    await a.sync(); await b.sync(); await b.repo.discardDraft(id);
    for (const p of [b, a, c]) await p.sync();
    await elsewhere(hub, a, b, c);
  });

  it('is lost with the data of the phone, as the app warns: no hub, phone or backup has it', async () => {
    const { hub, a, b, c } = await writtenAfter();
    await a.sync(); await b.sync(); expect((await b.repo.drafts()).length).toBe(1);
    const backup = await createBackup(b.repo, b.files, 'a long passphrase');
    await b.repo.wipe(); await restoreBackup(b.repo, backup, 'a long passphrase', async (n) => n); await b.join(hub);
    for (const p of [a, b, c]) await p.sync();
    await elsewhere(hub, a, b, c);
  });

  it('a note that is deleted while it is open for writing does not swallow the text', async () => {
    const { a, b, id } = await writtenAfter();
    await a.sync(); await b.sync(); await b.repo.discardDraft(id);
    expect(await b.repo.writeNote(id, 'Trip', 'still typing')).toBeNull();
    expect((await b.repo.drafts()).map((d) => d.body)).toEqual(['still typing']);
    expect([await b.repo.count('item'), await b.repo.pending()]).toEqual([0, 0]);
  });

  it('text from before the deletion, a page that was fetched, and what others wrote make no draft', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub, later), id = await note(a.repo, 'Trip', 'old'), link = await a.repo.put('item', null, { kind: 'link', title: 'Page', body: '', status: 'ready' }), read = await note(a.repo, 'Read', 'only read there');
    await a.sync(); await b.sync(); await b.repo.put('item', link, { body: 'the page' }); await b.repo.put('item', read, { summary: 'By the machine' });
    const c = await phone(hub); await c.repo.writeNote(id, 'Trip', 'before'); await new Promise((r) => setTimeout(r, 5));
    for (const i of [id, link, read]) await a.repo.remove('item', i);
    for (let i = 0; i < 2; i++) for (const p of [a, b, c]) { await p.sync(); expect(await p.repo.drafts()).toEqual([]); }
    expect(hub.live('item')).toEqual([]);
  });

  // --- wrong clocks -------------------------------------------------------------------------------------------------------

  const DAY = 86_400_000, off = [-3650, -1, 0, 1, 3650];
  it.each(off.flatMap((x) => off.map((y) => [x, y])))('no clock brings it back: %i days wrong where it is deleted, %i where it is changed', async (x, y) => {
    for (const first of [true, false]) {
      const hub = newHub(), a = await phone(hub, () => Date.now() + x * DAY), b = await phone(hub, () => Date.now() + y * DAY), c = await phone(hub), id = await note(c.repo, 'Hideout', secret);
      for (const p of [c, a, b]) await p.sync();
      await b.repo.writeNote(id, 'Hideout', `${secret} More.`); await indexText(b.repo, id);
      await a.repo.remove('item', id);
      if (!first) await b.sync();
      for (let i = 0; i < 2; i++) for (const p of [a, b, c]) await p.sync();
      await b.repo.disconnect(); await b.join(hub); for (const p of [a, c]) await p.sync();
      expect([hub.live('item'), await a.repo.count('item'), await b.repo.count('item'), await c.repo.count('item')]).toEqual([[], 0, 0, 0]);
      // At most the phone it was written on keeps the text aside. That is all a wrong clock can decide.
      const kept = await b.repo.drafts(); expect(kept.length).toBeLessThan(2); for (const d of kept) await b.repo.discardDraft(d.id);
      await elsewhere(hub, a, b, c);
    }
  });

  // Which of the two an edit counts as is all that the clocks decide. `before` and `after` say whether a text really written then is kept aside.
  it.each([
    ['both clocks are right', 0, 0, false, true],
    ['both are a day fast', 1, 1, false, true],
    ['the writer is a day fast: a text from before is kept too', 0, 1, true, true],
    ['the writer is ten years fast: a text from before is kept too', 0, 3650, true, true],
    ['the writer is a day slow: a text from after is lost', 0, -1, false, false],
    ['the writer is ten years slow: a text from after is lost', 0, -3650, false, false],
    ['the deleter is a day fast: a text from after is lost', 1, 0, false, false],
    ['the deleter is ten years fast: a text from after is lost', 3650, 0, false, false],
    ['the deleter is a day slow: a text from before is kept too', -1, 0, true, true],
    ['the deleter is ten years slow: a text from before is kept too', -3650, 0, true, true],
  ])('an edit from before or after the deletion, when %s', async (_, x, y, before, after) => {
    for (const [late, kept] of [[false, before], [true, after]] as const) for (const first of [true, false]) {
      let time = Date.now();
      const hub = newHub(), a = await phone(hub, () => time + x * DAY), b = await phone(hub, () => time + y * DAY), c = await phone(hub, () => time), id = await note(c.repo, 'Hideout', secret);
      for (const p of [c, a, b]) await p.sync();
      const write = () => b.repo.writeNote(id, 'Hideout', `${secret} More.`), remove = () => a.repo.remove('item', id);
      for (const step of late ? [remove, write] : [write, remove]) { time += 3_600_000; await step(); }
      time += 3_600_000;
      for (let i = 0; i < 3; i++) for (const p of first ? [a, b, c] : [b, a, c]) await p.sync();
      expect((await b.repo.drafts()).map((d) => d.body)).toEqual(kept ? [`${secret} More.`] : []);
      // Whichever it was, the note itself is gone everywhere, and stays so when the text is restored.
      for (const p of [a, b, c]) { expect(await p.repo.get('item', id)).toBeNull(); expect(await p.repo.count('item')).toBe(0); }
      expect(hub.live('item')).toEqual([]); await elsewhere(hub, a, c);
      if (!kept) continue;
      const made = await b.repo.restoreDraft(id); for (const p of [b, a, c]) await p.sync();
      expect(hub.live('item').map((r) => r.id)).toEqual([made]);
      for (const p of [a, b, c]) { expect(await p.repo.get('item', id)).toBeNull(); expect((await p.repo.list('item')).map((i) => i.id)).toEqual([made]); }
    }
  });

  // --- names --------------------------------------------------------------------------------------------------------------

  const draft = (...names: string[]) => ({ suggestions: [], facts: [], entities: names.map((name) => ({ name, type: 'person' })) }) as unknown as Draft;
  const names = async (p: { repo: Repo }) => (await p.repo.db.all<{ name: string }>('SELECT name FROM entity WHERE deleted = 0 ORDER BY name')).map((e) => e.name);
  const mentions = async (p: { repo: Repo }, title: string, ...who: string[]) => { const id = await note(p.repo, title, 'x'); await saveDraft(p.repo, (await p.repo.get('item', id))!, draft(...who), p.repo.clock.next()); return id; };

  it('names go with the last note that has them, on every phone and the hub, and come back with a new one', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), c = await phone(hub), one = await mentions(a, 'One', 'Zebediah', 'Ruth'), two = await mentions(a, 'Two', 'Ruth');
    const all = async () => { for (let i = 0; i < 2; i++) for (const p of [a, b, c]) await p.sync(); return Promise.all([a, b, c].map(names)); }, onHub = () => hub.live('entity').map((e) => e.fields.name).filter(Boolean).sort();
    expect(await all()).toEqual(Array(3).fill(['Ruth', 'Zebediah']));
    await a.repo.remove('item', one);
    expect(await all()).toEqual(Array(3).fill(['Ruth'])); expect(onHub()).toEqual(['Ruth']); await elsewhere(hub, a, b, c);
    // b was away while the last note with Ruth was deleted, and has written a note about her.
    const three = await mentions(b, 'Three', 'Ruth'); await a.repo.remove('item', two); await a.sync(); await c.sync();
    expect([await names(a), await names(c), onHub()]).toEqual([[], [], []]);
    expect(await all()).toEqual(Array(3).fill(['Ruth'])); expect(onHub()).toEqual(['Ruth']);
    for (const p of [a, c]) expect(await p.repo.count('mention', 'item_id = ?', [three])).toBe(1);
    await mentions(c, 'Four', 'Zebediah'); expect(await all()).toEqual(Array(3).fill(['Ruth', 'Zebediah'])); // it was deleted, not forbidden
  });

  it('a name whose note is deleted between two rounds does not stay on the hub, and the hub tells a phone that still has it', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), id = await note(a.repo, 'Hideout', 'x'); await a.sync(); await b.sync();
    await saveDraft(b.repo, (await b.repo.get('item', id))!, draft('Zebediah'), b.repo.clock.next());
    const [first] = await b.repo.outbox(1); expect(first!.kind).toBe('entity'); // the round ends here: the hub has the name, and not yet who mentions it
    await client(hub).sync(0, [first!], b.repo.mark); await b.repo.ack([first!.n]); await a.sync(); expect(await names(a)).toEqual(['Zebediah']);
    await a.repo.remove('item', id); await a.sync(); expect(JSON.stringify([...hub.rows.values()])).toMatch(/Zebediah/);
    for (const p of [b, a]) await p.sync();
    await elsewhere(hub, a, b); expect([await names(a), await names(b)]).toEqual([[], []]);
  });

  it('a name the person removed stays removed, and one that only a late reading found is not kept', async () => {
    const a = await phone(), id = await mentions(a, 'One', 'Zebediah'), item = (await a.repo.get('item', id))!, [who] = await a.repo.list('entity');
    await a.repo.remove('entity', who!.id); await saveDraft(a.repo, item, draft('Zebediah'), a.repo.clock.next());
    expect(await names(a)).toEqual([]);
    await a.repo.remove('item', id); await saveDraft(a.repo, item, draft('Hideout'), a.repo.clock.next());
    expect(await names(a)).toEqual([]); await clean(a);
  });

  it('names that earlier versions left, and those in a backup, go too', async () => {
    const a = await phone(), id = await mentions(a, 'One', 'Zebediah', 'Ruth'); await mentions(a, 'Two', 'Ruth');
    const backup = await createBackup(a.repo, a.files, 'a long passphrase'), [who] = await a.repo.list('entity', "name = 'Zebediah'");
    await a.repo.remove('item', id);
    await a.repo.db.run('INSERT INTO entity (id, name, type, clock) VALUES (?, ?, ?, ?)', [who!.id, 'Zebediah', 'person', '{"name":"1"}']);
    const app = await Repo.open(a.repo.db); await app.sweep();
    expect(await names({ repo: app })).toEqual(['Ruth']);
    await restoreBackup(app, backup, 'a long passphrase', async (n) => n);
    expect(await names({ repo: app })).toEqual(['Ruth']);
  });

  // --- answers ------------------------------------------------------------------------------------------------------------

  it('takes answers along that were made from it without saying so, and those that build on them', async () => {
    const a = await phone(), id = await note(a.repo, 'Hideout', 'Zebediah meets the plumber on Monday.'), other = await note(a.repo, 'Garden', 'The plumber fixes the garden tap.'), now = new Date();
    const replies = ['The plumber fixes the garden tap, says Zebediah [2].', 'He is Zebediah [1].'], llm: LLMProvider = { place: 'hub', label: 'test', budget: 7000, json: async () => ({ answers: true }), async *stream() { yield replies.shift()!; } };
    const d = { repo: a.repo, llm, embedder: null, now } as never, { conversation, answer } = await converse('What does the plumber do?', null, d);
    expect(answer.citations.map((c) => c.item_id)).toHaveLength(1); // the person sees only what it cites
    const [said] = await a.repo.list('message', "role = 'assistant'");
    expect(new Set(quotedItems(said!.citations))).toEqual(new Set([id, other]));
    await converse('And when is it?', conversation, d);
    const quoted = (await a.repo.list('message', "role = 'assistant'", [], 'ORDER BY created_at')).map((m) => quotedItems(m.citations).includes(id));
    expect(quoted).toEqual([true, true]);
    await a.repo.remove('item', id);
    expect((await a.repo.list('message', '1=1', [], 'ORDER BY created_at')).map((m) => m.content)).toEqual(['What does the plumber do?', 'And when is it?']);
    await clean(a);
  });

  it('is gone from a search index that an earlier version left', async () => {
    const db = nodeDb(); await migrate(db); await db.exec("INSERT INTO search(search, rank) VALUES('secure-delete', 0)");
    const old = await Repo.open(db), id = await note(old, 'Hideout', secret); await note(old, 'Garden', 'The roses are red.');
    await old.remove('item', id); expect(await index(old)).toMatch(/zebediah/); // no search finds it, but it is there
    await db.exec('PRAGMA user_version = 2'); await migrate(db);
    const a = await Repo.open(db); expect(await index(a)).not.toMatch(/zebediah|4711/); expect(await search(a, 'roses')).toHaveLength(1);
  });
});

// --- finding 8 ------------------------------------------------------------------------------------------------------------

describe('half an emoji', () => {
  const half = 'x'.repeat(79) + '\ud83d\ude00'.slice(0, 1);

  it('is never saved or sent, in a text or inside a payload', async () => {
    const hub = newHub(), a = await phone(hub);
    const id = await a.repo.put('item', null, { kind: 'note', title: half, body: `${half}\0 and \ud83d\ude00`, status: 'ready' });
    await a.repo.put('suggestion', null, { item_id: id, type: 'task', payload: { title: half, due_date: null, due_time: null }, state: 'pending' } as never);
    const good = await a.repo.put('task', null, { title: 'Fine 😀' });
    await a.sync();
    expect([await a.repo.pending(), hub.live('item').length, hub.live('suggestion').length, hub.rows.get(`task:${good}`)!.fields.title]).toEqual([0, 1, 1, 'Fine 😀']);
    expect((await a.repo.get('item', id))!.body).toBe(`${'x'.repeat(79)} and 😀`);
  });

  it('that already waits from an older version no longer stops everything behind it', async () => {
    const hub = newHub(), a = await phone(hub), id = randomUUID();
    await a.repo.db.run("INSERT INTO outbox (op_id, kind, id, clock, fields) VALUES (?, 'task', ?, ?, ?)", [randomUUID(), id, a.repo.clock.next(), JSON.stringify({ title: half })]);
    const good = await a.repo.put('task', null, { title: 'Fine' });
    await a.sync();
    expect(hub.live('task').map((r) => r.id).sort()).toEqual([id, good].sort());
  });

  it('does not come from cutting a long text into passages', async () => {
    const repo = await newRepo(), text = `${'a'.repeat(899)}😀${'b'.repeat(900)}`, id = await note(repo, 'Long', text);
    expect((await itemText(repo, id)).replace(/\n/g, '')).toBe(text);
  });
});

// --- finding 9 ------------------------------------------------------------------------------------------------------------

describe('a note the model cannot cope with', () => {
  const two = async () => { const repo = await newRepo(); return { repo, good: await note(repo, 'Good', 'The good note about the garden and the roof.', 1000), hard: await note(repo, 'Hard', 'The hard note about many many other things.', 2000) }; };
  const reads = (seen: string[], fail: () => never) => model(async (m) => { const hard = m[1]!.content.includes('hard note'); seen.push(hard ? 'hard' : 'good'); if (hard) fail(); return nothing; });

  it('keeps the reading of the rules when the answer cannot be read, and the next note has its turn', async () => {
    const { repo, good, hard } = await two(), seen: string[] = [], llm = reads(seen, () => JSON.parse('{"title": "cut o') as never);
    for (let i = 0; i < 3; i++) await enrich(repo, llm, 1).catch(() => undefined);
    expect(seen).toEqual(['hard', 'good']);
    expect([(await repo.get('item', hard))!.engine, (await repo.get('item', good))!.engine]).toEqual(['rules', 'hub']);
    await edit(repo, hard, 'The hard note, much shorter than it was.'); await enrich(repo, llm, 1).catch(() => undefined);
    expect(seen).toEqual(['hard', 'good', 'hard']); // a new text is a new chance
  });

  it('lets the others go first when the hub fails on it, and is not given up', async () => {
    const { repo, good, hard } = await two(), seen: string[] = [], llm = reads(seen, () => { throw new HubError(503, 'ai_unavailable', 'The language model is not running on the hub.'); });
    for (let i = 0; i < 4; i++) await enrich(repo, llm, 1).catch(() => undefined);
    expect(seen).toEqual(['hard', 'good', 'hard', 'hard']);
    expect([(await repo.get('item', hard))!.engine, (await repo.get('item', good))!.engine]).toEqual([null, 'hub']);
  });

  it('does not keep the passages of other notes from being indexed either', async () => {
    const repo = await newRepo(), sizes: number[] = [];
    for (let i = 0; i < 20; i++) await note(repo, `N${i}`, i === 18 ? '7391 7391 7391' : `Words of note ${i}.`, i); // numbers only: too many tokens for the model
    const e = { place: 'hub' as const, model: 'm', embed: async (t: string[]) => { sizes.push(t.length); if (t.some((x) => x.includes('7391'))) throw new HubError(503, 'ai_unavailable', 'The embedding model is not running on the hub.'); return t.map(() => 'AAAA'); } };
    const left = () => repo.count('chunk', 'embedding IS NULL');
    for (let i = 0; i < 4; i++) await embedPending(repo, e, 32).catch(() => undefined);
    expect(await left()).toBe(1);
    sizes.length = 0; await embedPending(repo, e, 32).catch(() => undefined);
    expect(sizes).toEqual([1]); // it is not given up, and costs one request
  });

  it('does no harm with an answer of the wrong shape', async () => {
    for (const odd of [null, 5, [], 'x', { tasks: 5 }, { tasks: [null, 5, []], facts: [null], entities: [null] }, { expense: [], subscription: 7, title: {} }]) {
      const { repo } = await two();
      expect(await enrich(repo, model(async () => odd))).toBe(2);
      expect([await reviewPending(repo), await embedPending(repo, { place: 'device', model: 'm', embed: async (t) => t.map(() => 'AAAA') })]).toEqual([0, 2]);
    }
  });
});

// --- finding 10 -----------------------------------------------------------------------------------------------------------

describe('a change the hub refuses', () => {
  const long = 't'.repeat(301);

  it('is remembered with its reason, is not sent again by itself, and holds up nothing else', async () => {
    const hub = newHub(), a = await phone(hub), id = await note(a.repo, long, 'The words that matter.'), good = await a.repo.put('task', null, { title: 'Fine' });
    await a.sync();
    expect(hub.live('task').map((r) => r.id)).toEqual([good]);
    expect((await a.repo.refused()).find((r) => r.id === id)).toEqual({ kind: 'item', id, reason: 'title has an invalid value' });
    const n = hub.sent.length; a.kicked.n = 0;
    for (let i = 0; i < 3; i++) await a.sync();
    expect([hub.sent.length, a.kicked.n, await a.repo.pending()]).toEqual([n, 0, 0]);
    expect((await a.repo.get('item', id))!.body).toBe('The words that matter.');
  });

  it('arrives as a whole, with all that belongs to it, once the person has corrected it', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), id = await note(a.repo, long, 'I need to call the bank tomorrow.');
    await a.sync();
    await a.repo.put('item', id, { title: 'Short' }); await a.sync(); await b.sync();
    expect(await b.repo.get('item', id)).toMatchObject({ kind: 'note', title: 'Short', body: 'I need to call the bank tomorrow.' });
    expect([await itemText(b.repo, id), await b.repo.count('suggestion')]).toEqual(['I need to call the bank tomorrow.', 1]);
    expect(await a.repo.refused()).toEqual([]);
  });

  it('can be sent again by hand, for example after the hub was updated', async () => {
    const hub = newHub(), a = await phone(hub), id = await a.repo.put('task', null, { title: 'T', item_id: null });
    const real = hub.fetcher; let old = true;
    a.engine = new SyncEngine(a.repo, new Hub({ url: 'http://localhost', email: '', access_token: 'a', refresh_token: 'r', user_id: '', device_id: '' }, async (u, i) => {
      const r = await real(u, old && u.endsWith('/sync') ? { ...i, body: JSON.stringify({ ...JSON.parse(i.body as string), ops: [] }) } : i);
      if (!old || !u.endsWith('/sync') || !r.ok) return r;
      const ops = (JSON.parse(i.body as string) as { ops: OutOp[] }).ops;
      return new Response(JSON.stringify({ ...(await r.json() as object), results: ops.map((o) => ({ op_id: o.op_id, status: 'rejected', reason: 'unknown field series_id' })) }));
    }, () => undefined), a.files);
    await a.sync(); old = false; await a.sync();
    expect([hub.live('task').length, (await a.repo.refused()).length]).toEqual([0, 1]);
    await a.repo.sendRefused(); await a.sync();
    expect([hub.live('task').map((r) => r.id), await a.repo.refused()]).toEqual([[id], []]);
  });

  it('sent again by hand also gets its file there, and is read', async () => {
    const hub = newHub(), a = await phone(hub), big = await photo(a), read = await photo(a, 'ready'), named = await photo(a);
    for (const f of [big.file, read.file]) hub.refuse.set(f, [413, 'Too large.']);
    await a.repo.put('item', named.item, { title: long });
    await a.sync(); await a.sync();
    expect((await a.repo.refused()).map((r) => r.id).sort()).toEqual([big.file, read.file, named.item].sort());
    hub.refuse.clear(); await a.repo.sendRefused(); await a.sync(); await a.sync();
    expect([[...hub.files.keys()].sort(), hub.started]).toEqual([[big.file, read.file, named.file].sort(), [big.item]]);
    expect(await a.repo.get('item', read.item)).toMatchObject({ status: 'ready', error: null });
    expect((await a.repo.refused()).map((r) => r.id)).toEqual([named.item]); // still too long
    const n = hub.sent.length; await a.sync(); expect(hub.sent.length).toBe(n); // and at rest
  });

  it('is no longer reported once the record is deleted, or the phone has left the hub', async () => {
    const hub = newHub(), a = await phone(hub), one = await note(a.repo, long, 'I need to call the bank tomorrow.');
    await a.repo.put('task', null, { title: 'x'.repeat(301) }); await a.sync();
    await a.repo.remove('item', one);
    expect((await a.repo.refused()).map((r) => r.kind)).toEqual(['task']);
    await a.repo.disconnect(); expect(await a.repo.refused()).toEqual([]);
  });

  it('does not stop the reading of other items', async () => {
    const hub = newHub(), a = await phone(hub), bad = await photo(a), good = await photo(a);
    await a.repo.put('item', bad.item, { title: long }); await a.repo.put('item', bad.item, { created_at: 1 });
    await a.sync(); await a.sync();
    expect(hub.started).toContain(good.item);
  });
});

// --- issue 5 --------------------------------------------------------------------------------------------------------------

describe('calculated ids', () => {
  type Phone = Awaited<ReturnType<typeof phone>>;
  const PASS = 'a long passphrase', OPEN = /[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/;
  const keep = async (n: string) => n;
  const read = (title = 'Call the clinic') => ({ suggestions: [{ type: 'task', payload: { title, due_date: '2027-01-05', due_time: null }, quote: 'q', confidence: 1, origin: 'llm' }], facts: [{ label: 'Door code', value: '4711', vtype: 'text', norm: null, quote: 'q', origin: 'llm' }],
    entities: [{ name: 'Zebediah', type: 'person' }, { name: 'Ruth', type: 'person' }] }) as unknown as Draft;
  const scan = async (p: { repo: Repo }, id: string, d = read()) => saveDraft(p.repo, (await p.repo.get('item', id))!, d, p.repo.clock.next());
  /** Every row of every table as it is stored. */
  const stored = async (repo: Repo) => { const out: string[] = []; for (const t of [...KINDS, 'outbox', 'kv', 'search_ref', 'file', 'opened']) for (const r of await repo.db.all(`SELECT * FROM "${t}"`)) out.push(`${t} ${JSON.stringify(r)}`); return out.join('\n'); };
  const idsIn = async (repo: Repo) => (await Promise.all(KINDS.map(async (k) => (await repo.db.all<{ id: string; deleted: number }>(`SELECT id, deleted FROM "${k}"`)).map((r) => `${k} ${r.id} ${r.deleted}`)))).flat().sort();
  const idsOn = (hub: FakeHub) => [...hub.rows.values()].map((r) => `${r.kind} ${r.id} ${r.deleted ? 1 : 0}`).sort();
  /** The records without their ids. */
  const content = async (repo: Repo) => (await Promise.all(KINDS.map(async (k) => (await repo.db.all(`SELECT * FROM "${k}"`)).map((r) => `${k} ${JSON.stringify({ ...r, id: 0, entity_id: 0, series_id: 0, citations: typeof r.citations === 'string' ? r.citations.replace(/"id":"[^"]*"/, '') : 0 })}`)))).flat().sort();
  /** An app from before: it knows nothing of keys. */
  const older = (p: Phone, hub: FakeHub) => { p.engine = new SyncEngine(p.repo, new Hub(client(hub).session, async (u, i) => (u.includes('/v2/') || u.endsWith('/me/ids') ? new Response('{}', { status: 404 }) : hub.fetcher(u, i)), () => undefined), p.files); };
  const updated = (p: Phone, hub: FakeHub) => { p.engine = new SyncEngine(p.repo, client(hub), p.files); };
  const vault = (keys: string[] = []) => { const v = { keys, load: async () => v.keys, save: async (k: string[]) => { v.keys = k; } }; return v; };
  const whole = async (repo: Repo) => {
    expect(await stored(repo)).not.toMatch(OPEN);
    for (const [kind, fk, parent] of [['mention', 'entity_id', 'entity'], ['task', 'series_id', 'task']]) expect(await repo.db.all(`SELECT id FROM "${kind}" WHERE deleted = 0 AND "${fk}" IS NOT NULL AND "${fk}" NOT IN (SELECT id FROM "${parent}")`)).toEqual([]);
    expect(await repo.db.all("SELECT ref FROM search_ref WHERE kind <> 'item' AND ref NOT IN (SELECT id FROM chunk UNION SELECT id FROM task UNION SELECT id FROM expense UNION SELECT id FROM message UNION SELECT id FROM subscription)")).toEqual([]);
  };

  /** Two phones on a hub from before, with one of everything whose id is calculated, and with things removed. */
  async function before() {
    const hub = newHub(true), a = await phone(hub), b = await phone(hub);
    const one = await note(a.repo, 'One', 'Ruth will send the plans on Friday. Zebediah has 4711.'), two = await note(a.repo, 'Two', 'x'), gone = await note(a.repo, 'Gone', 'x');
    for (const id of [one, two, gone]) await scan(a, id);
    const of = async (kind: Kind, item: string) => (await a.repo.db.all<{ id: string }>(`SELECT id FROM "${kind}" WHERE item_id = ? AND deleted = 0`, [item]))[0]!.id;
    const task = await acceptSuggestion(a.repo, (await a.repo.get('suggestion', await of('suggestion', one)))!); await a.repo.put('task', task, { recurrence: 'weekly' }); await completeTask(a.repo, task, new Date('2027-01-05T10:00:00'));
    const talk = await a.repo.put('conversation', null, { title: 'T', updated_at: 1 });
    await a.repo.put('message', null, { conversation_id: talk, role: 'assistant', content: 'Said', citations: [{ n: 1, kind: 'chunk', id: await of('chunk', one), item_id: one, label: 'One', page: null, t0: null, quote: 'Ruth' }], engine: null, state: 'grounded' });
    await a.sync(); await b.sync();
    await a.repo.remove('fact', await of('fact', two)); await a.repo.remove('entity', derivedId('entity', 'person', 'ruth')); await a.repo.remove('item', gone);
    await settlePromise(a.repo, (await promisedToMe(a.repo, new Date()))[0]!.id);
    await a.sync(); await b.sync(); await a.sync();
    expect(await idsIn(b.repo)).toEqual(await idsIn(a.repo)); expect(await stored(b.repo)).toMatch(OPEN);
    return { hub, a, b, one, two, task };
  }

  it('are the same in the app and on the hub', () => { // hub/tests/test_ids.py has the same line
    expect(sealedId('00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff', derivedId('fact', '00000000-0000-4000-8000-000000000001', '4711'))).toBe('d04e67a7-d90e-40bf-b6f6-ee1494dc5145');
    expect(isOpenId(derivedId('x'))).toBe(true); expect([sealedId(newKey(), 'x'), randomUUID(), null, 'x'].some(isOpenId)).toBe(false);
  });

  it('are sealed when the hub and the phones are updated, one after the other, and nothing is lost or doubled', async () => {
    const { hub, a, b, one, two } = await before(), had = await content(a.repo), n = hub.rows.size;
    await b.repo.put('fact', (await b.repo.list('fact', 'item_id = ?', [one]))[0]!.id, { label: 'Gate' }); // not sent yet
    await scan(b, two, read('Order a map'));
    hub.update(); older(b, hub);
    await a.sync();
    await whole(a.repo); expect(await content(a.repo)).toEqual(had); expect(hub.rows.size).toBe(n); expect(idsOn(hub)).toEqual(await idsIn(a.repo));
    expect(await promisedToMe(a.repo, new Date())).toEqual([]); expect((await search(a.repo, 'clinic')).length).toBeGreaterThan(0);
    // The other phone still has the old app. It is told so, sends nothing, and keeps what it has.
    const waits = await b.repo.pending(), sent = hub.sent.length;
    await expect(b.sync()).rejects.toMatchObject({ status: 426, message: expect.stringMatching(/Update ORIVYN/) });
    expect([await b.repo.pending(), hub.sent.length, waits > 0]).toEqual([waits, sent, true]); expect(idsOn(hub).join()).not.toMatch(OPEN);
    updated(b, hub); for (const p of [b, a, b]) await p.sync();
    for (const p of [a, b]) { await whole(p.repo); expect(await idsIn(p.repo)).toEqual(idsOn(hub)); expect(await p.repo.refused()).toEqual([]); }
    expect(await content(b.repo)).toEqual(await content(a.repo));
    expect((await a.repo.list('fact', 'item_id = ?', [one])).map((f) => f.label)).toEqual(['Gate']);
    expect((await a.repo.list('suggestion', 'item_id = ?', [two])).map((s) => (s.payload as { title: string }).title)).toEqual(['Order a map']);
    expect(await b.repo.keys).toEqual(a.repo.keys);
  });

  it('two phones that read a note without a connection make one set of records, and what was removed stays removed', async () => {
    const { hub, a, b, two } = await before(); hub.update(); await a.sync(); await b.sync();
    const three = await note(a.repo, 'Three', 'x'); await a.sync(); await b.sync(); const n = hub.rows.size;
    for (const id of [two, three]) for (const p of [a, b]) await scan(p, id);
    for (const p of [a, b, a]) await p.sync();
    expect(hub.rows.size - n).toBe(4); // of the new note: a suggestion, a detail, Zebediah's mention. Of the other: the detail that was removed, found by a new reading, once and with a new id
    for (const p of [a, b]) { expect(await idsIn(p.repo)).toEqual(idsOn(hub)); expect((await p.repo.list('entity')).map((e) => e.name)).toEqual(['Zebediah']); }
  });

  it('what two phones did without a connection, one before its update and one after, is one record', async () => {
    const { hub, a, b, two, task } = await before();
    await a.repo.put('item', two, { title: 'Two!' }); await a.sync(); await b.sync();
    const next = (await a.repo.list('task', 'done_at IS NULL'))[0]!; expect(next.series_id).toBe(task);
    const both = async (p: Phone) => { const t = (await p.repo.list('task', 'done_at IS NULL AND series_id IS NOT NULL'))[0]!; await acceptSuggestion(p.repo, (await p.repo.list('suggestion', 'item_id = ?', [two]))[0]!); await completeTask(p.repo, t.id, new Date('2027-01-12T10:00:00')); };
    await both(b); hub.update(); await a.sync(); await both(a);
    for (const p of [a, b, a]) await p.sync();
    for (const p of [a, b]) { expect(await idsIn(p.repo)).toEqual(idsOn(hub)); expect((await p.repo.list('task')).map((t) => t.due_date).sort()).toEqual(['2027-01-05', '2027-01-05', '2027-01-12', '2027-01-19']); await whole(p.repo); }
  });

  it('a screen that still has the old id finds and changes the record', async () => {
    const { hub, a, one, task } = await before(), [s] = await a.repo.list('suggestion', 'item_id = ?', [one]); hub.update(); await a.sync();
    expect((await a.repo.get('task', task))!.title).toBe('Call the clinic');
    await a.repo.put('task', task, { title: 'New' }); expect(await a.repo.count('task', "title = 'New'")).toBe(1);
    const n = await a.repo.count('task'); await acceptSuggestion(a.repo, s!); expect(await a.repo.count('task')).toBe(n);
    await a.repo.remove('task', task); expect(await a.repo.count('task')).toBe(n - 1); await whole(a.repo);
  });

  it('an update that stops halfway goes on at the next start, and a key that the keystore lost comes back from the hub', async () => {
    const { hub, a, task } = await before(), had = await content(a.repo), v = vault(), app = await Repo.open(a.repo.db, Date.now, v), key = newKey(), run = a.repo.db.run;
    a.repo.db.run = async (sql, p) => { if (sql.startsWith('UPDATE outbox') || sql.startsWith('DROP TABLE sealing')) throw new Error('killed'); return run(sql, p); };
    await expect(app.useKeys([key])).rejects.toThrow('killed'); a.repo.db.run = run;
    expect([await content(app), app.keys, v.keys, (await app.get('task', task))?.id]).toEqual([had, [], [key], task]); // the app goes on as before
    const again = await Repo.open(a.repo.db, Date.now, v); await whole(again); expect([await content(again), again.keys]).toEqual([had, [key]]);
    v.keys = []; const lost = await Repo.open(a.repo.db, Date.now, v); expect(lost.keys).toHaveLength(1); expect(lost.keys).not.toEqual([key]);
    await hub.update(); await client(hub).ids([key]); await new SyncEngine(lost, client(hub), a.files).run();
    expect(lost.keys[0]).toBe(key); expect(v.keys).toEqual(lost.keys); expect(await idsIn(lost)).toEqual(idsOn(hub));
  });

  it('a hub that lost the key, or is restored from a backup from before, gets it from a phone and arrives at the same ids', async () => {
    const { hub, a, b } = await before(), copy = structuredClone([...hub.rows]); hub.update(); await a.sync(); await b.sync();
    const ids = idsOn(hub), keys = a.repo.keys;
    hub.forgetKeys(); await a.sync(); await b.sync(); expect([idsOn(hub), a.repo.keys, b.repo.keys]).toEqual([ids, keys, keys]);
    hub.rows.clear(); for (const [k, r] of copy) hub.rows.set(k, r); hub.forgetKeys();
    for (const p of [a, b]) { await p.repo.disconnect(); await p.join(hub); } await a.sync();
    expect(idsOn(hub)).toEqual(ids); for (const p of [a, b]) expect(await idsIn(p.repo)).toEqual(ids);
  });

  it('backups of the phone: from before, with the keys, and on a phone that does not know its hub yet', async () => {
    const { hub, a, b } = await before(), was = await createBackup(a.repo, a.files, PASS); expect(strFromU8(was.slice(0, 7))).toBe('ORIVYN1');
    hub.update(); await a.sync(); await b.sync(); const ids = await idsIn(a.repo), live = ids.filter((i) => i.endsWith('0')), now = await createBackup(a.repo, a.files, PASS);
    expect(strFromU8(now.slice(0, 7))).toBe('ORIVYN2'); // an older app says that this is no backup, instead of doubling records
    expect(Buffer.from(JSON.stringify(Object.keys(unzipSync(await exportZip(a.repo, a.files)))) + Object.values(unzipSync(await exportZip(a.repo, a.files))).map((f) => strFromU8(f)).join()).toString()).not.toContain(a.repo.keys[0]!);
    await restoreBackup(a.repo, was, PASS, keep); await whole(a.repo); await a.sync(); expect(await idsIn(a.repo)).toEqual(ids); // what was removed stays removed
    const c = await phone(); await restoreBackup(c.repo, now, PASS, keep); expect(c.repo.keys).toEqual(a.repo.keys); expect(await idsIn(c.repo)).toEqual(live);
    await c.join(hub); await c.sync(); expect(await idsIn(c.repo)).toEqual(ids); expect(idsOn(hub)).toEqual(ids);
    const d = await phone(); await restoreBackup(d.repo, was, PASS, keep); await d.join(hub); await whole(d.repo); expect(await idsIn(d.repo)).toEqual(ids);
    const e = await phone(); await e.repo.connect(); await expect(restoreBackup(e.repo, now, PASS, keep)).rejects.toThrow(/Sync with your hub/); expect(await e.repo.count('item')).toBe(0);
  });

  it('with a hub from before, a phone that has keys sends nothing, and one without goes on as before', async () => {
    const { hub, a } = await before(); hub.update(); await a.sync(); const old = newHub(true);
    await a.repo.disconnect(); await expect(a.join(old)).rejects.toMatchObject({ code: 'update_hub' }); expect(old.sent).toEqual([]);
    const c = await phone(old); await scan(c, await note(c.repo, 'One', 'x')); await c.sync(); expect(old.live('fact')).toHaveLength(1);
  });

  it('two accounts that meet on a phone: a name is there once, on every phone, and a name that was removed stays away', async () => {
    const x = newHub(), y = newHub(), a = await phone(x), b = await phone(y), c = await phone(y);
    await scan(a, await note(a.repo, 'Of a', 'x')); await a.sync();
    const mine = await note(b.repo, 'Of b', 'x'); await scan(b, mine); await b.repo.remove('entity', (await b.repo.list('entity', "name = 'Ruth'"))[0]!.id); await b.sync(); await c.sync();
    const backup = await createBackup(a.repo, a.files, PASS);
    await a.repo.disconnect(); await a.join(y); for (const p of [b, c, a]) await p.sync();
    expect(a.repo.keys).toHaveLength(2);
    for (const p of [a, b, c]) {
      expect(p.repo.keys).toEqual(a.repo.keys); expect(await p.repo.count('entity', "name = 'Zebediah'")).toBe(1);
      const [who] = await p.repo.list('entity', "name = 'Zebediah'"); expect(await p.repo.count('mention', 'entity_id = ?', [who!.id])).toBe(2);
      const n = await p.repo.count('fact'); for (const i of await p.repo.list('item')) await scan(p, i.id); expect([await p.repo.count('fact'), await p.repo.count('entity', "name = 'Zebediah'"), await p.repo.count('mention', 'entity_id = ?', [who!.id])]).toEqual([n, 1, 2]);
    }
    await restoreBackup(c.repo, backup, PASS, keep); await c.sync(); expect(await c.repo.count('entity', "name = 'Zebediah'")).toBe(1);
  });

  it('cannot be found by guessing without the key', async () => {
    const { hub, a, b, one, two } = await before();
    const codes = Array.from({ length: 10_000 }, (_, i) => String(i).padStart(4, '0')), guess = async (item: string, id: (open: string) => string) => { const all = await stored(a.repo) + JSON.stringify([...hub.rows]); return codes.filter((c) => all.includes(id(derivedId('fact', item, c)))); };
    expect([await guess(one, String), await guess(two, String)]).toEqual([['4711'], ['4711']]); // live, and removed
    hub.update(); await a.sync(); await b.sync();
    const wrong = newKey(), key = a.repo.keys[0]!;
    for (const item of [one, two]) { expect([await guess(item, String), await guess(item, (o) => sealedId(wrong, o))]).toEqual([[], []]); expect(await guess(item, (o) => sealedId(key, o))).toEqual(['4711']); }
    expect(await stored(a.repo)).not.toContain(key);
  });
});
