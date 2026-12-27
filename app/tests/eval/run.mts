/**
 * Measures the app's own core against a running hub. Usage: npm run eval -- retrieval|answers|fresh|extraction|held-answers|new-answers|last-answers|held-extraction [label]
 * Writes ../docs/eval/<part>-<label>.json. Numbers are only as broad as the small hand-written set in data.ts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { ask, UNSURE } from '../../core/assistant';
import type { ChatMessage, EmbeddingProvider, LLMProvider } from '../../core/ai';
import { fromIso } from '../../core/dates';
import { Hub, HubEmbedder, HubLLM } from '../../core/hub';
import { embedPending, enrich, itemText, review } from '../../core/pipeline';
import type { Repo } from '../../core/repo';
import { groupByItem, search } from '../../core/search';
import { newRepo, note } from '../helpers';
import { directEmbedder, directLlm } from './direct';
import { DOCS, FRESH, FRESH_NONE, HELD_DOCS, HELD_NONE, HELD_NOTES, HELD_QUESTIONS, LAST_NONE, LAST_NOTES, LAST_QUESTIONS, NEW_NONE, NEW_NOTES, NEW_QUESTIONS, NOTES, QUESTIONS, UNANSWERABLE } from './data';

const [part = 'retrieval', label = 'hub'] = process.argv.slice(2), HUB = process.env.HUB_URL ?? 'http://127.0.0.1:8000', NOW = new Date('2026-12-08T09:00:00');
const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d, mean = (a: number[]) => (a.length ? round(a.reduce((x, y) => x + y, 0) / a.length) : null);
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]!;
const ratio = (hit: number, of: number) => ({ hit, of, share: of ? round(hit / of) : null });
async function pool<T, R>(items: T[], width: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]!); } }));
  return out;
}

const web = (u: string, i: Record<string, unknown>) => fetch(u, i as RequestInit);
/** With LLM_PORT and EMBED_PORT set, two llama.cpp servers are asked directly and no hub is needed. */
const { LLM_PORT, EMBED_PORT } = process.env, straight = !!(LLM_PORT && EMBED_PORT);
const session = straight ? null! : await Hub.open(HUB, 'register', `eval-${Date.now()}@example.com`, 'evaluation only account', 'eval', web);
const hub = straight ? null! : new Hub(session, web, () => undefined), base: LLMProvider = straight ? directLlm(LLM_PORT, label) : new HubLLM(hub, 'hub', label), embedder: EmbeddingProvider = straight ? directEmbedder(EMBED_PORT) : new HubEmbedder(hub, 'hub', 'embeddinggemma-2');
/** Counts prompt and answer size on the way through. Tokens are estimated at 4 characters each, because the hub does not report them. */
function metered() {
  const use = { in: 0, out: 0, first: 0 }, size = (m: ChatMessage[]) => m.reduce((n, x) => n + x.content.length, 0);
  const llm: LLMProvider = {
    place: label.startsWith('phone') ? 'device' : 'hub', label, budget: label.startsWith('phone') ? 3600 : base.budget,
    async *stream(m, max, signal) { const t = performance.now(); use.in += size(m); for await (const x of base.stream(m, max, signal)) { use.first ||= performance.now() - t; use.out += x.length; yield x; } },
    async json(m, s, max) { use.in += size(m); const r = await base.json(m, s, max); use.out += JSON.stringify(r).length; return r; },
  };
  return { llm, use };
}
async function library(e: EmbeddingProvider | null, notes = NOTES): Promise<{ repo: Repo; ids: Map<string, string> }> {
  const repo = await newRepo(), ids = new Map<string, string>();
  for (const [k, n] of Object.entries(notes)) ids.set(await note(repo, n.title, n.text, fromIso(n.at, '12:00').getTime()), k);
  if (e) while (await embedPending(repo, e)) { /* until all are embedded */ }
  return { repo, ids };
}

async function retrieval() {
  const { repo, ids } = await library(embedder), modes = { words: null, 'words and meaning': embedder } as const, out: Record<string, unknown> = {};
  for (const [name, e] of Object.entries(modes)) {
    const rows: { q: string; rank: number; para: boolean; ms: number }[] = [];
    for (const x of QUESTIONS) {
      const t = performance.now(), found = (await groupByItem(repo, await search(repo, x.q, { kinds: ['item', 'chunk'] }, e))).map((r) => ids.get(r.item.id)!);
      rows.push({ q: x.q, rank: found.findIndex((f) => x.notes.includes(f)) + 1, para: !!x.para, ms: performance.now() - t });
    }
    const at = (k: number, set = rows) => mean(set.map((r) => (r.rank && r.rank <= k ? 1 : 0)));
    out[name] = { 'recall@1': at(1), 'recall@3': at(3), 'recall@10': at(10), 'mrr@10': mean(rows.map((r) => (r.rank && r.rank <= 10 ? 1 / r.rank : 0))), 'recall@3 paraphrased': at(3, rows.filter((r) => r.para)), 'ms median': round(pct(rows.map((r) => r.ms), 0.5), 0), missed: rows.filter((r) => r.rank !== 1).map((r) => ({ q: r.q, rank: r.rank })) };
  }
  const quiet = await Promise.all(UNANSWERABLE.map(async (q) => (await search(repo, q, { kinds: ['item', 'chunk'] }, embedder)).filter((h) => h.similarity !== null).map((h) => h.similarity!).sort((a, b) => b - a)[0] ?? 0));
  const good = await Promise.all(QUESTIONS.map(async (x) => (await search(repo, x.q, { kinds: ['chunk'] }, embedder)).find((h) => x.notes.includes(ids.get(h.item_id!)!))?.similarity ?? 0));
  return { notes: ids.size, questions: QUESTIONS.length, ...out, 'similarity to the right note': { min: round(Math.min(...good)), median: round(pct(good, 0.5)) }, 'top similarity when nothing was saved': { median: round(pct(quiet, 0.5)), max: round(Math.max(...quiet)) } };
}

async function answers(QS = QUESTIONS, NONE = UNANSWERABLE, notes = NOTES) {
  const { repo, ids } = await library(embedder, notes);
  const run = async (q: string) => { const { llm, use } = metered(), t = performance.now(), a = await ask(q, [], { repo, llm, embedder, now: NOW }); return { q, a, ms: performance.now() - t, use }; };
  const good = await pool(QS, 2, async (x) => { const r = await run(x.q); return { ...r, right: x.answer.test(r.a.content), cited: r.a.citations.map((c) => x.notes.includes(ids.get(c.item_id ?? '') ?? '')) }; });
  const none = await pool(NONE, 2, run), cites = good.flatMap((r) => r.cited), refused = none.filter((r) => r.a.state === 'no_evidence' || r.a.content.startsWith(UNSURE));
  return {
    'correct answers': ratio(good.filter((r) => r.right).length, good.length), 'of these, answered by the model itself': good.filter((r) => r.right && r.a.state !== 'data').length, 'of these, shown as a quoted passage': good.filter((r) => r.right && r.a.state === 'data').length, 'wrong but marked as checked': good.filter((r) => !r.right && r.a.state === 'grounded').length, 'citations pointing at the right note': ratio(cites.filter(Boolean).length, cites.length), 'answers with a citation': ratio(good.filter((r) => r.a.citations.length).length, good.length),
    'claimed no answer, when nothing was saved': ratio(refused.length, none.length), 'seconds per answer': { median: round(pct(good.map((r) => r.ms), 0.5) / 1000, 1), p90: round(pct(good.map((r) => r.ms), 0.9) / 1000, 1) }, 'seconds to first word': round(pct(good.filter((r) => r.use.first).map((r) => r.use.first), 0.5) / 1000, 1),
    'tokens per answer, estimated': { in: Math.round(mean(good.map((r) => r.use.in))! / 4), out: Math.round(mean(good.map((r) => r.use.out))! / 4) },
    wrong: [...good.filter((r) => !r.right || r.cited.includes(false)), ...none.filter((r) => !refused.includes(r))].map((r) => ({ q: r.q, said: r.a.content, state: r.a.state })),
  };
}

async function extraction(docs = DOCS) {
  const score = async (withModel: boolean) => {
    const c = { facts: [0, 0], tasks: [0, 0], due: [0, 0], extra: 0, category: 0, money: [0, 0], quotes: [0, 0] }, notes: unknown[] = [], secs: number[] = [];
    await pool(docs, withModel ? 2 : 1, async (d) => {
      const repo = await newRepo(), id = await note(repo, '', d.text, fromIso(d.at, '12:00').getTime()), t = performance.now();
      if (withModel) await enrich(repo, base, 1); else await review(repo, id);
      secs.push((performance.now() - t) / 1000);
      const item = (await repo.get('item', id))!, facts = await repo.list('fact', 'item_id = ?', [id]), sug = await repo.list('suggestion', 'item_id = ?', [id]), text = await itemText(repo, id), miss: string[] = [];
      for (const f of d.facts) { const ok = facts.some((x) => x.norm === f) || sug.some((s) => { const p = s.payload as unknown as Record<string, unknown>; return p.spent_on === f || p.next_renewal === f || `${p.amount_minor} ${p.currency}` === f || p.due_date === f; }); c.facts[1]!++; if (ok) c.facts[0]!++; else miss.push(`fact ${f}`); }
      const tasks = sug.filter((s) => s.type === 'task').map((s) => s.payload as unknown as { title: string; due_date: string | null }), used = new Set<unknown>();
      for (const want of d.tasks) { const got = tasks.find((x) => want.match.test(x.title) && !used.has(x)); c.tasks[1]!++; c.due[1]!++; if (got) { used.add(got); c.tasks[0]!++; if (got.due_date === want.due) c.due[0]!++; else miss.push(`due ${got.title}: ${got.due_date}, expected ${want.due}`); } else miss.push(`task ${want.match}`); }
      const extra = tasks.filter((x) => !used.has(x)); c.extra += extra.length;
      if (item.category === d.category) c.category++; else miss.push(`category ${item.category}, expected ${d.category}`);
      for (const [type, want] of [['expense', d.expense], ['subscription', d.subscription]] as const) { const got = sug.find((s) => s.type === type)?.payload as unknown as { amount_minor: number; currency: string } | undefined; if (want) { c.money[1]!++; if (got?.amount_minor === want[0] && got.currency === want[1]) c.money[0]!++; else miss.push(`${type} ${JSON.stringify(got)}`); } else if (got) miss.push(`unexpected ${type} ${JSON.stringify(got)}`); }
      const flat = (s: string) => s.replace(/\s+/g, ' ').toLowerCase();
      for (const s of sug) if (s.quote) { c.quotes[1]!++; if (flat(text).includes(flat(s.quote))) c.quotes[0]!++; }
      if (miss.length || extra.length) notes.push({ doc: d.name, miss, extra: extra.map((x) => x.title) });
    });
    const r = (x: number[]) => ratio(x[0]!, x[1]!);
    return { 'dates and amounts found': r(c.facts), 'tasks found': r(c.tasks), 'due dates right': r(c.due), 'tasks that should not be there': c.extra, 'category right': ratio(c.category, docs.length), 'expense or subscription right': r(c.money), 'quotes found word for word in the source': r(c.quotes), 'seconds per item, median': round(pct(secs, 0.5), 1), notes };
  };
  // The model is not fully repeatable, so three runs are kept side by side instead of one lucky number.
  return { documents: docs.length, 'rules only': await score(false), 'rules and model, three runs': [await score(true), await score(true), await score(true)] };
}

const parts = { retrieval, answers: () => answers(), fresh: () => answers(FRESH, FRESH_NONE), extraction: () => extraction(),
  'held-answers': () => answers(HELD_QUESTIONS, HELD_NONE, { ...NOTES, ...HELD_NOTES }), 'new-answers': () => answers(NEW_QUESTIONS, NEW_NONE, { ...NOTES, ...HELD_NOTES, ...NEW_NOTES }), 'last-answers': () => answers(LAST_QUESTIONS, LAST_NONE, { ...NOTES, ...HELD_NOTES, ...NEW_NOTES, ...LAST_NOTES }), 'held-extraction': () => extraction(HELD_DOCS) }, began = Date.now();
try {
  const result = { part, label, date: new Date().toISOString().slice(0, 10), result: await parts[part as keyof typeof parts](), seconds: 0 };
  result.seconds = Math.round((Date.now() - began) / 1000);
  mkdirSync('../docs/eval', { recursive: true });
  writeFileSync(`../docs/eval/${part}-${label}.json`, `${JSON.stringify(result, null, 1)}\n`);
  console.log(JSON.stringify(result, null, 1));
} finally { if (!straight) await hub.deleteAccount('evaluation only account'); }
