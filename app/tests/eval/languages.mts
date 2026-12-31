/** Questions in Telugu and Hindi, and questions with several parts. Usage: npx tsx tests/eval/languages.mts indic|steps <label> <llm port> <embed port> [parallel]. Writes ../docs/eval/<part>-<label>.json */
import { mkdirSync, writeFileSync } from 'node:fs';
import { ask } from '../../core/assistant';
import { embedPending } from '../../core/pipeline';
import { newRepo, note } from '../helpers';
import { INDIC_NONE, INDIC_NOTES, INDIC_QUESTIONS } from './data-indic';
import { STEP_NOTES, STEP_QUESTIONS } from './data-steps';
import { directEmbedder, directLlm } from './direct';

const [part = 'indic', label = 'hub', llmPort = '8091', embedPort = '8092', wide = '3'] = process.argv.slice(2), now = new Date(2026, 11, 27, 9);
const repo = await newRepo(), llm = directLlm(llmPort, label), embedder = directEmbedder(embedPort);
const notes = part === 'indic' ? INDIC_NOTES : STEP_NOTES;
for (const n of notes) await note(repo, n.title, n.text, new Date(2026, 11, 20, 12).getTime());
while (await embedPending(repo, embedder)) { /* all */ }
type Case = { q: string; expect: string[]; all?: boolean; none?: boolean };
const cases: Case[] = part === 'indic' ? [...INDIC_QUESTIONS, ...INDIC_NONE.map((q) => ({ q, expect: [], none: true }))] : STEP_QUESTIONS;
const rows: { q: string; ok: boolean; none: boolean; quoted: boolean; state: string; s: number; answer: string }[] = [];
let next = 0;
await Promise.all(Array.from({ length: Number(wide) }, async () => {
  while (next < cases.length) {
    const c = cases[next++]!, t = performance.now(), a = await ask(c.q, [], { repo, llm, embedder, now }), has = (x: string) => a.content.toLowerCase().includes(x.toLowerCase());
    rows.push({ q: c.q, none: !!c.none, ok: c.none ? a.state === 'no_evidence' : c.all ? c.expect.every(has) : c.expect.some(has), quoted: a.engine === null, state: a.state, s: Math.round((performance.now() - t) / 100) / 10, answer: a.content });
  }
}));
const good = rows.filter((r) => !r.none), none = rows.filter((r) => r.none), s = [...rows].sort((a, b) => a.s - b.s)[rows.length >> 1]!.s;
const out = { part, label, correct: `${good.filter((r) => r.ok).length} of ${good.length}`, 'of these quoted': good.filter((r) => r.ok && r.quoted).length, 'said nothing is saved, rightly': `${none.filter((r) => r.ok).length} of ${none.length}`, 'median s': s, rows };
mkdirSync('../docs/eval', { recursive: true });
writeFileSync(`../docs/eval/${part}-${label}.json`, `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify({ ...out, rows: undefined }), '\n' + rows.filter((r) => !r.ok || process.env.ALL).map((r) => `${r.ok ? '+' : '-'} [${r.state}] ${r.q}\n     ${r.answer.replace(/\s+/g, ' ').slice(0, 230)}`).join('\n'));
