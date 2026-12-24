import type { EmbeddingProvider } from './ai';
import { fromIso, addDays, type Range } from './dates';
import { words } from './extract';
import type { Repo } from './repo';
import type { Chunk, Item, ItemKind, Kind } from './schema';
import { cosine, decodeVector } from './vector';

export type SearchKind = 'item' | 'chunk' | 'task' | 'expense' | 'subscription' | 'message';
export interface Filters { kinds?: SearchKind[]; itemKinds?: ItemKind[]; category?: string; range?: Range | null; entityId?: string }
export interface Hit { kind: SearchKind; id: string; item_id: string | null; score: number; coverage: number; similarity: number | null }

/** Below this similarity a passage is treated as unrelated. Calibrated in docs/AI_EVALUATION.md. */
export const MIN_SIMILARITY = 0.57;
const RRF = 60;

const QUESTION = new Set('what when where who whom which why how did does do is are was were can could should would find show list tell give about any all there get got have had say said mention mentioned save saved'.split(' '));
export const queryTerms = (q: string): string[] => [...new Set(words(q).filter((w) => !QUESTION.has(w)))].slice(0, 16);
const quote = (t: string) => `"${t.replace(/"/g, '""')}"`;

export async function search(repo: Repo, query: string, f: Filters = {}, embedder?: EmbeddingProvider | null, limit = 40): Promise<Hit[]> {
  const terms = queryTerms(query), kinds = f.kinds ?? ['item', 'chunk', 'task', 'expense', 'subscription'];
  const allowed = await itemFilter(repo, f);
  const ok = (h: { kind: string; item_id: string | null }) => kinds.includes(h.kind as SearchKind) && (allowed === null || (h.item_id !== null && allowed.has(h.item_id)));

  const hits = new Map<string, Hit>();
  if (terms.length) {
    const match = terms.map((t) => `${quote(t)}${t.length > 2 ? '*' : ''}`).join(' OR ');
    const rows = await repo.db.all<{ ref: string; kind: SearchKind; item_id: string | null; text: string }>(
      `SELECT r.ref, r.kind, r.item_id, search.title || ' ' || search.body AS text FROM search JOIN search_ref r ON r.n = search.rowid
       WHERE search MATCH ? ORDER BY bm25(search, 3.0, 1.0) LIMIT 200`, [match]);
    rows.filter(ok).forEach((r, i) => {
      const have = words(r.text);
      const n = terms.filter((t) => have.some((w) => w.startsWith(t) || (t.length > 4 && t.startsWith(w) && w.length > 3) || stem(w) === stem(t))).length;
      hits.set(r.ref, { kind: r.kind, id: r.ref, item_id: r.item_id, score: 1 / (RRF + i) + (n / terms.length) * 0.012, coverage: n / terms.length, similarity: null });
    });
  }
  if (embedder && kinds.includes('chunk') && query.trim()) {
    let vector: string | undefined;
    try { [vector] = await embedder.embed([query], true); } catch { /* keyword results still stand */ }
    if (vector) {
      const q = decodeVector(vector), scored: [string, string, number][] = [];
      for (const [id, { item, vec }] of await repo.allVectors()) if (allowed === null || allowed.has(item)) scored.push([id, item, cosine(q, vec)]);
      scored.sort((a, b) => b[2] - a[2]);
      scored.slice(0, 60).forEach(([id, item, sim], i) => {
        const h = hits.get(id);
        if (h) { h.score += 1 / (RRF + i); h.similarity = sim; } else if (sim >= MIN_SIMILARITY) hits.set(id, { kind: 'chunk', id, item_id: item, score: 1 / (RRF + i), coverage: 0, similarity: sim });
      });
    }
  }
  return [...hits.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}

const stem = (w: string) => w.replace(/(?:ies|ied)$/, 'y').replace(/(?:ing|ed|es|s)$/, '');

async function itemFilter(repo: Repo, f: Filters): Promise<Set<string> | null> {
  if (!f.itemKinds?.length && !f.category && !f.range && !f.entityId) return null;
  const where: string[] = [], params: (string | number)[] = [];
  if (f.itemKinds?.length) { where.push(`kind IN (${f.itemKinds.map(() => '?').join(',')})`); params.push(...f.itemKinds); }
  if (f.category) { where.push('category = ?'); params.push(f.category); }
  if (f.range) { where.push('coalesce(occurred_at, created_at) >= ? AND coalesce(occurred_at, created_at) < ?'); params.push(fromIso(f.range.from).getTime(), fromIso(addDays(f.range.to, 1)).getTime()); }
  if (f.entityId) { where.push('id IN (SELECT item_id FROM mention WHERE entity_id = ? AND deleted = 0)'); params.push(f.entityId); }
  return new Set((await repo.db.all<{ id: string }>(`SELECT id FROM item WHERE deleted = 0 AND ${where.join(' AND ')}`, params)).map((r) => r.id));
}

export interface ItemResult { item: Item; chunk: Chunk | null; score: number }
/** Search results as the user thinks of them: one row per saved thing, with the passage that matched. */
export async function groupByItem(repo: Repo, hits: Hit[]): Promise<ItemResult[]> {
  const best = new Map<string, { score: number; chunk: string | null }>();
  for (const h of hits) {
    if (!h.item_id || (h.kind !== 'chunk' && h.kind !== 'item')) continue;
    const b = best.get(h.item_id);
    if (!b) best.set(h.item_id, { score: h.score, chunk: h.kind === 'chunk' ? h.id : null });
    else { b.score += h.score * 0.3; b.chunk ??= h.kind === 'chunk' ? h.id : null; }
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
    for (const v of vectors.values()) if (v.item !== itemId) for (const m of mine) { const c = cosine(m.vec, v.vec); if (c > (sims.get(v.item) ?? 0)) sims.set(v.item, c); }
    for (const [id, c] of sims) if (c > 0.75) { const e = score.get(id); score.set(id, { s: (e?.s ?? 0) + c, why: e?.why ?? 'Similar content' }); }
  }
  const out: { item: Item; why: string }[] = [];
  for (const [id, v] of [...score].sort((a, b) => b[1].s - a[1].s).slice(0, limit)) { const item = await repo.get('item', id); if (item) out.push({ item, why: v.why }); }
  return out;
}

export type { Kind };
