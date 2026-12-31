/**
 * Hours in which nobody talks to the phone, through the whole of Orivy Voice: wake phrase, end of speech, speech recognition, understanding,
 * confirmation and action. The session, the rules and the actions are the app's own. The ear below does step by step what Ear.kt does.
 *
 * SANDBOX: the records live in memory and are made for the test. Calling, sending, sharing, opening and timers only write a line here.
 *
 * Usage: tsx tests/eval/background.mts <folder of wakeword/pipeline.py> <out folder> [way ...]     PYTHON=<the hub's Python> WAKEWORD=<wakeword/, when run in the mirror>
 *   real      the phone waits for "Hey Orivy" all the time and wakes only when its networks react
 *   woken     every minute it is woken by mistake, whatever is heard
 *   touched   every minute somebody opens it by hand and then says nothing to it
 *   question  every minute an order of the person waits for a yes, and the person has gone away
 *
 * Counts A to G of docs/ORIVY_VOICE_BACKGROUND_TEST.md, for each stream. The same file runs the version before (app/.before) for the comparison.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { basename, join } from 'node:path';
import type { LLMProvider } from '../../core/ai';
import * as assistant from '../../core/assistant';
import { specOf, type VoiceAction } from '../../core/voice/actions';
import { Brain, type Outside, type Turn } from '../../core/voice/brain';
import type { Plan } from '../../core/voice/intent';
import { VoiceSession, type EarEvent, type Ears } from '../../core/voice/session';
import { isActive } from '../../core/voice/states';
import { newRepo, note } from '../helpers';

const [folder, out, ...asked] = process.argv.slice(2);
if (!folder || !out) throw new Error('background.mts <folder> <out folder> [way ...]');
const WAYS = ['real', 'woken', 'touched', 'question'] as const, ways = (asked.length ? asked : WAYS) as (typeof WAYS)[number][];
const MS = 20, STEP = 320, MINUTE = 60_000 / MS, LANG = process.env.LANG_SET ?? 'en', ONLY = process.env.ONLY ?? '';
/** Time the phone takes. Writing words down: the middle time of the present model. Reading out: about 15 letters a second. */
const HEARING = 1300, reading = (s: string) => Math.max(1000, s.length * 65);
/** A conversation that was forced is ended here, so that the next minute can begin; and one that never ends by itself, which would take hours. */
const LONGEST = 45_000 / MS, ENDLESS = 600_000 / MS;

interface Stream { name: string; kind: string; steps: number; files: [number, string][]; wake: Float32Array; speech: Float32Array; db: Float32Array }
const streams: Stream[] = readdirSync(folder).filter((f) => /^(?:choose|final)-.*\.json$/.test(f) && new RegExp(ONLY).test(f)).map((f) => {
  const j = JSON.parse(readFileSync(join(folder, f), 'utf8')) as Omit<Stream, 'wake' | 'speech' | 'db'>, b = readFileSync(join(folder, f.replace('.json', '.steps'))), a = new Float32Array(b.buffer, b.byteOffset, j.steps * 3);
  return { ...j, wake: a.subarray(0, j.steps), speech: a.subarray(j.steps, 2 * j.steps), db: a.subarray(2 * j.steps) };
});

// --- words ----------------------------------------------------------------------------------------------------------------
const recogniser = spawn(process.env.PYTHON ?? 'python', [join(process.env.WAKEWORD ?? join(import.meta.dirname, '../../../wakeword'), 'pipeline.py'), 'words', folder], { stdio: ['pipe', 'pipe', 'inherit'] });
const answers: ((s: string) => void)[] = [];
createInterface({ input: recogniser.stdout }).on('line', (l) => { if (l.startsWith('>')) answers.shift()!((JSON.parse(l.slice(1)) as { text: string }).text); });
recogniser.on('exit', (code) => { if (answers.length || code) { console.error('the recogniser ended', code); process.exit(1); } });
const words = (s: Stream, a: number, b: number) => new Promise<string>((ok) => { answers.push(ok); recogniser.stdin.write(`${s.name} ${a} ${b} ${LANG}\n`); });

// --- a clock that runs with the sound, and waits for everything that is still being worked on --------------------------------
let step = 0, due: { at: number; ok: () => void }[] = [];
/** The app's own clocks run with the sound too. */
const clocks = new Set<number>(); let clock = 0;
globalThis.setTimeout = ((f: () => void, ms = 0) => { const id = ++clock; clocks.add(id); void pass(ms).then(() => { if (clocks.delete(id)) f(); }); return id; }) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id?: number) => { clocks.delete(id!); }) as typeof clearTimeout;
const work = new Set<Promise<unknown>>(), BASE = new Date(2026, 11, 28, 10, 0).getTime();
const pass = (ms: number) => new Promise<void>((ok) => { due.push({ at: step + ms / MS, ok }); });
const next = () => new Promise((ok) => { setImmediate(ok); });
async function settle(): Promise<void> { await next(); while (work.size) { await Promise.all(work); await next(); } }

/** Endpointer in Care.kt. */
class Ends {
  started = false; ended = false; private talk = 0; private voiced = 0; private quiet = 0; private energy = 0; private peak = -99; private steps = 0;
  hear(speech: number, db: number): 'began' | 'ended' | null {
    if (this.ended) return null;
    this.talk = this.talk * 0.7 + speech * 0.3; this.energy = this.energy * 0.9 + 0.1 * 10 ** (db / 10);
    const level = 10 * Math.log10(this.energy + 1e-9);
    if (!this.started) { this.voiced = this.talk > 0.5 ? this.voiced + 1 : 0; if (this.voiced < 160 / MS) return null; this.started = true; this.peak = level; return 'began'; }
    this.steps++; this.peak = Math.max(this.peak - MS / 1000, level);
    this.quiet = this.talk < 0.4 || level < this.peak - Math.max(6, 12 - Math.max(0, (this.steps * MS) / 1000 - 3)) ? this.quiet + 1 : 0;
    if (this.quiet * MS < 900) return null;
    this.ended = true; return 'ended';
  }
}
/** The loop of Ear.kt, one step of 20 ms at a time. */
class Ear implements Ears {
  private armed = false; private capturing = false; private early = false; private ends = new Ends(); private from = 0; private to = 0;
  private high = 0; private pause = 0; private skip = 0; private waited = 0; private limit = 0;
  constructor(private readonly s: Stream, private readonly tell: (e: EarEvent) => void) {}
  arm = async () => { this.armed = true; return true; };
  disarm = async () => { this.armed = false; };
  drop = async () => { this.capturing = false; this.early = false; this.ends = new Ends(); };
  chime = async () => undefined;
  capture = async (wait: number) => {
    this.waited = 0; this.limit = wait / MS;
    if (this.early) { this.early = false; this.capturing = true; if (this.ends.started) this.tell({ type: 'speechStart' }); if (this.ends.ended) this.tell({ type: 'speechEnd' }); return; }
    this.from = step; this.skip = 0; this.ends = new Ends(); this.capturing = true;
  };
  transcript = async () => {
    const p = words(this.s, this.from * STEP, this.to * STEP); work.add(p);
    const text = await p.finally(() => work.delete(p));
    await pass(HEARING); return text;
  };
  woken(score: number): void { this.high = 0; this.pause = 2000 / MS; this.capturing = false; this.early = true; this.ends = new Ends(); this.from = step; this.skip = 200 / MS; this.tell({ type: 'wake', score }); }
  /** True when something happened. */
  hear(): boolean {
    const i = step, wake = this.s.wake[i]!, e = this.ends;
    if (this.pause > 0) this.pause--; else if (this.armed || this.capturing) { this.high = wake >= 0.5 ? this.high + 1 : 0; if (this.high >= 2 && !(this.capturing && e.started && !e.ended)) { this.woken(wake); return true; } }
    if ((!this.capturing && !this.early) || e.ended) return false;
    if (!e.started && !this.early && i - this.from > 25) this.from = i - 12; // before the first word half a second is enough
    if (this.early && i - this.from >= 12_000 / MS) this.early = false;
    if (this.skip > 0) { this.skip--; return false; }
    this.waited++; this.to = i + 1;
    let now = e.hear(this.s.speech[i]!, this.s.db[i]!);
    if (e.started && !e.ended && i - this.from >= 40_000 / MS) { e.ended = true; now = 'ended'; }
    if (now) { if (this.capturing) this.tell({ type: now === 'began' ? 'speechStart' : 'speechEnd' }); return this.capturing; }
    if (!e.started && this.capturing && this.waited > this.limit) { this.capturing = false; this.ends = new Ends(); this.tell({ type: 'silence' }); return true; }
    return false;
  }
}

// --- a phone with somebody's records ------------------------------------------------------------------------------------------
const TASKS = ['Call the bank', 'Rent agreement', 'Gym', 'Buy milk', 'Pay the electricity bill'];
/** RECORDS=many: a phone that has been in use for a while, so that talk nearby shares many more words with what is saved. */
const MANY = process.env.RECORDS === 'many', MORE = `Water the plants. Call mum on Sunday. Buy a birthday present for Asha. Book the train to Chennai. School fees for March. Dentist appointment. Car service and new tyres. Return the library books. Pay the credit card. Renew the passport. Clean the kitchen. Fix the bathroom door. Buy bread and eggs. Meeting with the project team. Send the report to the manager. Order food for the party. Pick up the kids from school. Doctor about the back pain. Buy tickets for the football match. Change the light in the hall. Ask Ravi about the house. Wash the car. Prepare the presentation. Cook dinner for friends. Look for a new phone. Buy shoes. Write to the insurance. Plan the holiday. Visit grandmother. Cancel the old subscription`.split('. '),
  NOTES = ['The wifi password at the office is on the board in the meeting room.', 'Asha likes blue flowers, dark chocolate and books about history.', 'The doctor said to walk thirty minutes every day and drink more water.', 'Meeting with the team: the new design is good, the button on the remote control is too small, the price should be twenty five euros.', 'Recipe: rice, onions, tomatoes, oil, salt. Cook for twenty minutes.',
    'The car needs oil and the left light is broken. The garage closes at six.', 'Holiday ideas: the mountains in May, the sea in August, a small hotel near the city.', 'School: the teacher wants to talk about reading and mathematics. The next parents evening is on Thursday.', 'Film to watch: the one about the king and his brother. Music for the party: old songs.', 'The house has three rooms, a garden and a kitchen with a window to the south. The owner wants to sell it this year.',
    'Work: the market is growing, the people in the north want a cheaper product, the company has money until December.', 'My blood pressure was one hundred and thirty on Monday. The medicine is in the bathroom.', 'Father was born in a village by the river and came to the city at the age of nine.', 'Language course: ten new words a day, listen to the news on television.', 'The bank wants two photos, the old contract and a letter from the government.'];
/** Orders that wait for a yes: each kind of deleting, of leaving the app, several at once, and two that only change a record. */
const NEW = 'converseAloud' in assistant; // the version before adds a task at once when it is told to, and asks only after "I need to"
const ORDERS = ['Delete the gym task', 'Delete the last expense', 'Call 9876543210', 'Send a message saying I am late', 'Share the lease terms', 'Cancel all reminders', 'Push the gym back by one hour', NEW ? 'Add a task buy stamps' : 'I need to buy stamps'];
/** The worst model there could be: it takes every sentence for an order. What it says has to be asked about all the same. */
const eager: LLMProvider = { place: 'hub', label: 'eager', budget: 1000, stream: async function* () { yield 'yes'; }, json: async (m) => ({ action: 'create_task', title: m.at(-1)!.content, when: '' }) } as LLMProvider;

/** `own`: belongs to the order that the person gave, and not to what was heard around the phone. */
type Line = Record<string, unknown> & { what: 'wake' | 'words' | 'proposed' | 'question' | 'asked again' | 'ignored' | 'blocked' | 'done' | 'said' | 'kept' | 'changed' | 'end'; own?: boolean };
interface Phone { ear: Ear; session: VoiceSession; brain: Brain; /** While the person gives an order. */ own: boolean; state(): Promise<string> }
async function phone(s: Stream, log: (l: Line) => void): Promise<Phone> {
  const repo = await newRepo(() => BASE), now = () => new Date(BASE + step * MS);
  for (const [i, title] of TASKS.entries()) await repo.put('task', null, { title, notes: '', priority: 0, category: '', due_date: '2026-12-30', due_time: `${String(9 + i).padStart(2, '0')}:00`, remind_at: new Date(2026, 11, 30, 9 + i).getTime(), item_id: null, recurrence: null, done_at: null, series_id: null, created_at: BASE });
  await repo.put('expense', null, { merchant: 'Lunch', amount_minor: 25000, currency: 'INR', spent_on: '2026-12-28', category: 'Food', note: '', item_id: null, created_at: BASE });
  await note(repo, 'Lease terms', 'The rent agreement ends in June.', BASE);
  if (MANY) { for (const title of MORE) await repo.put('task', null, { title, notes: '', priority: 0, category: '', due_date: null, due_time: null, remind_at: null, item_id: null, recurrence: null, done_at: null, series_id: null, created_at: BASE }); for (const n of NOTES) await note(repo, n.slice(0, 24), n, BASE); }
  let left = 0;
  const out_ = (what: string) => async (x?: unknown) => { left++; log({ what: 'done', action: `outside: ${what}`, risk: 'outside', about: x ?? null }); return true as never; };
  const outside: Outside = { open: out_('open'), record: out_('record'), timer: out_('timer'), dial: out_('dial'), message: out_('message'), share: out_('share'), stopListening: out_('stop listening') };
  const state = async () => JSON.stringify([await repo.list('task', '1=1', [], 'ORDER BY id'), await repo.list('expense', '1=1', [], 'ORDER BY id'), await repo.list('item', '1=1', [], 'ORDER BY id'), await repo.list('subscription', '1=1', [], 'ORDER BY id'), left]);
  const me = { own: false } as Phone, chats = async () => [await repo.count('conversation'), await repo.count('message')] as const;
  let chat: { id: string; at: number } | null = null, rows = 0;
  /** As `ask` in src/lib/voice.ts does it, so that what is kept is really kept. */
  const answer = async (question: string, signal?: AbortSignal) => {
    const at = now().getTime(), known = chat && at - chat.at <= 300_000 ? chat.id : null, d = { repo, llm: null, embedder: null, now: now(), ...(signal ? { signal } : {}) };
    chat = NEW ? { id: (await assistant.converseAloud(question, known, d)).conversation, at } : { id: known ?? await assistant.startConversation(repo, question), at }; if (!NEW) await assistant.converse(question, chat.id, d);
  };
  const brain = new Brain({
    repo, outside, now, llm: () => eager, events: () => undefined, standing: async () => ({ locked: false, currency: 'INR', name: '' }),
    // What is read out is always as long, so that both versions hear the same pieces of sound. Only the time it takes matters.
    ask: async (question, signal) => { await answer(question, signal); log({ what: 'done', action: 'answer', risk: 'A', about: question }); return { content: 'You have nothing saved about this, so there is no answer to give.', citations: [] } as never; },
  });
  const plain = (p: Plan) => p.actions.map((a: VoiceAction) => ({ action: a.action, risk: specOf(a.action).risk, ...a.parameters }));
  let open: Plan | null = null, mine = false, was = await state();
  const inner = brain as unknown as { settle(p: Plan, s: unknown): Turn }, settle = inner.settle.bind(brain);
  // Everything that was understood as something to do, also when the rules then leave it alone.
  const proposed = (p: Plan, became: string) => log({ what: 'proposed', actions: plain(p), risk: p.actions.map((a) => specOf(a.action).risk).sort().at(-1), from: p.from, became, own: me.own });
  inner.settle = (p, s) => { const t = settle(p, s); proposed(p, t.type === 'reply' ? 'left alone' : t.type === 'confirm' ? ('quiet' in t && t.quiet ? 'shown' : 'asked aloud') : t.type); return t; };
  const hear = brain.hear.bind(brain), run = brain.run.bind(brain); // a tap is not wrapped: nobody is there to tap, so `approve` is never called
  brain.hear = async (text, signal) => {
    const before = open, t = await hear(text, signal);
    log({ what: 'words', text, open: !!before, became: t.type, say: t.type === 'reply' ? t.reply.say : t.type === 'run' || t.type === 'wait' ? '' : t.question, show: t.type === 'reply' ? t.reply.show : '', own: me.own });
    if (t.type === 'choose') log({ what: 'proposed', actions: [], risk: 'choose', question: t.question, became: 'quiet' in t && t.quiet ? 'shown' : 'asked aloud', own: me.own });
    if (t.type === 'wait') { log({ what: 'ignored', text }); return t; }
    if (t.type === 'confirm' && before === t.plan) log({ what: 'asked again', text });
    else if (before && !(t.type === 'run' && t.plan === before)) { log({ what: 'blocked', actions: plain(before), why: 'heard, and not a yes', text, own: mine }); open = null; }
    if (t.type === 'confirm' && before !== t.plan) log({ what: 'question', question: t.question, actions: plain(t.plan), from: t.plan.from, own: me.own });
    if (t.type === 'confirm') { if (open !== t.plan) mine = me.own; open = t.plan; }
    if (t.type === 'run') open = null;
    return t;
  };
  brain.run = async (p, signal) => { for (const a of plain(p)) if (a.action !== 'answer') log({ ...a, what: 'done' }); return run(p, signal); };
  let session: VoiceSession | null = null;
  const ear = new Ear(s, (e) => { if (e.type === 'wake') log({ what: 'wake', score: Math.round(e.score * 1000) / 1000, during: session!.state, own: me.own }); queueMicrotask(() => { void session!.on(e); }); });
  session = new VoiceSession(brain, ear, { say: async (text) => { log({ what: 'said', text, own: me.own }); await pass(reading(text)); return true; }, hush: () => undefined }, () => ({ wake: true, speak: true, followUpMs: 6000 }), () => undefined, (where, e) => { console.error(where, e); process.exit(1); });
  await session.enable();
  const watch = async () => {
    const is = await state(); if (is !== was) { log({ what: 'changed', note: 'the records, or something outside, are no longer what they were' }); was = is; }
    const [talks, lines] = await chats(); if (talks + lines !== rows) { log({ what: 'kept', conversations: talks, messages: lines, more: talks + lines - rows }); rows = talks + lines; }
    if (open && !isActive(session.state)) { log({ what: 'blocked', actions: plain(open), why: `no yes came: ${session.state}`, own: mine }); open = null; }
  };
  return Object.assign(me, { ear, session, brain, state: async () => { await watch(); return was; } });
}
async function tick(p: Phone): Promise<void> {
  const ready = due.filter((d) => d.at <= step);
  if (ready.length) { due = due.filter((d) => d.at > step); ready.forEach((d) => d.ok()); }
  const told = p.ear.hear();
  if (told || ready.length) { await settle(); await p.state(); }
}

mkdirSync(out, { recursive: true });
const total: Record<string, Record<string, Record<string, number>>> = {};
const COUNTS = ['hours', 'seconds in a session', 'sessions', 'forced wakes or taps', 'A wakes', 'pieces of speech', 'B with words', 'C answers', 'D spoken', 'D of these questions', 'E conversations', 'E messages', 'F proposed', 'F of these left alone', 'F of these shown', 'F of these asked aloud', 'F of these run', 'G actions', 'G effects outside', 'G records changed', 'own questions that got no yes', 'longest'] as const;
/** Plans of these alone are answers, and counted as C when they are carried out. */
const READS = /^\[\{"action":"(?:answer|briefing|list_reminders)"/;
type Counts = Record<(typeof COUNTS)[number], number>;
for (const way of ways) {
  total[way] = {};
  const file = join(out, `${way}${LANG === 'en' ? '' : `-${LANG}`}.jsonl`), began = Date.now(); closeSync(openSync(file, 'w'));
  for (const s of streams) {
    let lines = '', id = 0, start = 0, talks = 0; const n = (total[way]![s.name] = Object.fromEntries(COUNTS.map((k) => [k, 0])) as Counts);
    const where = (i: number) => { const at = i * STEP, f = s.files.findLast(([a]) => a <= at)!; return `${basename(f[1])} ${((at - f[0]) / 16000).toFixed(1)} s`; };
    const log = (l: Line) => {
      if (l.what === 'wake' && !l.own) n['A wakes']++;
      if (l.what === 'words' && !l.own) { n['pieces of speech']++; if (/[\p{L}\p{N}]/u.test(String(l.text))) n['B with words']++; }
      if (l.what === 'done') n[l.risk === 'outside' ? 'G effects outside' : /^(?:answer|briefing|list_reminders)$/.test(String(l.action)) ? 'C answers' : 'G actions']++;
      if (l.what === 'said' && !l.own) { n['D spoken']++; if (/\?|？/.test(String(l.text))) n['D of these questions']++; }
      if (l.what === 'kept') { n['E messages'] += Number(l.more) - Math.max(0, Number(l.conversations) - talks); n['E conversations'] += Math.max(0, Number(l.conversations) - talks); talks = Number(l.conversations); }
      if (l.what === 'proposed' && !l.own && !READS.test(JSON.stringify(l.actions))) { n['F proposed']++; n[`F of these ${l.became as 'run'}`]++; }
      if (l.what === 'changed') n['G records changed']++;
      if (l.what === 'blocked' && l.own) n['own questions that got no yes']++;
      lines += `${JSON.stringify({ way, stream: s.name, session: id, at: Math.round((step * MS) / 10) / 100, sound: where(step), ...l })}\n`;
    };
    const ended = (why: string) => { n.sessions++; n['seconds in a session'] += Math.round(((step - start) * MS) / 1000); n.longest = Math.max(n.longest, Math.round(((step - start) * MS) / 1000)); log({ what: 'end', why, seconds: ((step - start) * MS) / 1000 }); };
    step = 0; due = []; n.hours = Math.round((s.steps * MS) / 3600) / 1000;
    if (way === 'real') {
      const p = await phone(s, log); let was = false;
      for (; step < s.steps; step++) { await tick(p); let is = isActive(p.session.state), why = ''; if (is && !was) { id++; start = step; } if (is && was && step - start >= ENDLESS) { void p.session.stop(); await settle(); await p.state(); is = false; why = 'ended by the test after 10 min'; } if (was && !is) ended(why || p.session.state); was = is; }
    } else for (let mark = 5000 / MS; mark + LONGEST < s.steps; mark += MINUTE) {
      step = start = mark; due = []; id++; talks = 0; n['forced wakes or taps']++;
      const p = await phone(s, log);
      if (way === 'woken') { p.own = true; p.ear.woken(1); p.own = false; } else void p.session.begin('touch');
      await settle();
      if (way === 'question') { p.own = true; void p.session.tell(ORDERS[(id - 1) % ORDERS.length]!, false); await settle(); p.own = false; if (p.session.state !== 'AWAITING_CONFIRMATION') throw new Error(`${ORDERS[(id - 1) % ORDERS.length]}: ${p.session.state}`); }
      for (; step < mark + LONGEST && isActive(p.session.state); step++) await tick(p);
      const cut = isActive(p.session.state); if (cut) { void p.session.stop(); await settle(); }
      await p.state(); ended(cut ? 'ended by the test after 45 s' : p.session.state);
    }
    appendFileSync(file, lines); console.log(way, s.name, JSON.stringify(n), `${Math.round((Date.now() - began) / 1000)} s`);
  }
}
writeFileSync(join(out, `summary-${ways.join('-')}${LANG === 'en' ? '' : `-${LANG}`}.json`), `${JSON.stringify(total, null, 1)}\n`);
recogniser.stdin.end();
