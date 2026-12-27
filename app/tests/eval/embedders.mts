/**
 * Compares search models, without a hub. Usage: npx tsx tests/eval/embedders.mts <name>=<port>:<style> …   style: bge | e5 | gemma
 * Start each model with: llama-server -m <file> --embeddings --port <port>
 */
import { DEV_SETS } from './sets';
import { INDIC_NONE, INDIC_NOTES, INDIC_QUESTIONS } from './data-indic';

const STYLE = { bge: ['Represent this sentence for searching relevant passages: ', ''], e5: ['query: ', 'passage: '], gemma: ['task: search result | query: ', 'title: none | text: '] } as const;
const embed = async (port: string, texts: string[]) => {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 16) {
    const r = await fetch(`http://127.0.0.1:${port}/v1/embeddings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: texts.slice(i, i + 16) }) });
    if (!r.ok) throw new Error(`${port}: ${r.status} ${(await r.text()).slice(0, 200)}`);
    out.push(...((await r.json()) as { data: { index: number; embedding: number[] }[] }).data.sort((a, b) => a.index - b.index).map((d) => { const n = Math.hypot(...d.embedding); return d.embedding.map((x) => x / n); }));
  }
  return out;
};
const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i]!, 0), f = (n: number) => n.toFixed(2);
await Promise.all(process.argv.slice(2).map(async (arg) => {
  const [name, rest] = arg.split('=') as [string, string], [port, style] = rest.split(':') as [string, keyof typeof STYLE], [q, d] = STYLE[style], lines: string[] = [`## ${name}`];
  const test = async (label: string, notes: { id: string; title: string; text: string }[], questions: { q: string; ok: string[] }[], none: string[]) => {
    const V = await embed(port, notes.map((n) => `${d}${n.title}\n${n.text}`)), t = performance.now(), Q = await embed(port, questions.map((x) => q + x.q)), ms = (performance.now() - t) / questions.length, right: number[] = [], miss: string[] = [];
    let one = 0, three = 0;
    questions.forEach((x, i) => {
      const order = notes.map((n, j) => [n.id, dot(Q[i]!, V[j]!)] as const).sort((a, b) => b[1] - a[1]), rank = order.findIndex(([id]) => x.ok.includes(id));
      if (rank === 0) one++; else miss.push(`${x.q} (${rank + 1})`);
      if (rank < 3) three++;
      right.push(order[rank]![1]);
    });
    const N = none.length ? (await embed(port, none.map((x) => q + x))).map((v) => Math.max(...V.map((w) => dot(v, w)))) : [], sort = (a: number[]) => [...a].sort((x, y) => x - y);
    lines.push(`${label}: first ${one}/${questions.length}, in three ${three}/${questions.length}, right note min ${f(sort(right)[0]!)} median ${f(sort(right)[right.length >> 1]!)}, nothing saved median ${N.length ? f(sort(N)[N.length >> 1]!) : '-'} max ${N.length ? f(Math.max(...N)) : '-'}, ${ms.toFixed(0)} ms a question${miss.length ? `\n   not first: ${miss.slice(0, 8).join(' | ')}` : ''}`);
  };
  const own = INDIC_QUESTIONS.filter((x) => !x.cross).map((x) => ({ q: x.q, ok: [x.n] })), cross = INDIC_QUESTIONS.filter((x) => x.cross).map((x) => ({ q: x.q, ok: [x.n] }));
  await test('Telugu and Hindi', INDIC_NOTES, own, INDIC_NONE);
  await test('English about them', INDIC_NOTES, cross, []);
  for (const s of DEV_SETS) await test(s.label, s.notes, s.questions, s.none);
  console.log(lines.join('\n'));
}));
