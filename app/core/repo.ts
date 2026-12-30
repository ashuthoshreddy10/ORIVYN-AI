import type { Db, Param } from './db';
import { foldIndic } from './indic';
import { Clock } from './hlc';
import { derivedId, uuid } from './ids';
import { CHILDREN, KINDS, SCHEMA, quotedItems, type Kind, type RowOf } from './schema';
import { sound, soundly } from './text';
import { decodeVector, type Vector } from './vector';

export type Clocks = Record<string, string>;
export interface Change { kind: Kind; id: string; deleted: boolean; clock: Clocks; fields: Record<string, unknown>; seq?: number }
export interface OutOp { n: number; op_id: string; kind: Kind; id: string; clock: string; fields: Record<string, unknown>; deleted: boolean; base_body: string | null }
export interface Refused { kind: Kind; id: string; reason: string }
export interface LostText { id: string; title: string; body: string; at: number }
type Raw = Record<string, unknown> & { id: string; clock: string; deleted: number };
const PARENTS_FIRST: Kind[] = ['item', 'entity', 'conversation', ...KINDS.filter((k) => !['item', 'entity', 'conversation'].includes(k))];
type Fields<K extends Kind> = Partial<Omit<RowOf[K], 'id'>>;

const toDb = (kind: Kind, field: string, v: unknown): Param => {
  if (v === null || v === undefined) return null;
  const t = (SCHEMA[kind] as Record<string, string>)[field];
  return t === 'json' ? JSON.stringify(v) : t === 'bool' ? (v ? 1 : 0) : (v as Param);
};
const fromDb = <K extends Kind>(kind: K, raw: Record<string, unknown>): RowOf[K] => {
  const out: Record<string, unknown> = { id: raw.id };
  for (const [f, t] of Object.entries(SCHEMA[kind])) {
    const v = raw[f] ?? null;
    out[f] = v === null ? null : t === 'json' ? JSON.parse(v as string) : t === 'bool' ? v === 1 : v;
  }
  return out as unknown as RowOf[K];
};

/**
 * Every read and write of user data goes through here. A write updates the row, its per-field clocks, the search
 * index and (once a hub is connected) the outbox in one transaction, so none of them can disagree after a crash.
 */
interface Shared {
  queue: Promise<unknown>; listeners: Set<(kinds: Set<Kind>) => void>; touched: Set<Kind>;
  vectors: Map<string, { item: string; vec: Vector; model: string }> | null; connected: boolean;
}

export class Repo {
  /** `nested` marks the handle a transaction hands to its callback. Only that handle writes inside the transaction. */
  private constructor(readonly db: Db, readonly clock: Clock, private readonly s: Shared, private readonly nested = false) {}

  get connected(): boolean { return this.s.connected; }

  static async open(db: Db, now: () => number = Date.now): Promise<Repo> {
    const get = async (k: string) => (await db.all<{ value: string }>('SELECT value FROM kv WHERE key = ?', [k]))[0]?.value;
    let node = await get('node');
    if (!node) {
      node = uuid().slice(0, 8);
      await db.run('INSERT INTO kv VALUES (?, ?)', ['node', node]);
    }
    const clock = new Clock(node, now);
    const last = await get('clock');
    if (last) clock.observe(last);
    return new Repo(db, clock, { queue: Promise.resolve(), listeners: new Set(), touched: new Set(), vectors: null, connected: (await get('connected')) === '1' });
  }

  subscribe(fn: (kinds: Set<Kind>) => void): () => void {
    this.s.listeners.add(fn);
    return () => { this.s.listeners.delete(fn); };
  }

  /**
   * Transactions run strictly one after another. Inside `fn`, use the handle it receives: calls on it join this
   * transaction, while calls on the outer repo (from anywhere else in the app) wait their turn.
   */
  async tx<T>(fn: (t: Repo) => Promise<T>): Promise<T> {
    if (this.nested) return fn(this);
    const s = this.s;
    const run = s.queue.then(async () => {
      await this.db.exec('BEGIN IMMEDIATE');
      try {
        const r = await fn(new Repo(this.db, this.clock, s, true));
        await this.db.exec('COMMIT');
        const kinds = s.touched;
        s.touched = new Set();
        return { r, kinds };
      } catch (e) {
        await this.db.exec('ROLLBACK');
        s.vectors = null;
        s.touched = new Set();
        s.connected = (await this.kv('connected')) === '1';
        throw e;
      }
    });
    s.queue = run.catch(() => undefined);
    const { r, kinds } = await run;
    if (kinds.size) s.listeners.forEach((l) => l(kinds));
    return r;
  }

  async kv(key: string): Promise<string | null> {
    return (await this.db.all<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]))[0]?.value ?? null;
  }
  async setKv(key: string, value: string | null): Promise<void> {
    if (value === null) await this.db.run('DELETE FROM kv WHERE key = ?', [key]);
    else await this.db.run('INSERT INTO kv VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, value]);
  }

  async get<K extends Kind>(kind: K, id: string): Promise<RowOf[K] | null> {
    const [r] = await this.db.all(`SELECT * FROM "${kind}" WHERE id = ? AND deleted = 0`, [id]);
    return r ? fromDb(kind, r) : null;
  }
  async list<K extends Kind>(kind: K, where = '1=1', params: Param[] = [], tail = ''): Promise<RowOf[K][]> {
    return (await this.db.all(`SELECT * FROM "${kind}" WHERE deleted = 0 AND (${where}) ${tail}`, params)).map((r) => fromDb(kind, r));
  }
  async count(kind: Kind, where = '1=1', params: Param[] = []): Promise<number> {
    return (await this.db.all<{ n: number }>(`SELECT count(*) n FROM "${kind}" WHERE deleted = 0 AND (${where})`, params))[0]!.n;
  }

  /**
   * The id for a row that is derived from others. A deleted id never comes back, on any device, so a row that is derived again after it
   * was dropped takes the next id in line. Every device counts the same way.
   */
  async freshId(kind: Kind, ...parts: (string | number)[]): Promise<string> {
    for (let n = 0; ; n++) {
      const id = derivedId(kind, ...parts, ...(n ? [n] : []));
      if (!(await this.db.all(`SELECT 1 FROM "${kind}" WHERE id = ? AND deleted = 1`, [id])).length) return id;
    }
  }

  /**
   * Create or edit a row. Pass `clock` only for rows a machine derives from a source: a stamp tied to that source keeps
   * the derived value from ever overriding something the user did since.
   */
  async put<K extends Kind>(kind: K, id: string | null, fields: Fields<K>, clock?: string): Promise<string> {
    const rowId = id ?? uuid();
    await this.tx(async (t) => {
      const [cur] = await t.db.all<{ clock: string; deleted: number }>(`SELECT clock, deleted FROM "${kind}" WHERE id = ?`, [rowId]);
      if (cur?.deleted) return;
      const clocks: Clocks = cur ? JSON.parse(cur.clock) : {};
      const stamp = clock ?? t.clock.next();
      const values: Record<string, unknown> = { ...fields };
      if (!cur && values.created_at === undefined) values.created_at = Date.now();
      for (const [f, v] of Object.entries(values)) if (typeof v === 'string') values[f] = sound(v); else if (v && typeof v === 'object') values[f] = JSON.parse(JSON.stringify(v, soundly));
      const [known] = kind === 'mention' && !cur ? await t.db.all<Raw>('SELECT * FROM entity WHERE id = ? AND deleted = 0', [String(values.entity_id)]) : [];
      const names = Object.keys(values).filter((f) => values[f] !== undefined && f in SCHEMA[kind] && stamp > (clocks[f] ?? ''));
      if (!names.length || (await t.belongsToDeleted(kind, values))) return;
      const base = kind === 'item' && names.includes('body') ? clocks.body ?? null : null;
      for (const f of names) clocks[f] = stamp;
      await t.write(kind, rowId, Object.fromEntries(names.map((f) => [f, values[f]])), clocks);
      if (t.s.connected && (await t.kv(`refused:${kind}:${rowId}`))) await t.sendRefused({ id: rowId, base });
      else if (t.s.connected) {
        // The name goes along: the hub may have let go of it, with the last note it knew of.
        if (known && !(await t.db.all("SELECT 1 FROM outbox WHERE kind = 'entity' AND id = ?", [known.id])).length) await t.enqueueRow('entity', known);
        await t.enqueue({ kind, id: rowId, clock: stamp, fields: Object.fromEntries(names.map((f) => [f, values[f] ?? null])), deleted: false, base_body: base });
      }
      await t.setKv('clock', stamp > ((await t.kv('clock')) ?? '') ? stamp : (await t.kv('clock')));
    });
    return rowId;
  }

  async remove(kind: Kind, id: string): Promise<void> {
    await this.tx(async (t) => {
      if (!(await t.db.all(`SELECT 1 FROM "${kind}" WHERE id = ? AND deleted = 0`, [id])).length) return;
      const stamp = t.clock.next();
      await t.scrub(kind, id, stamp);
      if (t.s.connected) await t.enqueue({ kind, id, clock: stamp, fields: {}, deleted: true, base_body: null });
    });
  }

  // --- text written in a note that is gone ------------------------------------------------------------------------------

  /**
   * Saves a note. When it was deleted in the meantime, the text is kept as a draft instead, and the answer is null. A draft is what somebody wrote
   * not knowing that the note was deleted on another device. It is in `kv` and in none of the tables: it is not synced, searched, read by the
   * assistant, exported or backed up until the person restores it, and then it is a new note.
   */
  async writeNote(id: string | null, title: string, body: string): Promise<string | null> {
    return this.tx(async (t) => {
      if (id && !(await t.get('item', id))) { await t.keepDraft(id, title, body); return null; }
      return t.put('item', id, { kind: 'note', title, body, status: 'ready', ...(id ? {} : { summary: '', category: '' }) });
    });
  }
  private async keepDraft(id: string, title: string, body: string): Promise<void> {
    await this.setKv(`draft:${id}`, JSON.stringify({ title, body, at: Date.now() }));
    this.s.touched.add('item');
  }
  async drafts(): Promise<LostText[]> {
    return (await this.db.all<{ key: string; value: string }>("SELECT key, value FROM kv WHERE key LIKE 'draft:%'")).map(({ key, value }) => ({ id: key.slice(6), ...(JSON.parse(value) as Omit<LostText, 'id'>) })).sort((a, b) => b.at - a.at);
  }
  /** Makes a new note of it. The deleted one stays deleted. */
  async restoreDraft(id: string): Promise<string | null> {
    return this.tx(async (t) => {
      const d = (await t.drafts()).find((x) => x.id === id);
      if (!d) return null;
      await t.discardDraft(id);
      return t.writeNote(null, d.title, d.body);
    });
  }
  async discardDraft(id: string): Promise<void> {
    await this.tx(async (t) => { await t.setKv(`draft:${id}`, null); t.s.touched.add('item'); });
  }

  /** Something that is part of a deleted record, or an answer made from a deleted note: slow work that ends after the deletion, or an older hub, may still bring it. */
  private async belongsToDeleted(kind: Kind, fields: Record<string, unknown>): Promise<boolean> {
    const parents: [Kind, unknown][] = Object.entries(CHILDREN).flatMap(([parent, list]) => list.filter(([child]) => child === kind).map(([, fk]): [Kind, unknown] => [parent as Kind, fields[fk]]));
    if (kind === 'message') parents.push(...quotedItems(fields.citations).map((id): [Kind, unknown] => ['item', id]));
    for (const [parent, id] of parents) if (typeof id === 'string' && (await this.db.all(`SELECT 1 FROM "${parent}" WHERE id = ? AND deleted = 1`, [id])).length) return true;
    return false;
  }

  /** What earlier versions left of deleted records on this phone, above all answers that quote them. The hub does the same in `sweep` of hub/orivyn/sync.py. */
  async sweep(): Promise<number> {
    return this.tx(async (t) => {
      const left: [Kind, string][] = [];
      for (const [parent, list] of Object.entries(CHILDREN)) for (const [child, fk] of list) {
        for (const { id } of await t.db.all<{ id: string }>(`SELECT c.id FROM "${child}" c JOIN "${parent}" p ON p.id = c."${fk}" WHERE c.deleted = 0 AND p.deleted = 1`)) left.push([child, id]);
      }
      for (const m of await t.list('message', "citations LIKE '%item_id%'")) if (await t.belongsToDeleted('message', { citations: m.citations })) left.push(['message', m.id]);
      for (const [kind, id] of left) await t.remove(kind, id);
      if (!(await t.kv('names'))) { // once. After that each deletion does it, and a name without a note may be one whose note is still on its way from the hub.
        for (const e of await t.db.all<Raw>('SELECT * FROM entity WHERE deleted = 0')) if (!(await t.forgetName(e.id)) && t.s.connected) await t.enqueueRow('entity', e); // sent with each mention from now on
        await t.setKv('names', '1');
      }
      return left.length;
    });
  }

  /** Removes a name that no note mentions any more, without a mark: a later note may have it again. The hub does the same in `_forget_name`. */
  private async forgetName(id: unknown, unsent = false): Promise<boolean> {
    if (typeof id !== 'string' || (await this.count('mention', 'entity_id = ?', [id]))) return false;
    const [e] = await this.db.all<Raw>('SELECT * FROM entity WHERE id = ? AND deleted = 0', [id]);
    if (!e) return false;
    const waits = await this.db.all("SELECT 1 FROM outbox WHERE kind = 'entity' AND id = ?", [id]);
    await this.db.run('DELETE FROM entity WHERE id = ?', [id]);
    await this.db.run("DELETE FROM outbox WHERE kind = 'entity' AND id = ?", [id]);
    await this.setKv(`refused:entity:${id}`, null);
    // The hub got the name, and never what mentions it. With its own old stamp, so that a hub that does not know this message changes nothing.
    if (this.s.connected && unsent && !waits.length) await this.enqueue({ kind: 'entity', id, clock: (JSON.parse(e.clock) as Clocks).name ?? this.clock.next(), fields: { name: '' }, deleted: false, base_body: null });
    this.s.touched.add('entity');
    return true;
  }

  private async scrub(kind: Kind, id: string, stamp: string): Promise<void> {
    const [name] = kind === 'mention' ? await this.db.all<{ entity_id: string }>('SELECT entity_id FROM mention WHERE id = ?', [id]) : [], unsent = name && (await this.db.all("SELECT 1 FROM outbox WHERE kind = 'mention' AND id = ?", [id])).length > 0;
    if (kind === 'item') for (const m of await this.list('message', 'citations LIKE ?', [`%${id}%`])) if (quotedItems(m.citations).includes(id)) await this.scrub('message', m.id, stamp);
    if (kind === 'attachment') await this.db.run("INSERT INTO kv SELECT 'trash:' || attachment_id, uri FROM file WHERE attachment_id = ? ON CONFLICT DO NOTHING", [id]);
    if (kind === 'attachment') await this.db.run('DELETE FROM file WHERE attachment_id = ?', [id]);
    if (kind === 'item') await this.db.run('DELETE FROM opened WHERE item_id = ?', [id]);
    if (kind === 'conversation') await this.setKv(`about:${id}`, null);
    await this.setKv(`refused:${kind}:${id}`, null);
    await this.db.run('DELETE FROM outbox WHERE kind = ? AND id = ?', [kind, id]); // they would only carry private text to the hub for nothing
    await this.db.run(`UPDATE "${kind}" SET deleted = 1, clock = ?, ${Object.keys(SCHEMA[kind]).map((f) => `"${f}" = NULL`).join(', ')} WHERE id = ?`,
      [JSON.stringify({ deleted: stamp }), id]);
    await this.unindex(id);
    this.s.vectors?.delete(id);
    this.s.touched.add(kind);
    for (const [child, fk] of CHILDREN[kind] ?? []) {
      for (const { id: c } of await this.db.all<{ id: string }>(`SELECT id FROM "${child}" WHERE "${fk}" = ? AND deleted = 0`, [id])) await this.scrub(child, c, stamp);
    }
    await this.forgetName(name?.entity_id, unsent);
  }

  private async write(kind: Kind, id: string, fields: Record<string, unknown>, clocks: Clocks): Promise<void> {
    const names = Object.keys(fields);
    const cols = names.map((f) => `"${f}"`);
    await this.db.run(
      `INSERT INTO "${kind}" (id, clock${cols.map((c) => `, ${c}`).join('')}) VALUES (?, ?${', ?'.repeat(names.length)})
       ON CONFLICT(id) DO UPDATE SET clock = excluded.clock${cols.map((c) => `, ${c} = excluded.${c}`).join('')}`,
      [id, JSON.stringify(clocks), ...names.map((f) => toDb(kind, f, fields[f]))]);
    await this.reindex(kind, id);
    if (kind === 'chunk' && this.s.vectors && 'embedding' in fields) {
      const c = await this.get('chunk', id);
      if (c?.embedding) this.s.vectors.set(id, { item: c.item_id, vec: decodeVector(c.embedding), model: c.embed_model ?? '' }); else this.s.vectors.delete(id);
    }
    this.s.touched.add(kind);
  }

  // --- search index ---------------------------------------------------------------------------------------------------

  private async unindex(ref: string): Promise<void> {
    await this.db.run('DELETE FROM search WHERE rowid = (SELECT n FROM search_ref WHERE ref = ?)', [ref]);
    await this.db.run('DELETE FROM search_ref WHERE ref = ?', [ref]);
  }

  private async reindex(kind: Kind, id: string): Promise<void> {
    const text = await this.searchText(kind, id);
    await this.unindex(id);
    if (!text) return;
    const n = ((await this.db.all<{ n: number | null }>('SELECT max(n) n FROM search_ref'))[0]?.n ?? 0) + 1;
    await this.db.run('INSERT INTO search(rowid, title, body) VALUES (?, ?, ?)', [n, foldIndic(text[0]), foldIndic(text[1])]);
    await this.db.run('INSERT INTO search_ref VALUES (?, ?, ?, ?)', [id, n, kind, text[2]]);
  }

  private async searchText(kind: Kind, id: string): Promise<[string, string, string | null] | null> {
    const words = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(' ');
    switch (kind) {
      case 'item': { const r = await this.get('item', id); return r && [r.title ?? '', words(r.summary, r.category, r.kind, r.source_url), id]; }
      case 'chunk': { const r = await this.get('chunk', id); return r && [r.section ?? '', r.text ?? '', r.item_id]; }
      case 'task': { const r = await this.get('task', id); return r && [r.title ?? '', words(r.notes, r.category), r.item_id]; }
      case 'expense': { const r = await this.get('expense', id); return r && [r.merchant ?? '', words(r.category, r.note), r.item_id]; }
      case 'subscription': { const r = await this.get('subscription', id); return r && [r.name ?? '', 'subscription', r.item_id]; }
      case 'message': { const r = await this.get('message', id); return r && r.role === 'user' ? ['', r.content ?? '', null] : null; }
      default: return null;
    }
  }

  /** Decoded chunk vectors, loaded once and then kept current by writes. */
  async allVectors(): Promise<Map<string, { item: string; vec: Vector; model: string }>> {
    if (!this.s.vectors) {
      const rows = await this.db.all<{ id: string; item_id: string; embedding: string; embed_model: string | null }>('SELECT id, item_id, embedding, embed_model FROM chunk WHERE deleted = 0 AND embedding IS NOT NULL');
      this.s.vectors = new Map(rows.map((r) => [r.id, { item: r.item_id, vec: decodeVector(r.embedding), model: r.embed_model ?? '' }]));
    }
    return this.s.vectors;
  }

  // --- sync -----------------------------------------------------------------------------------------------------------

  private async enqueue(op: Omit<OutOp, 'n' | 'op_id'>): Promise<void> {
    await this.db.run('INSERT INTO outbox (op_id, kind, id, clock, fields, deleted, base_body) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuid(), op.kind, op.id, op.clock, JSON.stringify(op.fields), op.deleted ? 1 : 0, op.base_body]);
  }

  async outbox(limit: number): Promise<OutOp[]> {
    const rows = await this.db.all<Omit<OutOp, 'fields' | 'deleted'> & { fields: string; deleted: number }>('SELECT * FROM outbox ORDER BY n LIMIT ?', [limit]);
    return rows.map((r) => ({ ...r, fields: JSON.parse(r.fields), deleted: r.deleted === 1 }));
  }
  async pending(): Promise<number> {
    return (await this.db.all<{ n: number }>('SELECT count(*) n FROM outbox'))[0]!.n;
  }
  async ack(ns: number[]): Promise<void> {
    if (ns.length) await this.db.run(`DELETE FROM outbox WHERE n IN (${ns.map(() => '?').join(',')})`, ns);
  }

  /** Start syncing from the beginning: queue everything already on this device, keeping each field's original stamp. The hub may be another one than before. */
  async connect(): Promise<void> {
    await this.tx(async (t) => {
      t.s.connected = true;
      await t.setKv('connected', '1');
      await t.forgetHub();
      for (const kind of PARENTS_FIRST) {
        for (const raw of await t.db.all<Raw>(`SELECT * FROM "${kind}"`)) {
          const clocks = JSON.parse(raw.clock) as Clocks;
          if (raw.deleted) { // the hub may still have it, and another phone too
            await t.enqueue({ kind, id: raw.id, clock: clocks.deleted || t.clock.next(), fields: {}, deleted: true, base_body: null });
            continue;
          }
          if (clocks.uploaded) { // only a hub can say which files it has
            delete clocks.uploaded;
            await t.db.run('UPDATE attachment SET uploaded = NULL, clock = ? WHERE id = ?', [JSON.stringify(clocks), raw.id]);
          }
          await t.enqueueRow(kind, { ...raw, clock: JSON.stringify(clocks) });
        }
      }
    });
  }
  /** A whole record, each field with its own stamp. */
  private async enqueueRow(kind: Kind, raw: Raw, base: string | null = null): Promise<void> {
    const row = fromDb(kind, raw) as unknown as Record<string, unknown>, byStamp = new Map<string, Record<string, unknown>>();
    for (const [f, c] of Object.entries(JSON.parse(raw.clock) as Clocks)) byStamp.set(c, { ...byStamp.get(c), [f]: row[f] ?? null });
    for (const [clock, fields] of [...byStamp].sort(([a], [b]) => (a < b ? -1 : 1))) await this.enqueue({ kind, id: raw.id, clock, fields, deleted: false, base_body: 'body' in fields ? base : null });
  }

  /** Records with a change that the hub did not accept, and its reason. They are safe on this phone, and sent again when they are corrected. */
  async refused(): Promise<Refused[]> {
    return (await this.db.all<{ key: string; value: string }>("SELECT key, value FROM kv WHERE key LIKE 'refused:%' ORDER BY key")).map(({ key, value }) => { const [, kind, id] = key.split(':'); return { kind: kind as Kind, id: id!, reason: value }; });
  }
  async refuse(kind: Kind, id: string, reason: string): Promise<void> {
    if ((await this.get(kind, id)) && !(await this.kv(`refused:${kind}:${id}`))) await this.setKv(`refused:${kind}:${id}`, reason);
  }
  /** Sends all of them once more, each as a whole: the hub may have none of it, and what belongs to a refused record was refused with it. */
  async sendRefused(edited?: { id: string; base: string | null }): Promise<void> {
    await this.tx(async (t) => {
      const all = await t.refused();
      for (const { kind, id } of all) await t.setKv(`refused:${kind}:${id}`, null);
      for (const kind of PARENTS_FIRST) for (const { id, reason } of all.filter((r) => r.kind === kind)) {
        // By hand: what failed for this reason waits for the hub again.
        const item = edited ? null : kind === 'item' ? await t.get('item', id) : kind === 'attachment' ? await t.get('item', (await t.get('attachment', id))?.item_id ?? '') : null;
        if (item?.error?.includes(reason)) await t.put('item', item.id, item.status === 'failed' ? { status: 'queued', error: null } : { error: null });
        const [raw] = await t.db.all<Raw>(`SELECT * FROM "${kind}" WHERE id = ? AND deleted = 0`, [id]);
        if (raw) await t.enqueueRow(kind, raw, id === edited?.id ? edited.base : null);
      }
    });
  }

  async disconnect(): Promise<void> {
    await this.tx(async (t) => {
      t.s.connected = false;
      await t.setKv('connected', null);
      await t.forgetHub();
    });
  }
  private async forgetHub(): Promise<void> {
    await this.setKv('cursor', null);
    await this.db.run("DELETE FROM kv WHERE key LIKE 'refused:%'");
    await this.db.run('DELETE FROM outbox');
  }

  /** Merge rows from the hub, field by field, using the same rule the hub uses. */
  async applyRemote(changes: Change[]): Promise<void> {
    await this.tx(async (t) => {
      for (const ch of changes) {
        if (!(ch.kind in SCHEMA)) continue; // a newer hub may know kinds this version does not
        const [cur] = await t.db.all<{ clock: string; deleted: number }>(`SELECT clock, deleted FROM "${ch.kind}" WHERE id = ?`, [ch.id]);
        Object.values(ch.clock).forEach((c) => t.clock.observe(c));
        if (cur?.deleted) continue;
        if (ch.kind === 'entity' && !ch.deleted && !Object.keys(ch.clock).length) { await t.forgetName(ch.id); continue; } // the hub has let go of this name
        if (ch.deleted) {
          const stamp = ch.clock.deleted ?? t.clock.next();
          if (!cur) await t.db.run(`INSERT INTO "${ch.kind}" (id) VALUES (?)`, [ch.id]);
          else if (ch.kind === 'item') { // Written on this phone, and after the deletion as far as the clocks can tell. They decide this alone, never whether the note is gone.
            const item = await t.get('item', ch.id), written = (JSON.parse(cur.clock) as Clocks).body ?? '';
            if (item?.kind === 'note' && item.body?.trim() && written > stamp && written.endsWith(`-${t.clock.node}`)) await t.keepDraft(ch.id, item.title, item.body);
          }
          await t.scrub(ch.kind, ch.id, stamp);
          if (ch.kind === 'mention') await t.forgetName(ch.fields.entity_id);
          continue;
        }
        if (await t.belongsToDeleted(ch.kind, ch.fields)) { if (ch.kind === 'mention') await t.forgetName(ch.fields.entity_id); continue; }
        const clocks: Clocks = cur ? JSON.parse(cur.clock) : {};
        const take = Object.keys(ch.clock).filter((f) => f in SCHEMA[ch.kind] && ch.clock[f]! > (clocks[f] ?? ''));
        if (!take.length) continue;
        for (const f of take) clocks[f] = ch.clock[f]!;
        await t.write(ch.kind, ch.id, Object.fromEntries(take.map((f) => [f, ch.fields[f]])), clocks);
      }
    });
  }

  /** Permanently clear this device. */
  async wipe(): Promise<string[]> {
    const files = (await this.db.all<{ uri: string }>("SELECT uri FROM file UNION SELECT value FROM kv WHERE key LIKE 'trash:%'")).map((r) => r.uri);
    await this.tx(async (t) => {
      for (const k of KINDS) { await t.db.run(`DELETE FROM "${k}"`); t.s.touched.add(k); }
      for (const table of ['outbox', 'file', 'opened', 'search', 'search_ref']) await t.db.run(`DELETE FROM ${table}`);
      await t.db.run("DELETE FROM kv WHERE key NOT IN ('node', 'clock')");
      t.s.connected = false;
      t.s.vectors = null;
    });
    await this.db.exec('VACUUM');
    return files;
  }
}
