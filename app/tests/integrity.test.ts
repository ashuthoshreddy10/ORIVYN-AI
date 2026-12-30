/** What is saved stays, what is deleted goes, and one bad record holds up nothing else: on one phone, on two, and with a new hub. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LLMProvider } from '../core/ai';
import { Hub, HubError } from '../core/hub';
import { converse } from '../core/assistant';
import { createBackup, restoreBackup } from '../core/backup';
import { embedPending, enrich, indexText, itemText, repairPassages, reviewPending, storeParsed } from '../core/pipeline';
import type { Change, OutOp, Repo } from '../core/repo';
import { CHILDREN, KINDS, quotedItems, type Citation, type Kind } from '../core/schema';
import { search } from '../core/search';
import { SyncEngine } from '../core/sync';
import { completeTask, reopenTask } from '../core/tasks';
import { memoryFiles, newRepo, note } from './helpers';

const CHILDREN_OF: Partial<Record<Kind, [Kind, string][]>> = {};
for (const [parent, list] of Object.entries(CHILDREN)) for (const [child, fk] of list) (CHILDREN_OF[child] ??= []).push([parent as Kind, fk]);

// --- a hub in memory ------------------------------------------------------------------------------------------------------

/** The rules of hub/orivyn/sync.py that matter here. hub/tests has the tests of the hub itself. */
function newHub(older = false) {
  const rows = new Map<string, Required<Change>>(), files = new Map<string, number>(), sent: OutOp[] = [], uploads: string[] = [], started: string[] = [];
  const refuse = new Map<string, [number, string]>(); // files the hub does not take
  let seq = 0;
  const limits: Record<string, number> = { title: 300, source_url: 2048, name: 255 };
  const drop = (r: Required<Change>, stamp: string) => {
    for (const [kind, fk] of CHILDREN[r.kind] ?? []) for (const c of rows.values()) if (c.kind === kind && c.fields[fk] === r.id && !c.deleted) drop(c, stamp);
    Object.assign(r, { deleted: true, fields: {}, clock: { ...r.clock, deleted: stamp }, seq: ++seq });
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
    if (lost && !older) { if (!cur) rows.delete(key); return { status: 'conflict', reason: 'deleted' }; }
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
    if (path === '/v1/sync') {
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
  return { rows, files, sent, uploads, started, refuse, fetcher, live };
}
type FakeHub = ReturnType<typeof newHub>;
const client = (hub: FakeHub) => new Hub({ url: 'http://localhost', email: '', access_token: 'a', refresh_token: 'r', user_id: '', device_id: '' }, hub.fetcher, () => undefined);

async function phone(hub?: FakeHub) {
  const repo = await newRepo(), files = memoryFiles(), kicked = { n: 0 };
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
  const secret = 'I need to call Zebediah by 5 January 2027. The code is 4711.', trace = /Zebediah|4711|Hideout/;
  /** Every table of the phone, not only what a screen shows. */
  const everything = async (repo: Repo) => JSON.stringify(await Promise.all([...KINDS, 'outbox', 'kv', 'search', 'search_ref', 'file'].map((k) => repo.db.all(`SELECT * FROM "${k}"`))));
  const clean = async (p: Awaited<ReturnType<typeof phone>>) => {
    expect(await everything(p.repo)).not.toMatch(trace);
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

  it('can still be written on where the deletion is not known yet: later words are sent, earlier ones are not', async () => {
    const hub = newHub(), a = await phone(hub), b = await phone(hub), id = await note(a.repo, 'Trip', 'old');
    await a.sync(); await b.sync();
    await b.repo.put('item', id, { body: 'before' }); await a.repo.remove('item', id); await a.sync();
    b.repo.clock.observe(JSON.parse((await a.repo.db.all<{ clock: string }>('SELECT clock FROM item WHERE id = ?', [id]))[0]!.clock).deleted);
    await b.repo.put('item', id, { body: 'after' });
    // The hub's answer arrives while the newer change still waits, as with more than a hundred changes.
    await b.repo.applyRemote([...hub.rows.values()]);
    expect((await b.repo.outbox(100)).filter((o) => o.id === id).map((o) => o.fields)).toEqual([{ body: 'after' }]);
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
      const r = await real(u, old && u.endsWith('/v1/sync') ? { ...i, body: JSON.stringify({ ...JSON.parse(i.body as string), ops: [] }) } : i);
      if (!old || !u.endsWith('/v1/sync')) return r;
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
