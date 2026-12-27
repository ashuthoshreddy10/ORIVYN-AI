import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { route, type Capabilities } from '../core/ai';
import { createBackup, exportZip, restoreBackup } from '../core/backup';
import { briefing } from '../core/briefing';
import { fromIso, isoDate } from '../core/dates';
import { saveDraft } from '../core/extract';
import { buildGraph } from '../core/graph';
import { checkHubUrl, Hub, HubError } from '../core/hub';
import { chunkSegments, punctuate, storeParsed } from '../core/pipeline';
import { acceptSuggestion, completeTask, defaultReminder, nextDue, planReminders, reopenTask, urgentFirst } from '../core/tasks';
import { decodeVector, encodeVector, cosine, fromBase64, toBase64 } from '../core/vector';
import { strFromU8, unzipSync } from 'fflate';
import { memoryFiles, newRepo, note } from './helpers';

const now = new Date(2026, 11, 23, 9);

describe('tasks', () => {
  it('repeats without piling up, keeps history, and can be undone', async () => {
    const repo = await newRepo(), id = await repo.put('task', null, { title: 'Water plants', due_date: '2026-12-20', recurrence: 'daily', remind_at: fromIso('2026-12-20', '08:00').getTime() });
    await completeTask(repo, id, now);
    await completeTask(repo, id, now);
    const open = await repo.list('task', 'done_at IS NULL');
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ due_date: '2026-12-23', remind_at: fromIso('2026-12-23', '08:00').getTime() });
    expect(await repo.count('task', 'done_at IS NOT NULL')).toBe(1);
    await reopenTask(repo, id);
    expect((await repo.list('task')).map((t) => t.due_date)).toEqual(['2026-12-20']);
  });
  it('steps weekdays and month ends', () => {
    expect(nextDue('2026-12-25', 'weekdays', '2026-12-25')).toBe('2026-12-28');
    expect(nextDue('2027-02-28', 'monthly', '2027-02-28', 31)).toBe('2027-03-31');
    expect(nextDue('2024-02-29', 'yearly', '2026-12-23')).toBe('2027-02-28');
  });
  it('always reminds of a timed task that is still ahead', () => {
    const at = (time: string | null) => { const r = defaultReminder('2026-12-23', time, now); return r && new Date(r).toTimeString().slice(0, 5); };
    expect([at('15:00'), at('09:10'), at('08:00'), at(null)]).toEqual(['14:30', '09:10', null, null]);
  });
  it('plans reminders for open tasks and renewals only', async () => {
    const repo = await newRepo(), at = now.getTime() + 3_600_000;
    await repo.put('task', null, { title: 'Soon', remind_at: at });
    await repo.put('task', null, { title: 'Past', remind_at: at - 7_200_000 });
    await repo.put('task', null, { title: 'Done', remind_at: at, done_at: 1 });
    await repo.put('subscription', null, { name: 'Streamly', amount_minor: 999, currency: 'USD', period: 'monthly', next_renewal: '2026-12-01', remind_days: 2, active: true });
    const plan = planReminders(await repo.list('task'), await repo.list('subscription'), now);
    expect(plan.map((p) => [p.title, isoDate(new Date(p.at))])).toEqual([['Soon', '2026-12-23'], ['Streamly renews Friday', '2026-12-30']]);
    expect(plan[1]!.ahead).toEqual({ title: 'Streamly', detail: 'Renews 1 Jan 2027, $9.99' }); // seen today, "Friday" would be the wrong one
  });
  it('accepting twice creates one task', async () => {
    const repo = await newRepo();
    await note(repo, 'n', 'I need to email the landlord by Friday.');
    const [s] = await repo.list('suggestion');
    await acceptSuggestion(repo, s!); await acceptSuggestion(repo, s!);
    expect(await repo.list('task')).toMatchObject([{ title: 'Email the landlord', due_date: isoDate(new Date()) <= '9999' ? expect.any(String) : null, item_id: s!.item_id }]);
  });
  it('does not ask again in other words once the user has answered', async () => {
    const repo = await newRepo();
    await note(repo, 'n', 'I need to send the drawings to Priya by Friday.');
    const [s] = await repo.list('suggestion'), item = (await repo.get('item', s!.item_id!))!;
    await acceptSuggestion(repo, s!);
    const task = (title: string) => ({ type: 'task' as const, payload: { title, due_date: null, due_time: null }, quote: '', origin: 'llm' as const, confidence: 0.7 });
    await saveDraft(repo, item, { suggestions: [task('Send drawings to Priya'), task('Order more paper')], facts: [], entities: [], dropped: 0 }, "0001999999999-0000-test");
    expect((await repo.list('suggestion', "state = 'pending'")).map((x) => (x.payload as { title: string }).title)).toEqual(['Order more paper']);
  });
  it('will not record money without a currency', async () => {
    const repo = await newRepo(), id = await repo.put('suggestion', null, { type: 'expense', payload: { merchant: 'Cafe', amount_minor: 450, currency: null, spent_on: null, category: '' }, state: 'pending' } as never);
    const s = (await repo.get('suggestion', id))!;
    await expect(acceptSuggestion(repo, s)).rejects.toThrow('currency');
    expect(await repo.count('expense')).toBe(0);
    await acceptSuggestion(repo, s, { currency: 'GBP' });
    expect(await repo.count('expense')).toBe(1);
  });
});

describe('speech without punctuation', () => {
  const said = (...text: string[]) => text.map((x, i) => ({ text: x, page: null, section: null, source: 'transcript' as const, confidence: null, t0: i * 1000, t1: i * 1000 + 900 }));
  it('takes pauses as sentence ends, so tasks stay apart', async () => {
    const repo = await newRepo(), id = await repo.put('item', null, { kind: 'voice', title: 'm', body: '', status: 'queued' });
    await storeParsed(repo, (await repo.get('item', id))!, { segments: said('We agreed on the budget', 'I need to send the drawings to Priya by Friday', 'I also need to call the timber supplier tomorrow', 'Marcus will order the stone himself'), pages: null, lang: 'en' }, null);
    expect((await repo.list('suggestion')).map((s) => (s.payload as { title: string }).title).sort()).toEqual(['Call the timber supplier', 'Send the drawings to Priya']);
  });
  it('leaves punctuated speech and broken-off sentences alone', () => {
    expect(punctuate(said('We met with', 'Priya. Then we left.')).map((s) => s.text)).toEqual(['We met with', 'Priya. Then we left.']);
    expect(punctuate(said('we met', 'in the garden')).map((s) => s.text)).toEqual(['we met', 'in the garden.']);
  });
});

describe('briefing', () => {
  it('counts real records and nothing else', async () => {
    const repo = await newRepo();
    expect((await briefing(repo, now)).line).toBe('Save something and ORIVYN will start remembering.');
    await repo.put('task', null, { title: 'A', due_date: '2026-12-23' });
    await repo.put('task', null, { title: 'B', due_date: '2026-12-22' });
    expect(await briefing(repo, now, 'Ana')).toMatchObject({ greeting: 'Good morning, Ana', line: 'You have one task due today and one task overdue.' });
  });
});

describe('routing', () => {
  const base: Capabilities = { mode: 'auto', hub: { connected: true, online: true, llm: true, llmPlace: 'hub', allowExternal: false }, device: { llm: true, speech: false, ocr: true }, freeMemoryMb: 2000 };
  it('never leaves the phone in device mode', () => {
    for (const w of ['chat', 'extract', 'speech', 'document', 'image'] as const) expect(['device', 'wait']).toContain(route(w, { ...base, mode: 'device' }).to);
    expect(route('speech', { ...base, mode: 'device' })).toMatchObject({ to: 'wait' });
  });
  it('uses an outside provider only with consent', () => {
    const ext = { ...base, device: { ...base.device, llm: false }, hub: { ...base.hub, llmPlace: 'external' as const } };
    expect(route('chat', ext).to).toBe('wait');
    expect(route('chat', { ...ext, hub: { ...ext.hub, allowExternal: true } }).to).toBe('external');
  });
  it('does not suggest a model to a phone that cannot run one', () => {
    const old = { ...base, hub: { ...base.hub, connected: false, online: false }, device: { llm: false, speech: true, ocr: true, noLlm: true } };
    for (const c of [old, { ...old, mode: 'device' as const }]) { expect(route('chat', c)).toMatchObject({ to: 'wait' }); expect(route('chat', c).why).toMatch(/cannot run/); expect(route('chat', c).why).not.toMatch(/install/i); expect(route('speech', c).to).toBe('device'); }
    expect(route('chat', { ...old, hub: base.hub }).to).toBe('hub');
    expect(route('chat', { ...old, hub: { ...base.hub, online: false } }).why).toBe('Waiting for your hub.');
  });
  it('falls back to the phone offline', () => expect(route('chat', { ...base, hub: { ...base.hub, online: false } }).to).toBe('device'));
});

describe('graph', () => {
  it('links items through shared people and is stable', async () => {
    const repo = await newRepo(), a = await note(repo, 'A', 'x'), b = await note(repo, 'B', 'y'), e = await repo.put('entity', null, { name: 'Priya', type: 'person' });
    for (const i of [a, b]) await repo.put('mention', null, { item_id: i, entity_id: e, origin: 'llm' });
    const g = await buildGraph(repo, 300);
    expect(g.nodes).toHaveLength(3); expect(g.edges).toHaveLength(2);
    expect(g.nodes.every((n) => n.x > 0 && n.x < 300 && n.y > 0 && n.y < 300)).toBe(true);
    expect(await buildGraph(repo, 300)).toEqual(g);
    const { related } = await import('../core/search');
    expect(await related(repo, a)).toMatchObject([{ item: { id: b }, why: 'Both mention Priya' }]);
  });
});

describe('backup and export', () => {
  const setup = async () => {
    const repo = await newRepo(), files = memoryFiles(), id = await note(repo, 'Trip', 'I need to book the ferry by Friday.');
    const att = await repo.put('attachment', null, { item_id: id, name: 'ticket.png', mime: 'image/png', size: 3, sha256: createHash('sha256').update('abc').digest('hex') });
    files.data.set('f1', new Uint8Array([97, 98, 99]));
    await repo.db.run('INSERT INTO file VALUES (?, ?)', [att, 'f1']);
    return { repo, files, id, att };
  };
  it('restores everything on a new phone', async () => {
    const { repo, files, id } = await setup(), sealed = await createBackup(repo, files, 'a long passphrase');
    expect(Buffer.from(sealed).includes('ferry')).toBe(false);
    const fresh = await newRepo(), store = memoryFiles();
    await restoreBackup(fresh, sealed, 'a long passphrase', async (i, _n, d) => { store.data.set(i, d); return i; });
    expect((await fresh.get('item', id))!.body).toContain('ferry');
    expect([...store.data.values()][0]).toEqual(new Uint8Array([97, 98, 99]));
    const { search } = await import('../core/search');
    expect((await search(fresh, 'ferry')).length).toBeGreaterThan(0);
  });
  it('does not roll back newer edits, and rejects wrong passphrases and damage', async () => {
    const { repo, files, id } = await setup(), sealed = await createBackup(repo, files, 'a long passphrase');
    await repo.put('item', id, { title: 'Newer' });
    await restoreBackup(repo, sealed, 'a long passphrase', async (i) => i);
    expect((await repo.get('item', id))!.title).toBe('Newer');
    await expect(restoreBackup(repo, sealed, 'wrong passphrase', async (i) => i)).rejects.toThrow('passphrase');
    const bad = sealed.slice(); bad[bad.length - 1]! ^= 1;
    await expect(restoreBackup(repo, bad, 'a long passphrase', async (i) => i)).rejects.toThrow('damaged');
    await expect(restoreBackup(repo, new Uint8Array(80), 'a long passphrase', async (i) => i)).rejects.toThrow('not an ORIVYN backup');
  });
  it('exports readable files', async () => {
    const { repo, files, att } = await setup(), z = unzipSync(await exportZip(repo, files));
    expect(JSON.parse(strFromU8(z['item.json']!))[0].title).toBe('Trip');
    expect(z[`files/${att}-ticket.png`]).toHaveLength(3);
  });
});

describe('small parts', () => {
  it('packs vectors without changing their direction', () => {
    const v = Array.from({ length: 384 }, (_, i) => Math.sin(i * 1.7) / 20), w = v.map((x, i) => x + Math.cos(i) / 100);
    const real = v.reduce((s, x, i) => s + x * w[i]!, 0) / Math.hypot(...v) / Math.hypot(...w);
    expect(cosine(decodeVector(encodeVector(v)), decodeVector(encodeVector(w)))).toBeCloseTo(real, 2);
    const b = new Uint8Array(Array.from({ length: 50 }, (_, i) => i * 5));
    expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
    expect(fromBase64(toBase64(b))).toEqual(b);
  });
  it('chunks without losing text or crossing pages', () => {
    const seg = (text: string, page: number) => ({ text, page, section: null, source: 'text' as const, confidence: null, t0: null, t1: null });
    const long = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} says something.`).join(' ');
    const out = chunkSegments([seg('Short.', 1), seg('Another.', 1), seg(long, 2)]);
    expect(out[0]!.text).toBe('Short.\nAnother.');
    expect(out.slice(1).map((c) => c.text).join(' ')).toBe(long);
    expect(Math.max(...out.map((c) => c.text.length))).toBeLessThan(1300);
  });
  it('re-reading a shorter document removes stale chunks', async () => {
    const repo = await newRepo(), id = await repo.put('item', null, { kind: 'document', title: 'd', status: 'processing' });
    const p = (t: string[]) => ({ segments: t.map((text, i) => ({ text, page: i + 1, section: null, source: 'text' as const, confidence: null, t0: null, t1: null })), pages: t.length, lang: null });
    await storeParsed(repo, (await repo.get('item', id))!, p(['a one', 'b two', 'c three']), 'device');
    await storeParsed(repo, (await repo.get('item', id))!, p(['a one']), 'device');
    expect((await repo.list('chunk')).map((c) => c.text)).toEqual(['a one']);
  });
  it('requires https outside the home network', () => {
    expect(checkHubUrl('192.168.1.5:8000')).toBe('http://192.168.1.5:8000');
    expect(checkHubUrl('hub.example.com/')).toBe('https://hub.example.com');
    for (const u of ['http://hub.example.com', 'http://10.evil.com', 'http://192.168.1.5@evil.com', 'javascript:alert(1)', '']) expect(() => checkHubUrl(u), u).toThrow(HubError);
  });
  it('shares one token refresh between parallel requests', async () => {
    let refreshes = 0;
    const saved: unknown[] = [];
    const fetcher = async (url: string, init: Record<string, unknown>) => {
      if (url.endsWith('/refresh')) { refreshes++; await new Promise((r) => setTimeout(r, 5)); return Response.json({ access_token: 'new', refresh_token: 'r2' }); }
      return (init.headers as Record<string, string>).Authorization === 'Bearer new' ? Response.json({ ok: 1 }) : Response.json({ error: { code: 'unauthorized', message: '' } }, { status: 401 });
    };
    const hub = new Hub({ url: 'http://localhost', email: '', access_token: 'old', refresh_token: 'r1', user_id: randomUUID(), device_id: '' }, fetcher, (s) => { saved.push(s); });
    await Promise.all([hub.account(), hub.status(), hub.account()]);
    expect([refreshes, saved.length]).toEqual([1, 1]);
  });
  it('follows the hub to a new address and keeps the sign-in, but not to a stranger', async () => {
    const calls: string[] = [], session = { url: 'http://192.168.1.20:8000', email: 'a', access_token: 'old', refresh_token: 'r1', user_id: 'u', device_id: 'd' };
    const fetcher = async (url: string, init: Record<string, unknown>) => {
      const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
      calls.push(`${url}${auth ? ' with token' : ''}`);
      if (url.includes('.50:')) return new Response('<html>a printer</html>');
      if (url.endsWith('/healthz')) return Response.json({ ok: true });
      if (url.endsWith('/refresh')) return Response.json({ access_token: 'new', refresh_token: 'r2' });
      return auth === 'Bearer new' ? Response.json({}) : Response.json({ error: { code: 'unauthorized', message: '' } }, { status: 401 });
    };
    const hub = new Hub(session, fetcher, () => { throw new Error('the present session must not change'); });
    await expect(hub.moved('192.168.1.50:8000')).rejects.toThrow('no hub');
    expect(calls).toEqual(['http://192.168.1.50:8000/healthz']); // a stranger never sees the token
    expect(await hub.moved('192.168.1.21:8000')).toMatchObject({ url: 'http://192.168.1.21:8000', access_token: 'new', refresh_token: 'r2', user_id: 'u' });
    expect(hub.session.url).toBe(session.url);
  });
});

describe('order of suggestions', () => {
  it('puts deadlines first and undated tasks last', () => {
    const s = (id: string, type: string, due_date: string | null = null) => ({ id, type, payload: { due_date } }) as unknown as Parameters<typeof urgentFirst>[0][number];
    const list = [s('undated', 'task'), s('later', 'task', '2027-02-01'), s('money', 'expense'), s('soon', 'task', '2027-01-15')];
    expect(urgentFirst(list).map((x) => x.id)).toEqual(['soon', 'later', 'money', 'undated']);
  });
});
