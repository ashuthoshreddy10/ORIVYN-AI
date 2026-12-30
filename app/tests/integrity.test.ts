/** What is saved stays, what is deleted goes, and one bad record holds up nothing else: on one phone, on two, and with a new hub. */
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LLMProvider } from '../core/ai';
import { Hub, HubError } from '../core/hub';
import { embedPending, enrich, indexText, itemText, repairPassages, reviewPending } from '../core/pipeline';
import type { Change, OutOp, Repo } from '../core/repo';
import { CHILDREN, type Kind } from '../core/schema';
import { search } from '../core/search';
import { SyncEngine } from '../core/sync';
import { completeTask, reopenTask } from '../core/tasks';
import { memoryFiles, newRepo, note } from './helpers';

// --- a hub in memory ------------------------------------------------------------------------------------------------------

/** The rules of hub/orivyn/sync.py that matter here. hub/tests has the tests of the hub itself. */
function newHub() {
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
    for (const [f, v] of Object.entries(o.fields)) if (o.clock > (row.clock[f] ?? '')) { row.clock[f] = o.clock; row.fields[f] = v; }
    row.seq = ++seq;
    return { status: 'applied' };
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
      Object.assign(r, { seq: ++seq, clock: { ...r.clock, uploaded: `${String(Date.now()).padStart(13, '0')}-0000-hub` }, fields: { ...r.fields, uploaded: true } });
      return answer(200, {});
    }
    if (path.endsWith('/process')) { started.push(id); return rows.has(`item:${id}`) ? answer(202, {}) : no(404, 'That item does not exist.'); }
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

