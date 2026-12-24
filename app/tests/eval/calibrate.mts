/** Similarity of each question to every note: how well does a cut-off separate answers from noise, and what does int8 packing cost? */
import { cosine, decodeVector, encodeVector } from '../../core/vector';
import { NOTES, QUESTIONS, UNANSWERABLE } from './data';
const embed = async (input: string[]) => ((await (await fetch(process.env.EMBED_URL ?? 'http://127.0.0.1:8092/v1/embeddings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input }) })).json()) as { data: { embedding: number[] }[] }).data.map((d) => d.embedding);
const full = (a: number[], b: number[]) => { let d = 0, x = 0, y = 0; a.forEach((v, i) => { d += v * b[i]!; x += v * v; y += b[i]! ** 2; }); return d / Math.sqrt(x * y); };
const keys = Object.keys(NOTES), ask = 'Represent this sentence for searching relevant passages: ';
const notes = await embed(keys.map((k) => (process.env.TITLES ? `${NOTES[k]!.title}\n` : '') + NOTES[k]!.text)), qs = await embed([...QUESTIONS.map((q) => ask + q.q), ...UNANSWERABLE.map((q) => ask + q)]);
let same = 0;
qs.forEach((q, i) => {
  const f = notes.map((n) => full(q, n)), p = decodeVector(encodeVector(q)), s = notes.map((n) => cosine(p, decodeVector(encodeVector(n))));
  const order = (a: number[]) => a.map((_, j) => j).sort((x, y) => a[y]! - a[x]!).slice(0, 5).join();
  if (order(f) === order(s)) same++;
  const avg = f.reduce((x, y) => x + y) / f.length, sd = Math.sqrt(f.reduce((x, y) => x + (y - avg) ** 2, 0) / f.length), x = QUESTIONS[i], sorted = [...f].sort((a, b) => b - a);
  if (x) { const at = keys.indexOf(x.notes[0]!), r = sorted.indexOf(f[at]!); console.log(`right ${f[at]!.toFixed(3)} z ${((f[at]! - avg) / sd).toFixed(1)} rank ${r + 1} next ${sorted[r ? 0 : 1]!.toFixed(3)}  ${x.q}`); } else console.log(`none  ${sorted[0]!.toFixed(3)} z ${((sorted[0]! - avg) / sd).toFixed(1)}  ${UNANSWERABLE[i - QUESTIONS.length]}`);
});
console.log(`int8 keeps the exact top five in ${same} of ${qs.length} questions`);
