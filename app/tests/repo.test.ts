import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { Clock } from '../core/hlc';
import type { Change } from '../core/repo';
import { newRepo, note } from './helpers';

describe('repo', () => {
  it('stores, edits and announces changes', async () => {
    const r = await newRepo(), seen: string[] = [];
    r.subscribe((k) => seen.push([...k].join()));
    const id = await r.put('task', null, { title: 'Call Sam', priority: 2 });
    await r.put('task', id, { title: 'Call Samira' });
    expect(await r.get('task', id)).toMatchObject({ title: 'Call Samira', priority: 2, done_at: null });
    expect(seen).toEqual(['task', 'task']);
  });

  it('rolls everything back together', async () => {
    const r = await newRepo();
    await expect(r.tx(async (t) => { await t.put('task', null, { title: 'x' }); throw new Error('boom'); })).rejects.toThrow('boom');
    expect(await r.count('task')).toBe(0);
    expect((await r.db.all('SELECT * FROM search_ref')).length).toBe(0);
  });

  it('keeps an unrelated write when another transaction fails half way', async () => {
    const r = await newRepo();
    let release!: () => void;
    const gate = new Promise<void>((x) => { release = x; });
    const failing = r.tx(async (t) => { await t.put('task', null, { title: 'doomed' }); await gate; throw new Error('boom'); });
    const other = r.put('task', null, { title: 'survivor' });
    release();
    await expect(failing).rejects.toThrow('boom');
    await other;
    expect((await r.list('task')).map((t) => t.title)).toEqual(['survivor']);
  });

  it('deletes content for good, with everything derived from it', async () => {
    const r = await newRepo(), id = await note(r, 'Secret plan', 'I need to call Zebediah by Friday.');
    expect(await r.count('suggestion')).toBe(1);
    await r.remove('item', id);
    for (const k of ['item', 'chunk', 'suggestion', 'fact'] as const) expect(await r.count(k)).toBe(0);
    const raw = JSON.stringify([await r.db.all('SELECT * FROM item'), await r.db.all('SELECT * FROM chunk'), await r.db.all('SELECT * FROM suggestion'), await r.db.all('SELECT * FROM search')]);
    expect(raw).not.toMatch(/Secret|Zebediah/);
    await r.put('item', id, { title: 'back?' });
    expect(await r.count('item')).toBe(0);
  });

  it('queues nothing until a hub is connected, then queues everything once', async () => {
    const r = await newRepo();
    const id = await r.put('task', null, { title: 'a', created_at: 1 });
    await r.put('task', id, { title: 'b' });
    expect(await r.pending()).toBe(0);
    await r.connect();
    const ops = await r.outbox(10);
    expect(ops.map((o) => o.fields)).toEqual([{ created_at: 1 }, { title: 'b' }]);
  });

  it('machine-derived rows never override a decision the user made', async () => {
    const r = await newRepo(), id = await note(r, 'n', 'I need to call the bank tomorrow.');
    const [s] = await r.list('suggestion');
    await r.put('suggestion', s!.id, { state: 'dismissed' });
    const { review } = await import('../core/pipeline');
    await review(r, id);
    expect((await r.get('suggestion', s!.id))!.state).toBe('dismissed');
  });

  it('two devices converge whatever order changes arrive in', async () => {
    const op = fc.record({ dev: fc.constantFrom('a', 'b', 'c'), ms: fc.integer({ min: 1, max: 40 }), field: fc.constantFrom('title', 'notes', 'priority'), v: fc.integer({ min: 0, max: 9 }) });
    await fc.assert(fc.asyncProperty(fc.array(op, { minLength: 1, maxLength: 14 }), fc.array(fc.nat(), { minLength: 14, maxLength: 14 }), async (ops, keys) => {
      const uniq = [...new Map(ops.map((o) => [`${o.ms}${o.dev}${o.field}`, o])).values()];
      const changes = uniq.map((o): Change => ({ kind: 'task', id: 't', deleted: false, clock: { [o.field]: `${String(o.ms).padStart(13, '0')}-0000-${o.dev}` }, fields: { [o.field]: o.field === 'priority' ? o.v : `v${o.v}` } }));
      const shuffled = [...changes].map((c, i) => [keys[i]!, c] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
      const [x, y] = [await newRepo(), await newRepo()];
      await x.applyRemote(changes);
      for (const c of shuffled) await y.applyRemote([c]);
      expect(await y.db.all('SELECT title, notes, priority FROM task')).toEqual(await x.db.all('SELECT title, notes, priority FROM task'));
    }), { numRuns: 60 });
  });

  it('clock always moves forward, even if the system clock jumps back', () => {
    let t = 1000;
    const c = new Clock('dev', () => t), s = [c.next(), c.next()];
    t = 10; s.push(c.next()); c.observe('0000000005000-0003-xyz'); s.push(c.next());
    expect([...s].sort()).toEqual(s);
    expect(new Set(s).size).toBe(4);
  });
});
