/** Side-by-side view of two saved items. Works from recorded facts and the text itself, so every line can be traced. */
import { normalize, sentences, words } from './extract';
import { itemText } from './pipeline';
import type { Repo } from './repo';
import type { Fact } from './schema';

export interface Comparison {
  facts: { label: string; a: Fact | null; b: Fact | null; same: boolean }[];
  shared: { id: string; name: string }[];
  onlyA: string[]; onlyB: string[]; common: number;
}
const likeness = (x: string, y: string) => { const a = new Set(words(x)), b = new Set(words(y)); if (!a.size || !b.size) return 0; return [...a].filter((w) => b.has(w)).length / Math.min(a.size, b.size); };

export async function compareItems(repo: Repo, a: string, b: string): Promise<Comparison> {
  const [fa, fb, ta, tb] = await Promise.all([repo.list('fact', "item_id = ? AND state <> 'rejected'", [a]), repo.list('fact', "item_id = ? AND state <> 'rejected'", [b]), itemText(repo, a), itemText(repo, b)]);
  const left = [...fb], facts: Comparison['facts'] = [];
  for (const f of fa) {
    let best = -1, score = 0.49;
    left.forEach((g, i) => { if (g.vtype !== f.vtype) return; const s = likeness(f.label, g.label); if (s > score) { score = s; best = i; } });
    const g = best >= 0 ? left.splice(best, 1)[0]! : null;
    facts.push({ label: f.label, a: f, b: g, same: !!g && (f.norm ?? normalize(f.value)) === (g.norm ?? normalize(g.value)) });
  }
  for (const g of left) facts.push({ label: g.label, a: null, b: g, same: false });
  facts.sort((x, y) => Number(!!y.a && !!y.b) - Number(!!x.a && !!x.b) || Number(x.same) - Number(y.same));
  const shared = await repo.db.all<{ id: string; name: string }>(
    'SELECT e.id, e.name FROM entity e JOIN mention x ON x.entity_id = e.id AND x.item_id = ? AND x.deleted = 0 JOIN mention y ON y.entity_id = e.id AND y.item_id = ? AND y.deleted = 0 WHERE e.deleted = 0 ORDER BY e.name', [a, b]);
  const sa = sentences(ta), sb = sentences(tb), ka = new Set(sa.map(normalize)), kb = new Set(sb.map(normalize));
  const only = (s: string[], other: Set<string>) => [...new Set(s)].filter((x) => words(x).length > 2 && !other.has(normalize(x))).slice(0, 40);
  return { facts, shared, onlyA: only(sa, kb), onlyB: only(sb, ka), common: [...ka].filter((k) => kb.has(k)).length };
}

export interface Version { id: string; title: string; saved: number; newer: boolean; same: boolean; changed: number }
const lines = (text: string) => [...new Set(sentences(text).filter((s) => words(s).length > 3).map(normalize))];
/**
 * Other saved items with mostly the same wording: a contract saved again after it was changed, or the same letter twice. A few phrases of
 * this item find candidates through the search index; then the full sentences are compared. Nothing is replaced or merged.
 */
export async function versionsOf(repo: Repo, id: string): Promise<Version[]> {
  const me = await repo.get('item', id);
  if (!me || (me.kind !== 'document' && me.kind !== 'photo')) return [];
  const mine = lines(await itemText(repo, id));
  if (mine.length < 3) return [];
  const step = Math.max(1, Math.floor(mine.length / 12)), phrases = mine.filter((_, i) => i % step === 0).slice(0, 12)
    .map((s) => (s.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).slice(0, 6)).filter((w) => w.length >= 4).map((w) => `"${w.join(' ')}"`);
  if (!phrases.length) return [];
  const near = await repo.db.all<{ item_id: string }>(`SELECT r.item_id, count(*) n FROM search JOIN search_ref r ON r.n = search.rowid JOIN item i ON i.id = r.item_id AND i.kind IN ('document', 'photo') AND i.deleted = 0
    WHERE search MATCH ? AND r.kind = 'chunk' AND r.item_id <> ? GROUP BY r.item_id ORDER BY n DESC LIMIT 8`, [phrases.join(' OR '), id]);
  const out: Version[] = [], at = (i: { occurred_at: number | null; created_at: number }) => i.occurred_at ?? i.created_at;
  for (const { item_id } of near) {
    const other = await repo.get('item', item_id), theirs = new Set(lines(await itemText(repo, item_id)));
    if (!other || theirs.size < 3) continue;
    const common = mine.filter((s) => theirs.has(s)).length, all = mine.length + theirs.size - common;
    if (common / all < 0.5) continue;
    out.push({ id: other.id, title: other.title, saved: at(other), newer: at(other) > at(me), same: common === all, changed: Math.max(mine.length, theirs.size) - common }); // a reworded sentence counts once
  }
  return out.sort((a, b) => b.saved - a.saved);
}
