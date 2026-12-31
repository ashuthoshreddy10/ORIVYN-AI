import type { EmbeddingProvider } from './ai';
import { QUESTION_INDIC, stemIndic } from './indic';
import { isIndic } from './language';
import { fromIso, addDays, type Range } from './dates';
import { words } from './extract';
import type { Repo } from './repo';
import type { Chunk, EntityType, Item, ItemKind, Kind } from './schema';
import { calibrated, cosine, decodeVector } from './vector';

export type SearchKind = 'item' | 'chunk' | 'task' | 'expense' | 'subscription' | 'message';
export interface Filters { kinds?: SearchKind[]; itemKinds?: ItemKind[]; category?: string; range?: Range | null; entityId?: string; itemId?: string;
  /** Keep at least this many of the closest passages, however far they are. For a reader that can decline. */ nearest?: number }
export interface Hit { kind: SearchKind; id: string; item_id: string | null; score: number; coverage: number; similarity: number | null }

/** Below this similarity a passage is treated as unrelated. Calibrated in docs/AI_EVALUATION.md. */
export const MIN_SIMILARITY = 0.57;
const RRF = 60, NEUTRAL = 0.5;

const QUESTION = new Set('what when where who whom which why how did does do is are was were can could should would find show list tell give about any all there get got have had say said mention mentioned save saved'.split(' ').concat(QUESTION_INDIC));
export const queryTerms = (q: string): string[] => [...new Set(words(q).filter((w) => !QUESTION.has(w)))].slice(0, 16);
/**
 * The words to look for. With words alone, a short question must match in full, and no invoice contains the "much" of "How much is the invoice?".
 * The order and limits used together with a search model were measured with such words counted (docs/AI_EVALUATION.md), so there they stay.
 */
export const searchTerms = (q: string, wordsOnly: boolean): string[] => queryTerms(wordsOnly ? q.replace(/\bhow\s+(?:much|many|long|often|far)\b/gi, ' ') : q);
const quote = (t: string) => `"${t.replace(/"/g, '""')}"`;

export async function search(repo: Repo, query: string, f: Filters = {}, embedder?: EmbeddingProvider | null, limit = 40): Promise<Hit[]> {
  const terms = searchTerms(query, !embedder), kinds = f.kinds ?? ['item', 'chunk', 'task', 'expense', 'subscription'];
  const allowed = await itemFilter(repo, f), own = await rowFilter(repo, f);
  const ok = (h: { ref: string; kind: string; item_id: string | null }) => {
    if (!kinds.includes(h.kind as SearchKind)) return false;
    if (allowed === null) return true;
    return own && h.kind !== 'item' && h.kind !== 'chunk' ? own.has(h.ref) : h.item_id !== null && allowed.has(h.item_id);
  };

  const hits = new Map<string, Hit>(), matched = new Map<string, Set<string>>();
  if (terms.length) {
    const match = terms.map((t) => `${quote(isIndic(t) ? stemIndic(t) : t)}${t.length > 2 ? '*' : ''}`).join(' OR ');
    const rows = await repo.db.all<{ ref: string; kind: SearchKind; item_id: string | null; text: string }>(
      `SELECT r.ref, r.kind, r.item_id, search.title || ' ' || search.body AS text FROM search JOIN search_ref r ON r.n = search.rowid
       WHERE search MATCH ? ORDER BY bm25(search, 3.0, 1.0) LIMIT 200`, [match]);
    rows.filter(ok).forEach((r, i) => {
      const have = words(r.text), found = terms.filter((t) => occurs(t, have));
      matched.set(r.ref, new Set(found));
      hits.set(r.ref, { kind: r.kind, id: r.ref, item_id: r.item_id, score: 1 / (RRF + i) + (found.length / terms.length) * 0.012, coverage: found.length / terms.length, similarity: null });
    });
  }
  if (embedder && kinds.includes('chunk') && query.trim()) {
    let vector: string | undefined;
    try { [vector] = await embedder.embed([query], true); } catch { /* keyword results still stand */ }
    if (vector) {
      const q = decodeVector(vector), scored: [string, string, number][] = [], nearest = new Map<string, number>();
      for (const [id, { item, vec, model }] of await repo.allVectors()) if (model === embedder.model && (allowed === null || allowed.has(item))) scored.push([id, item, calibrated(model, cosine(q, vec))]); // numbers of another model mean something else
      scored.sort((a, b) => b[2] - a[2]);
      scored.forEach(([id, item, sim], i) => {
        if (!nearest.has(item)) nearest.set(item, sim);
        const h = hits.get(id);
        if (h) h.similarity = sim; else if (i < (f.nearest ?? 0) || (i < 60 && sim >= MIN_SIMILARITY)) hits.set(id, { kind: 'chunk', id, item_id: item, score: 0, coverage: 0, similarity: sim });
      });
      // Meaning decides the order. Shared words only add to it, because words like "time" or "cost" are shared by chance; but whoever types a
      // name or a number wants exactly that. Rows without a passage of their own, such as tasks, count as average in meaning.
      for (const h of hits.values()) {
        const title = h.kind === 'chunk' && h.item_id ? matched.get(h.item_id) : undefined;
        if (title) h.coverage = new Set([...title, ...(matched.get(h.id) ?? [])]).size / terms.length;
        const sim = h.similarity ?? (h.kind === 'item' ? nearest.get(h.id) : undefined) ?? NEUTRAL;
        h.score = sim + h.coverage * 0.1 + (h.coverage === 1 ? 0.2 : 0);
      }
    }
  }
  return [...hits.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

const stem = (w: string) => isIndic(w) ? stemIndic(w) : w.replace(/(?:ies|ied)$/, 'y').replace(/(?:ing|ed|es|s)$/, '');
const occurs = (t: string, have: string[]) => have.some((w) => w.startsWith(t) || (t.length > 4 && t.startsWith(w) && w.length > 3) || stem(w) === stem(t));

/** The words of a question that a text does not contain, in any form. "How much" and the like ask for something and are not looked for. */
const HOW = /^(?:much|many|long|often|far)$/;
export const missingTerms = (question: string, text: string): string[] => { const have = words(text); return queryTerms(question).filter((t) => !HOW.test(t) && !occurs(t, have)); };

async function itemFilter(repo: Repo, f: Filters): Promise<Set<string> | null> {
  if (!f.itemKinds?.length && !f.category && !f.range && !f.entityId && !f.itemId) return null;
  const where: string[] = [], params: (string | number)[] = [];
  if (f.itemKinds?.length) { where.push(`kind IN (${f.itemKinds.map(() => '?').join(',')})`); params.push(...f.itemKinds); }
  if (f.category) { where.push('category = ?'); params.push(f.category); }
  if (f.range) { where.push('coalesce(occurred_at, created_at) >= ? AND coalesce(occurred_at, created_at) < ?'); params.push(fromIso(f.range.from).getTime(), fromIso(addDays(f.range.to, 1)).getTime()); }
  if (f.itemId) { where.push('id = ?'); params.push(f.itemId); }
  if (f.entityId) { where.push('id IN (SELECT item_id FROM mention WHERE entity_id = ? AND deleted = 0)'); params.push(f.entityId); }
  return new Set((await repo.db.all<{ id: string }>(`SELECT id FROM item WHERE deleted = 0 AND ${where.join(' AND ')}`, params)).map((r) => r.id));
}

/**
 * Tasks, money and questions have a date and a topic of their own, and many of them were typed in without any saved item. They are
 * filtered by that. Null when the filter is about saved items, such as "only recordings"; then only what came from those items counts.
 */
async function rowFilter(repo: Repo, f: Filters): Promise<Set<string> | null> {
  if (f.itemKinds?.length || f.entityId || f.itemId || (!f.category && !f.range)) return null;
  const day = "date(created_at / 1000, 'unixepoch', 'localtime')", date = { task: `coalesce(due_date, ${day})`, expense: `coalesce(spent_on, ${day})`, subscription: day, message: day };
  const out = new Set<string>();
  for (const [kind, when] of Object.entries(date)) {
    const where: string[] = [], params: string[] = [];
    if (f.category) { if (kind !== 'task' && kind !== 'expense') continue; where.push('category = ?'); params.push(f.category); }
    if (f.range) { where.push(`${when} BETWEEN ? AND ?`); params.push(f.range.from, f.range.to); }
    for (const r of await repo.db.all<{ id: string }>(`SELECT id FROM "${kind}" WHERE deleted = 0 AND ${where.join(' AND ')}`, params)) out.add(r.id);
  }
  return out;
}

export interface EntityHit { id: string; name: string; type: EntityType; n: number }
/** People, organisations, places and topics by name, the most mentioned first. A word must match the start of a word in the name. */
export async function findEntities(repo: Repo, query: string, limit = 5): Promise<EntityHit[]> {
  const terms = queryTerms(query).filter((t) => t.length > 1);
  if (!terms.length) return [];
  const rows = await repo.db.all<EntityHit>(`SELECT e.id, e.name, e.type, count(i.id) n FROM entity e JOIN mention m ON m.entity_id = e.id AND m.deleted = 0 JOIN item i ON i.id = m.item_id AND i.deleted = 0
    WHERE e.deleted = 0 GROUP BY e.id ORDER BY n DESC, e.name`);
  const score = (name: string) => { const have = words(name); return terms.filter((t) => have.some((w) => w.startsWith(t))).length; };
  return rows.map((r) => [score(r.name), r] as const).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, limit).map(([, r]) => r);
}

export interface ItemResult { item: Item; chunk: Chunk | null; score: number }
/** Search results as the user thinks of them: one row per saved thing, with the passage that matched. */
export async function groupByItem(repo: Repo, hits: Hit[]): Promise<ItemResult[]> {
  const best = new Map<string, { score: number; chunk: string | null }>();
  for (const h of hits) {
    if (!h.item_id || (h.kind !== 'chunk' && h.kind !== 'item')) continue;
    const b = best.get(h.item_id);
    if (!b) best.set(h.item_id, { score: h.score, chunk: h.kind === 'chunk' ? h.id : null });
    else { b.score = Math.max(b.score, h.score) + Math.min(b.score, h.score) * 0.01; b.chunk ??= h.kind === 'chunk' ? h.id : null; } // a long document must not win by its length
  }
  const out: ItemResult[] = [];
  for (const [id, b] of best) {
    const item = await repo.get('item', id);
    if (item) out.push({ item, chunk: b.chunk ? await repo.get('chunk', b.chunk) : null, score: b.score });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Items that share people, places or meaning with this one. */
export async function related(repo: Repo, itemId: string, limit = 6): Promise<{ item: Item; why: string }[]> {
  const score = new Map<string, { s: number; why: string }>();
  const shared = await repo.db.all<{ id: string; names: string; n: number }>(
    `SELECT m2.item_id id, group_concat(e.name, ', ') names, count(*) n FROM mention m1 JOIN mention m2 ON m2.entity_id = m1.entity_id AND m2.item_id <> m1.item_id AND m2.deleted = 0
     JOIN entity e ON e.id = m1.entity_id AND e.deleted = 0 WHERE m1.item_id = ? AND m1.deleted = 0 GROUP BY m2.item_id`, [itemId]);
  for (const r of shared) score.set(r.id, { s: r.n * 0.5, why: `Both mention ${r.names}` });
  const vectors = await repo.allVectors(), mine = [...vectors.values()].filter((v) => v.item === itemId).slice(0, 12);
  if (mine.length) {
    const sims = new Map<string, number>();
    for (const v of vectors.values()) if (v.item !== itemId) for (const m of mine) { if (m.model !== v.model) continue; const c = calibrated(m.model, cosine(m.vec, v.vec)); if (c > (sims.get(v.item) ?? 0)) sims.set(v.item, c); }
    for (const [id, c] of sims) if (c > 0.75) { const e = score.get(id); score.set(id, { s: (e?.s ?? 0) + c, why: e?.why ?? 'Similar content' }); }
  }
  const out: { item: Item; why: string }[] = [];
  for (const [id, v] of [...score].sort((a, b) => b[1].s - a[1].s).slice(0, limit)) { const item = await repo.get('item', id); if (item) out.push({ item, why: v.why }); }
  return out;
}

export type { Kind };
