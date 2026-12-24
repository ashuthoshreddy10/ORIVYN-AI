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
