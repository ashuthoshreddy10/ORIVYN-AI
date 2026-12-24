import type { Repo } from './repo';
import type { EntityType } from './schema';

export interface Node { id: string; type: 'item' | EntityType; label: string; degree: number; x: number; y: number }
export interface Graph { nodes: Node[]; edges: [number, number][] }

/** The most connected people, organisations, places and topics, with the items that mention them. */
export async function buildGraph(repo: Repo, size: number, focus?: string, maxEntities = 24, maxItems = 40): Promise<Graph> {
  const ents = await repo.db.all<{ id: string; name: string; type: EntityType; n: number }>(
    `SELECT e.id, e.name, e.type, count(*) n FROM entity e JOIN mention m ON m.entity_id = e.id AND m.deleted = 0 WHERE e.deleted = 0
     ${focus ? 'AND (e.id = ?1 OR e.id IN (SELECT b.entity_id FROM mention a JOIN mention b ON a.item_id = b.item_id AND b.deleted = 0 WHERE a.entity_id = ?1 AND a.deleted = 0))' : ''}
     GROUP BY e.id ORDER BY ${focus ? 'e.id = ?1 DESC,' : ''} n DESC, e.name LIMIT ${maxEntities}`, focus ? [focus] : []);
  if (!ents.length) return { nodes: [], edges: [] };
  const marks = ents.map(() => '?').join(',');
  const links = await repo.db.all<{ item_id: string; entity_id: string; title: string }>(
    `SELECT m.item_id, m.entity_id, i.title FROM mention m JOIN item i ON i.id = m.item_id AND i.deleted = 0 WHERE m.deleted = 0 AND m.entity_id IN (${marks}) ORDER BY i.created_at DESC`, ents.map((e) => e.id));
  const nodes: Node[] = ents.map((e) => ({ id: e.id, type: e.type, label: e.name, degree: 0, x: 0, y: 0 })), at = new Map(nodes.map((n, i) => [n.id, i])), edges: [number, number][] = [];
  let items = 0;
  for (const l of links) {
    if (!at.has(l.item_id)) {
      if (items >= maxItems) continue;
      items++;
      at.set(l.item_id, nodes.length);
      nodes.push({ id: l.item_id, type: 'item', label: l.title || 'Untitled', degree: 0, x: 0, y: 0 });
    }
    const e: [number, number] = [at.get(l.entity_id)!, at.get(l.item_id)!];
    nodes[e[0]]!.degree++; nodes[e[1]]!.degree++;
    edges.push(e);
  }
  layout(nodes, edges, size);
  return { nodes, edges };
}

/** Small deterministic force layout: same data, same picture. */
export function layout(nodes: Node[], edges: [number, number][], size: number, steps = 220): void {
  const n = nodes.length, k = size / Math.sqrt(n + 1), pad = size * 0.07;
  nodes.forEach((v, i) => { const a = i * 2.39996, r = (size * 0.42 * Math.sqrt(i + 0.5)) / Math.sqrt(n); v.x = size / 2 + r * Math.cos(a); v.y = size / 2 + r * Math.sin(a); });
  for (let s = 0; s < steps; s++) {
    const heat = size * 0.06 * (1 - s / steps), dx = new Float64Array(n), dy = new Float64Array(n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const x = nodes[i]!.x - nodes[j]!.x, y = nodes[i]!.y - nodes[j]!.y, d2 = Math.max(x * x + y * y, 1), f = (k * k) / d2;
      dx[i]! += x * f; dy[i]! += y * f; dx[j]! -= x * f; dy[j]! -= y * f;
    }
    for (const [a, b] of edges) {
      const x = nodes[a]!.x - nodes[b]!.x, y = nodes[a]!.y - nodes[b]!.y, f = Math.sqrt(x * x + y * y) / k;
      dx[a]! -= x * f; dy[a]! -= y * f; dx[b]! += x * f; dy[b]! += y * f;
    }
    nodes.forEach((v, i) => {
      dx[i]! += (size / 2 - v.x) * 0.12; dy[i]! += (size / 2 - v.y) * 0.12;
      const d = Math.hypot(dx[i]!, dy[i]!) || 1, m = Math.min(d, heat);
      v.x = Math.min(size - pad, Math.max(pad, v.x + (dx[i]! / d) * m)); v.y = Math.min(size - pad, Math.max(pad, v.y + (dy[i]! / d) * m));
    });
  }
}
