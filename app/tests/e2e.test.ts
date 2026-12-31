/**
 * The product journeys, run by the app's own core against a real hub: real Postgres, real file parsing, real speech
 * recognition, real language model. Start the services first (README, "Run it"), then `npm run test:e2e`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { ask, converse } from '../core/assistant';
import { addDays, isoDate, fromIso } from '../core/dates';
import { saveDraft } from '../core/extract';
import { Hub, HubEmbedder, HubError, HubLLM } from '../core/hub';
import { embedPending, enrich, indexText, reviewPending } from '../core/pipeline';
import type { Repo } from '../core/repo';
import { KINDS, type ItemKind } from '../core/schema';
import { groupByItem, search } from '../core/search';
import { SyncEngine } from '../core/sync';
import { acceptSuggestion, planReminders } from '../core/tasks';
import { memoryFiles, newRepo, note } from './helpers';

const HUB = process.env.HUB_URL ?? 'http://127.0.0.1:8000', SAMPLES = process.env.SAMPLES ?? '../.local/samples';
const password = 'correct horse battery';
let online = true;

async function phone(email: string, path: 'register' | 'login') {
  const net = { up: true }, fetcher = (u: string, i: Record<string, unknown>) => (net.up ? fetch(u, i as RequestInit) : Promise.reject(new TypeError('Network request failed')));
  const repo = await newRepo(), files = memoryFiles(), session = await Hub.open(HUB, path, email, password, 'test phone', fetcher);
  const hub = new Hub(session, fetcher, () => undefined), engine = new SyncEngine(repo, hub, files);
  await repo.connect();
  const sync = async () => { const r = await engine.run(); await reviewPending(repo); return r; };
  const deps = { repo, llm: new HubLLM(hub, 'hub', 'hub'), embedder: new HubEmbedder(hub, 'hub', 'embeddinggemma-2') };
  const settle = async () => {
    for (const end = Date.now() + 240_000; Date.now() < end;) { await sync(); if (!(await repo.count('item', "status IN ('queued','processing') OR engine = 'pending'")) && !(await repo.pending())) return; await new Promise((r) => setTimeout(r, 700)); }
    throw new Error('processing did not finish');
  };
  return { repo, files, hub, engine, sync, settle, deps, net };
}
type Phone = Awaited<ReturnType<typeof phone>>;
const address = () => `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;

async function capture(p: Phone, path: string, kind: ItemKind): Promise<string> {
  const data = new Uint8Array(readFileSync(path)), name = path.split('/').at(-1)!;
  const item = await p.repo.put('item', null, { kind, title: name, status: 'queued' });
  const att = await p.repo.put('attachment', null, { item_id: item, name, mime: 'application/octet-stream', size: data.length, sha256: createHash('sha256').update(data).digest('hex'), ord: 0 });
  p.files.data.set(att, data);
  await p.repo.db.run('INSERT INTO file VALUES (?, ?)', [att, att]);
  return item;
}

const live = await fetch(`${HUB}/healthz`).then((r) => r.ok, () => false);
describe.runIf(live).concurrent('journeys against a live hub', { timeout: 150_000 }, () => {
  it('1. a PDF becomes structured, searchable and answerable with a page reference', async () => {
    const p = await phone(address(), 'register'), id = await capture(p, `${SAMPLES}/invoice.pdf`, 'document');
    await p.settle();
    const item = (await p.repo.get('item', id))!;
    expect(item).toMatchObject({ status: 'ready', category: 'invoice', engine: 'hub', error: null });
    expect((await p.repo.list('fact', 'item_id = ?', [id])).map((f) => f.norm)).toEqual(expect.arrayContaining(['2027-01-15', '70100 USD']));
    const due = await ask('When do I have to pay the Brightwell invoice?', [], p.deps);
    expect(due).toMatchObject({ state: 'grounded', engine: 'hub' });
    expect(due.content).toMatch(/15 January 2027|January 15,? 2027|2027-01-15/);
    expect(due.citations[0]).toMatchObject({ item_id: id, page: 1 });
    const terms = await ask('How soon after the deposit is the work delivered?', [], p.deps);
    expect(terms.content).toMatch(/thirty|30/);
    expect(terms.citations.some((c) => c.page === 2)).toBe(true);
  });

  it('2. a voice note becomes a transcript, suggested tasks, and after approval real tasks with reminders', async (ctx) => {
    const wav = '../.local/meeting.wav';
    if (!existsSync(wav)) return ctx.skip();
    const p = await phone(address(), 'register'), id = await capture(p, wav, 'voice');
    await p.settle();
    const text = (await p.repo.list('chunk', 'item_id = ?', [id])).map((c) => c.text).join(' ');
    expect(text).toMatch(/garden project/i);
    expect(await p.repo.count('task')).toBe(0); // nothing happens without approval
    const found = await p.repo.list('suggestion', "item_id = ? AND type = 'task' AND state = 'pending'", [id]);
    const titles = found.map((s) => (s.payload as { title: string }).title).join(' | ');
    expect(titles).toMatch(/drawings/i);
    expect(titles).toMatch(/timber/i);
    expect(titles).not.toMatch(/stone/i); // Marcus does that one
    const drawings = found.find((s) => /drawings/i.test((s.payload as { title: string }).title))!;
    const due = (drawings.payload as { due_date: string }).due_date;
    expect(fromIso(due).getDay()).toBe(5);
    const remind = fromIso(due, '09:00').getTime();
    const task = await acceptSuggestion(p.repo, drawings, {}, remind);
    expect(await p.repo.get('task', task)).toMatchObject({ item_id: id, due_date: due });
    expect(planReminders(await p.repo.list('task'), [], new Date(remind - 1000))).toHaveLength(1);
  });

  it('3. a question over several saved items is answered from the right one, or honestly not at all', async () => {
    const p = await phone(address(), 'register');
    const flat = await note(p.repo, 'New flat', 'The landlord is Tom Becker. The boiler is serviced every October by Heatwise. Bin collection is on Tuesdays.');
    await note(p.repo, 'Bread', 'For the sourdough, mix 500 g flour with 350 g water and rest it overnight in the fridge.');
    const job = await note(p.repo, 'Northwind internship', 'The Northwind internship application needs a CV, two references and a transcript of grades. It closes on 9 January 2027.');
    await embedPending(p.repo, p.deps.embedder);
    const a = await ask('Who services the heating in my apartment?', [], p.deps); // shares no key word with the note
    expect(a.content).toMatch(/Heatwise/);
    expect(a).toMatchObject({ state: 'grounded', citations: [{ item_id: flat }] });
    const b = await converse('What do I need for the internship application?', null, p.deps);
    expect(b.answer.content).toMatch(/reference/i);
    expect(b.answer.citations[0]?.item_id).toBe(job);
    const none = await ask("What is my sister's blood type?", [], p.deps);
    expect(none).toMatchObject({ state: 'no_evidence', citations: [] });
    expect((await groupByItem(p.repo, await search(p.repo, 'internship requirements', {}, p.deps.embedder)))[0]?.item.id).toBe(job);
    expect(await enrich(p.repo, p.deps.llm, 1)).toBe(1);
  });

  it('4. offline work queues, survives lost responses, and syncs once without losing either side', async () => {
    const email = address(), a = await phone(email, 'register'), b = await phone(email, 'login');
    const shared = await note(a.repo, 'Packing', 'Socks');
    await a.sync(); await b.sync();
    a.net.up = false;
    await expect(a.engine.run()).rejects.toMatchObject({ code: 'offline' });
    const task = await a.repo.put('task', null, { title: 'Buy tickets' });
    const cap = await capture(a, `${SAMPLES}/receipt.png`, 'photo');
    await a.repo.put('item', shared, { body: 'Socks and passport' }); await indexText(a.repo, shared);
    await b.repo.put('item', shared, { body: 'Socks and charger' }); await indexText(b.repo, shared);
    await b.sync();
    expect(await a.repo.pending()).toBeGreaterThan(2);
    a.net.up = true;
    // The hub receives the first push but its response never arrives.
    const ops = await a.repo.outbox(100);
    await a.hub.sync(0, ops, a.repo.mark);
    await a.settle(); await b.sync(); await b.sync();
    expect(await a.repo.pending()).toBe(0);
    for (const p of [a, b]) {
      expect((await p.repo.list('task')).map((t) => t.id)).toEqual([task]);
      expect((await p.repo.list('item', "kind = 'note'")).map((i) => i.body).sort()).toEqual(['Socks and charger', 'Socks and passport']);
      expect(await p.repo.get('item', cap)).toMatchObject({ status: 'ready' });
    }
    const strip = async (r: Repo) => (await r.db.all('SELECT id, title, body, status FROM item WHERE deleted = 0 ORDER BY id'));
    expect(await strip(b.repo)).toEqual(await strip(a.repo));
    expect((await a.repo.list('chunk', 'item_id = ?', [cap])).map((c) => c.text).join(' ')).toMatch(/CORNER CAFE/);
  });

  it('7. a deleted note stays deleted on three phones and the hub, whatever a phone that was away sends', async () => {
    const email = address(), a = await phone(email, 'register'), b = await phone(email, 'login'), c = await phone(email, 'login'), trace = /Zebediah|Hideout|(?<![\w-])4711(?![\w-])/;
    const id = await note(a.repo, 'Hideout', 'I need to call Zebediah by 5 January 2027. The code is 4711.'), kept = await note(a.repo, 'Garden', 'The roses are red.');
    const people = async (p: { repo: Repo }, item: string, ...list: string[]) => saveDraft(p.repo, (await p.repo.get('item', item))!, { suggestions: [], facts: [], entities: list.map((name) => ({ name, type: 'person' })), dropped: 0 }, p.repo.clock.next());
    await people(a, id, 'Zebediah', 'Ruth'); await people(a, kept, 'Ruth');
    await a.sync(); await b.sync(); await c.sync();
    b.net.up = c.net.up = false;
    await b.repo.put('item', id, { body: `The code is 4711.\n\n${'Zebediah '.repeat(200)}` }); await indexText(b.repo, id);
    const data = new TextEncoder().encode('Zebediah 4711'), file = await b.repo.put('attachment', null, { item_id: id, name: 'Hideout.txt', mime: 'text/plain', size: data.length, sha256: createHash('sha256').update(data).digest('hex'), ord: 0 });
    b.files.data.set(file, data); await b.repo.db.run('INSERT INTO file VALUES (?, ?)', [file, file]);
    const chat = await b.repo.put('conversation', null, { title: 'Numbers' });
    await b.repo.put('message', null, { conversation_id: chat, role: 'assistant', content: 'It is 4711 [1]', citations: [{ n: 1, kind: 'chunk', id: 'x', item_id: id, label: 'Hideout', page: null, t0: null, quote: '4711' }] });
    const fresh = await note(b.repo, 'Trip', 'Written while away.');
    await a.repo.remove('item', id); await a.sync();
    b.net.up = c.net.up = true;
    const stale = await b.repo.outbox(100);
    expect(JSON.stringify(stale)).toMatch(trace);
    await b.hub.sync(0, stale, b.repo.mark); // arrives, but the answer is lost
    for (let round = 0; round < 2; round++) {
      for (const p of [b, c, a]) await p.sync();
      expect(JSON.stringify((await a.hub.sync(0, stale.map((o) => ({ ...o, op_id: crypto.randomUUID() })), a.repo.mark)).changes)).not.toMatch(trace); // and once more, as from a phone that connects again
      const zip = Object.entries(unzipSync(new Uint8Array(await (await a.hub.request('GET', '/v1/me/export')).arrayBuffer())));
      for (const [name, bytes] of zip) { expect(name).not.toMatch(/^files\//); expect(strFromU8(bytes)).not.toMatch(trace); }
    }
    await expect(b.hub.upload(file, data)).rejects.toMatchObject({ status: 404 });
    for (const p of [a, b, c]) {
      expect((await p.repo.list('item')).map((i) => i.id).sort()).toEqual([kept, fresh].sort());
      for (const k of [...KINDS, 'outbox', 'search']) expect(JSON.stringify(await p.repo.db.all(`SELECT * FROM "${k}"`))).not.toMatch(trace);
      expect([await search(p.repo, 'Zebediah'), await p.repo.refused(), await p.repo.pending()]).toEqual([[], [], 0]);
      expect(await search(p.repo, 'roses')).not.toEqual([]);
      expect((await p.repo.list('entity')).map((e) => e.name)).toEqual(['Ruth']);
    }
    // c deletes a note, and b, who has not heard of it, writes on afterwards. b's clock is an hour fast.
    b.net.up = false; await c.repo.remove('item', kept); await c.sync(); await a.sync();
    b.repo.clock.observe(`${Date.now() + 3_600_000}-0000-x`);
    await b.repo.writeNote(kept, 'Garden', 'The roses of Zebediah.'); await indexText(b.repo, kept);
    b.net.up = true; for (let round = 0; round < 2; round++) for (const p of [b, a, c]) await p.sync();
    expect((await b.repo.drafts()).map((d) => [d.id, d.body])).toEqual([[kept, 'The roses of Zebediah.']]);
    expect(JSON.stringify((await a.hub.sync(0, [], a.repo.mark)).changes)).not.toMatch(trace);
    for (const p of [a, b, c]) { expect((await p.repo.list('item')).map((i) => i.id)).toEqual([fresh]); expect(await search(p.repo, 'Zebediah')).toEqual([]); expect(await p.repo.list('entity')).toEqual([]); }
    const made = (await b.repo.restoreDraft(kept))!; await indexText(b.repo, made); await b.sync(); await a.sync();
    expect((await a.repo.get('item', made))!.body).toBe('The roses of Zebediah.'); expect([await a.repo.get('item', kept), await b.repo.drafts()]).toEqual([null, []]);
    const items = JSON.parse(strFromU8(unzipSync(new Uint8Array(await (await a.hub.request('GET', '/v1/me/export')).arrayBuffer()))['item.json']!)) as { id: string; body: string }[];
    expect(items.map((i) => [i.id, i.body])).toEqual(expect.arrayContaining([[made, 'The roses of Zebediah.']])); expect(items.map((i) => i.id)).not.toContain(kept);
  });

  it('8. an app from before goes on until a phone is updated, is told to update, and then has the same records under sealed ids', async () => {
    const email = address(), a = await phone(email, 'register'), b = await phone(email, 'login'), all = new Hub(a.hub.session, (u, i) => fetch(u, i as RequestInit), () => undefined);
    const before = (p: Phone) => { const h = new Hub(p.hub.session, (u, i) => (/v2|me\/ids/.test(u) ? Promise.resolve(new Response('{}', { status: 404 })) : fetch(u, i as RequestInit)), () => undefined); return new SyncEngine(p.repo, h, p.files); };
    const [x, y] = [before(a), before(b)], ids = async (p: Phone) => (await Promise.all(KINDS.map(async (k) => (await p.repo.db.all<{ id: string; deleted: number }>(`SELECT id, deleted FROM "${k}"`)).map((r) => `${k} ${r.id} ${r.deleted}`)))).flat().sort();
    const one = await note(a.repo, 'One', 'I need to call the clinic by 5 January 2027. The total is $40.00.'), two = await note(a.repo, 'Two', 'I need to call the bank by 6 January 2027. The total is $50.00.');
    await x.run(); // two accounts of a hub cannot have the same name until their ids are sealed, so this one is new
    await saveDraft(a.repo, (await a.repo.get('item', one))!, { suggestions: [], facts: [], entities: [{ name: `Zebediah ${email}`, type: 'person' }], dropped: 0 }, a.repo.clock.next());
    await x.run(); await y.run(); await a.repo.remove('item', two); await x.run(); await y.run(); expect(await ids(b)).toEqual(await ids(a)); expect((await ids(a)).filter((i) => i.split(' ')[1]![14] === '8').length).toBeGreaterThan(5);
    await b.repo.put('item', one, { title: 'Changed while away' }); const waits = await b.repo.pending();
    await a.sync(); await expect(y.run()).rejects.toMatchObject({ status: 426, code: 'update_app' }); expect(await b.repo.pending()).toBe(waits);
    await b.sync(); await a.sync();
    const onHub = (await all.sync(0, [], a.repo.mark)).changes.map((c) => `${c.kind} ${c.id} ${c.deleted ? 1 : 0}`).sort();
    expect(await ids(a)).toEqual(onHub); expect(await ids(b)).toEqual(onHub); expect(onHub.some((i) => i.split(' ')[1]![14] === '8')).toBe(false);
    expect([(await a.repo.get('item', one))!.title, await a.repo.get('item', two), a.repo.keys]).toEqual(['Changed while away', null, b.repo.keys]);
  });

  it('6. export matches, deletion removes server rows and files, and the account can be erased', async () => {
    const p = await phone(address(), 'register'), id = await capture(p, `${SAMPLES}/lease.docx`, 'document');
    const keep = await note(p.repo, 'Keep', 'This stays.');
    await p.settle();
    const [att] = await p.repo.list('attachment', 'item_id = ?', [id]);
    const original = new Uint8Array(readFileSync(`${SAMPLES}/lease.docx`));
    expect(await p.hub.download(att!.id)).toEqual(original);
    const zip = unzipSync(new Uint8Array(await (await p.hub.request('GET', '/v1/me/export')).arrayBuffer()));
    expect((JSON.parse(strFromU8(zip['item.json']!)) as { id: string }[]).map((x) => x.id).sort()).toEqual([id, keep].sort());
    expect(Object.entries(zip).find(([n]) => n.startsWith(`files/${att!.id}`))![1]).toEqual(original);
    await p.repo.remove('item', id);
    await p.sync();
    await expect(p.hub.download(att!.id)).rejects.toMatchObject({ status: 404 });
    const left = await p.hub.sync(0, [], p.repo.mark);
    expect(JSON.stringify(left.changes)).not.toContain('Lease agreement');
    await expect(p.hub.deleteAccount('not my password')).rejects.toMatchObject({ status: 403 });
    await p.hub.deleteAccount(password);
    await expect(p.hub.account()).rejects.toBeInstanceOf(HubError);
    await p.repo.wipe();
    expect(await p.repo.count('item')).toBe(0);
  });

  it('5. the briefing and today view come from stored records', async () => {
    const { briefing } = await import('../core/briefing');
    const p = await phone(address(), 'register'), today = isoDate(new Date());
    await p.repo.put('task', null, { title: 'Pay rent', due_date: today });
    await p.repo.put('subscription', null, { name: 'Streamly', amount_minor: 999, currency: 'EUR', period: 'monthly', next_renewal: addDays(today, 3), active: true });
    await p.sync();
    const fresh = await newRepo();
    await fresh.applyRemote((await p.hub.sync(0, [], p.repo.mark)).changes); // same answer on a second device
    for (const r of [p.repo, fresh]) expect((await briefing(r, new Date())).line).toMatch(/^You have one task due today\. Streamly renews .* for €9\.99\.$/);
  });
});
it.runIf(!live)('hub is not running, journeys skipped', () => { online = false; expect(online).toBe(false); });
