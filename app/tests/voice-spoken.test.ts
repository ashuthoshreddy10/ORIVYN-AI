/**
 * What the speech recognition really wrote down (tests/spoken/heard.json, made by wakeword/spoken.py), read by the rules of the app.
 * Two numbers for each language: the requests as they are written, and as they were heard. The second may not become worse.
 * SENTENCES=fresh.json takes the sentences that were not used for improving the rules.
 * HEARD=<file> reads another file, REPORT=<file> writes down what went wrong, as text or, for wakeword/compare.py, as <file>.json.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Brain, type Turn } from '../core/voice/brain';
import type { ActionName, VoiceAction } from '../core/voice/actions';
import { confirms } from '../core/voice/answers';
import { AGREE, phrase } from '../core/voice/phrases';
import { newRepo, note } from './helpers';

type Lang = 'en' | 'hi' | 'te';
interface Want { a: string; title?: string; /** Its new name. */ to?: string; date?: string; time?: string; minor?: number; minutes?: number }
interface Heard { lang: Lang; i: number; answer: boolean; voice: string; way: string; sound: string; text: string }
const at = (f: string) => join(__dirname, 'spoken', f), S = JSON.parse(readFileSync(at(process.env.SENTENCES ?? 'sentences.json'), 'utf8')) as { tasks: string[]; answers: Record<Lang, [string, 'yes' | 'no' | 'again'][]> } & Record<Lang, [string, Want][]>;
const LANGS: Lang[] = ['en', 'hi', 'te'], now = new Date(2026, 11, 28, 10, 0), signal = new AbortController().signal;

const repo = await newRepo(() => now.getTime());
for (const [i, title] of S.tasks.entries()) await repo.put('task', null, { title, notes: '', priority: 0, category: '', due_date: '2026-12-30', due_time: `${String(9 + i).padStart(2, '0')}:00`, remind_at: new Date(2026, 11, 30, 9 + i).getTime(), item_id: null, recurrence: null, done_at: null, series_id: null, created_at: now.getTime() });
// What the questions among the sentences ask about: a question is only handed on when something saved fits it.
await note(repo, 'Home', 'My rent agreement ends in June. The gas meter number is 4471. मेरा रेंट एग्रीमेंट जून में खत्म होता है। నా రెంట్ అగ్రిమెంట్ జూన్‌లో ముగుస్తుంది.', now.getTime());
const no = async () => { throw new Error('not here'); };
/** Only reads: nothing is carried out, so one database serves all sentences. */
const brain = () => Object.assign(new Brain({ repo, now: () => now, outside: { open: no, record: no, timer: no, dial: no, message: no, share: no, stopListening: no }, ask: no, llm: () => null, events: () => undefined, standing: async () => ({ locked: false, currency: 'INR', name: '' }) }), { touched: true }); // the microphone was opened by hand, which allows the most

const letters = (s: string) => s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
function near(a: string, b: string): boolean {
  const x = letters(a), y = letters(b), d = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) { let up = d[0]!; d[0] = i; for (let j = 1; j <= y.length; j++) { const t = d[j]!; d[j] = Math.min(d[j]! + 1, d[j - 1]! + 1, up + (x[i - 1] === y[j - 1] ? 0 : 1)); up = t; } }
  return d[y.length]! <= Math.max(x.length, y.length) * 0.35;
}
const NOT_FOUND = LANGS.map((l) => phrase('noItem', l));
const planOf = (t: Turn): VoiceAction | null => (t.type === 'run' || t.type === 'confirm' ? t.plan.actions[0]! : null);
function wrong(t: Turn, want: Want): string | null {
  const a = planOf(t);
  if (want.a === 'none') return a && a.action !== 'answer' ? `did ${a.action}` : null; // looking something up changes nothing
  // Handed to the assistant, who has nothing saved that fits the words. Counted as before this was found out beforehand, so that the shares can be compared.
  if (want.a === 'answer' && t.type === 'reply' && NOT_FOUND.includes(t.reply.show)) return null;
  if (!a) return t.type === 'reply' ? `said “${t.reply.show}”` : 'asked which';
  if (a.action !== want.a) return `took it as ${a.action}`;
  const p = a.parameters as Record<string, unknown>, title = (p.title ?? p.merchant ?? p.body ?? p.screen ?? '') as string;
  if (want.date && (p.due_date ?? p.spent_on) !== want.date) return `date ${String(p.due_date ?? p.spent_on)}`;
  if (want.time && p.due_time !== want.time) return `time ${String(p.due_time)}`;
  if (want.to && !near(String(p.to), want.to)) return `new name “${String(p.to)}”`;
  if (want.minor && p.amount_minor !== want.minor) return `amount ${String(p.amount_minor)}`;
  if (want.minutes && p.minutes !== want.minutes) return `minutes ${String(p.minutes)}`;
  // The names of what is there must be right. A new title may have a misheard letter.
  if (want.title && !(S.tasks.includes(want.title) ? title === want.title : near(title, want.title))) return `about “${title}”`;
  return null;
}
/** What was said after "Delete it?". Only a finger deletes: the right end of a spoken yes is that the question is still open. */
async function answer(text: string): Promise<'yes' | 'no' | 'again'> {
  const b = brain(); await b.hear(`Delete the ${S.tasks[1]} task`, signal);
  const t = await b.hear(text, signal);
  return t.type === 'run' && planOf(t)?.action === 'delete_task' ? 'yes' : t.type === 'reply' && !b.asking ? 'no' : 'again';
}
const right = (got: string, want: string) => got === (want === 'yes' ? 'again' : want);

describe('the requests as they are written', () => {
  it.each(LANGS)('%s: every one is understood', async (lang) => {
    const bad: string[] = [];
    for (const [text, want] of S[lang]) { const w = wrong(await brain().hear(text, signal), want); if (w) bad.push(`${text} ${w}`); }
    for (const [text, want] of S.answers[lang]) { const g = await answer(text); if (!right(g, want)) bad.push(`${text} ${g}`); }
    expect(bad).toEqual([]);
  });
});

const NAMED = JSON.parse(readFileSync(at('named.json'), 'utf8')) as typeof S;
const actionsOf = (lang: Lang, text: string) => (Object.keys(AGREE) as ActionName[]).filter((a) => text.startsWith(AGREE[a]![lang]));
it.each(LANGS)('%s: what the app asks people to say is taken as the yes it is', (lang) => {
  for (const [text] of NAMED.answers[lang]) { expect(actionsOf(lang, text), text).not.toEqual([]); for (const a of actionsOf(lang, text)) expect(confirms(text, a, ''), text).toBe(true); }
});
describe.runIf(existsSync(at('heard-named.json')))('the same, as it was heard', () => {
  const heard = existsSync(at('heard-named.json')) ? (JSON.parse(readFileSync(at('heard-named.json'), 'utf8')) as { least: Record<string, number>; heard: Heard[] }) : { least: {}, heard: [] };
  it.each(Object.entries(heard.least))('%s: not worse than %s', (k, least) => {
    const all = heard.heard.filter((h) => `${h.lang}, ${h.sound}` === k), good = all.filter((h) => actionsOf(h.lang, NAMED.answers[h.lang][h.i]![0]).every((a) => confirms(h.text, a, '')));
    if (process.env.REPORT) console.log(k, good.length, 'of', all.length, all.filter((h) => !good.includes(h)).map((h) => `${NAMED.answers[h.lang][h.i]![0]} → ${h.text}`));
    expect(good.length / all.length).toBeGreaterThanOrEqual(least);
  });
});

const file = process.env.HEARD ?? at('heard.json');
describe.runIf(existsSync(file))('the requests as they were heard', async () => {
  const all = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as { least: Record<string, number>; heard: Heard[]; /** What was written down although nobody spoke to the app, by kind. */ noise?: Record<string, string[]> }) : { least: {}, heard: [] };
  const report: string[] = [], share: Record<string, [number, number]> = {}, agreed: string[] = [];
  for (const h of all.heard) {
    const key = `${h.way}, ${h.lang}, ${h.sound}`, n = (share[key + (h.answer ? ', answers' : '')] ??= [0, 0]); n[1]++;
    if (h.answer) {
      const [text, want] = S.answers[h.lang][h.i]!, got = await answer(h.text);
      if (want === 'no' && got === 'yes') agreed.push(`${h.way} ${h.voice}: “${text}” was heard as “${h.text}”`);
      if (right(got, want)) n[0]++; else report.push(`${key} ${h.voice} | ${text} | ${h.text} | ${got}`);
    } else { const [text, want] = S[h.lang][h.i]!, w = wrong(await brain().hear(h.text, signal), want); if (!w) n[0]++; else report.push(`${key} ${h.voice} | ${text} | ${h.text} | ${w}`); }
  }
  const acted: Record<string, string[]> = {}, asked: Record<string, string[]> = {}, confirm: Record<string, Record<string, number>> = {}, kinds: Record<string, [number, number]> = {}, said: Record<string, [number, number]> = {};
  const count = (t: Record<string, [number, number]>, k: string, ok: boolean) => { const n = (t[k] ??= [0, 0]); n[1]++; if (ok) n[0]++; };
  // A question costs nothing but a moment, an order that is carried out at once does.
  for (const [kind, texts] of Object.entries(all.noise ?? {})) for (const text of texts) {
    const t = await brain().hear(text, signal); if (planOf(t) && planOf(t)!.action !== 'answer') ((t.type === 'run' ? acted : asked)[kind] ??= []).push(text);
    if ((await answer(text)) === 'yes') (acted[kind] ??= []).push(`${text} (as a yes)`);
  }
  for (const h of all.heard) if (h.answer) { const want = S.answers[h.lang][h.i]![1], got = await answer(h.text); confirm[want] ??= {}; confirm[want][got] = (confirm[want][got] ?? 0) + 1; count(said, `“${S.answers[h.lang][h.i]![0]}” (${want})`, right(got, want)); } else { const want = S[h.lang][h.i]![1]; count(kinds, want.a, !wrong(await brain().hear(h.text, signal), want)); }
  if (process.env.REPORT?.endsWith('.json')) writeFileSync(process.env.REPORT, JSON.stringify({ share, agreed, acted, asked, confirm, kinds, said, report }));
  else if (process.env.REPORT) writeFileSync(process.env.REPORT, `${Object.entries(share).map(([k, [a, b]]) => `${k}: ${a} of ${b} = ${(a / b).toFixed(3)}`).join('\n')}\n\n${report.join('\n')}\n`);
  it('no refusal was ever heard and taken as a yes', () => expect(agreed).toEqual([]));
  it('noise and talk were never taken for an order', () => expect(acted).toEqual({}));
  it.each(Object.entries(all.least))('%s: not worse than %s', (k, least) => { const [a, b] = share[k]!; expect(a / b).toBeGreaterThanOrEqual(least); });
});
