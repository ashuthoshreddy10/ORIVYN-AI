/**
 * From words to a finished action: read, judge, ask if needed, carry out, answer. Knows nothing about microphones or screens.
 * An action counts as done only after the database or the phone has said so; what is said aloud is made from that result.
 */
import type { EmbeddingProvider, LLMProvider } from '../ai';
import type { Answer } from '../assistant';
import { briefing } from '../briefing';
import { compareItems } from '../compare';
import { addDays, fromIso, isoDate, sayDate } from '../dates';
import type { ReadEvents } from '../events';
import { forSpeech, isIndic, languageOf, type Language } from '../language';
import { expenseTopic, formatMoney } from '../money';
import { indexText } from '../pipeline';
import type { Repo } from '../repo';
import { quotedItems, type Task } from '../schema';
import { completeTask, defaultReminder, planReminders, reopenTask } from '../tasks';
import { checkAction, SCREENS, type VoiceAction } from './actions';
import { answerTo, confirms, refuses, startsWithNo } from './answers';
import { choose, cleanHeard, noContext, read, smallTalk, stopsListening, type Choice, type Context, type Plan, type Reading } from './intent';
import { forbids } from './orders';
import { about, forEar, howToAgree, phrase, sayMinutes, sayWhen } from './phrases';
import { judge, needsTap } from './policy';

/** What the phone does for an action. Each resolves only when the phone has taken it on, and throws when it has not. False: it waits in a notification, because Android lets no app open a screen by itself from the background. */
export interface Outside {
  open(route: string): Promise<boolean>;
  record(): Promise<boolean>;
  timer(minutes: number): Promise<void>;
  dial(phone: string): Promise<boolean>;
  message(body: string): Promise<boolean>;
  share(itemId: string): Promise<boolean>;
  stopListening(): Promise<void>;
}
export interface BrainDeps {
  repo: Repo; outside: Outside; now?: () => Date;
  ask(question: string, signal: AbortSignal): Promise<Answer>;
  llm(): LLMProvider | null;
  embedder?(): EmbeddingProvider | null;
  events(): ReadEvents | undefined;
  /** The lock at this moment, and what the person has chosen. */
  /** Keeps a note of a fault, for the list of problems. Never of what was said. */ trouble?(where: string, e: unknown): void;
  standing(): Promise<{ locked: boolean; currency: string; name: string }>;
}
export interface Reply { /** Only a valid request gets a spoken answer. For everything else this is empty, and `show` says what was missing. */ say: string; show: string; lang: Language; /** Whether a follow-up makes sense. */ more: boolean; citations?: Answer['citations']; /** Can be taken back with "undo". */ undo?: boolean; failed?: boolean; done?: VoiceAction['action'][] }
/** One question about one plan. */
interface Asked { question: string; /** What to say or do to agree. */ how: string; /** Only a finger agrees to it. */ tap: boolean; /** Shown and not spoken. */ quiet: boolean; lang: Language; plan: Plan }
export type Turn = { type: 'reply'; reply: Reply } | ({ type: 'confirm'; /** Is on the button of this question, and no other question ever has it. */ id: number } & Asked) | { type: 'run'; plan: Plan } | { type: 'choose'; id: number; question: string; options: string[]; quiet: boolean; lang: Language }
  | { /** Not an answer to what was asked. The question stays, and nothing is said. */ type: 'wait'; id: number };
/** Counts on from the clock, so that a button left over from before the app was started again fits nothing. */
let serial = Date.now();
/** How long a question can be agreed to. Hearing something else does not make it longer. */
export const ANSWER_MS = 30_000;

/** A task that moves takes its reminder along: one for the very moment stays at the moment, one an hour before stays an hour before. */
export function movedReminder(t: Task, due: string, time: string | null, now: Date): number | null {
  const usual = defaultReminder(due, time, now);
  if (!t.due_date || !!t.due_time !== !!time) return usual;
  const old = fromIso(t.due_date, t.due_time ?? '09:00').getTime();
  // Without a reminder although there was still time for one: it was taken off, and moving the task does not bring it back.
  if (t.remind_at === null) return old > now.getTime() ? null : usual;
  const at = fromIso(due, time ?? '09:00').getTime() - (old - t.remind_at);
  return at > now.getTime() ? at : usual;
}

const names = (c: Choice): string => `${c.options.map((o, i) => `${i + 1}. ${o.label}`).join('. ')}.`;
const nameOf = (a: VoiceAction): string => { const p = a.parameters; return 'title' in p ? p.title : 'merchant' in p ? p.merchant : ''; };

export class Brain {
  private ctx: Context = noContext();
  private waiting: Asked | null = null;
  private choice: Choice | null = null;
  /** Of the one or the other that is open. */ private id = 0;
  private until = 0;
  /** A finger opened the microphone, or tapped the words. It counts for the next words only. */ touched = false;
  private back: (() => Promise<void>)[] = [];
  private last: Reply | null = null;
  private busy = false;
  constructor(private readonly d: BrainDeps) {}
  private get now(): Date { return this.d.now?.() ?? new Date(); }

  /** A new conversation. What can be undone is kept: "undo" makes sense a minute later too. */
  fresh(): void { this.ctx = { ...noContext(this.ctx.currency), task: this.ctx.task }; this.waiting = null; this.choice = null; this.last = null; this.touched = false; }
  get asking(): boolean { return !!this.waiting || !!this.choice; }
  private get late(): boolean { return this.now.getTime() > this.until; }
  private opened(): void { this.id = ++serial; this.until = this.now.getTime() + ANSWER_MS; }
  private drop(): void { this.waiting = null; this.choice = null; }

  /** Part of the answer to a valid request. */
  private reply(say: string, lang: Language, x: Partial<Reply> = {}): { type: 'reply'; reply: Reply } { return { type: 'reply', reply: (this.last = { say, show: say, lang, more: true, ...x }) }; }
  /** No valid request, or none any more. It is shown to whoever is there and never spoken, and the conversation is over: a television or people nearby cannot keep it going. */
  private over(show: string, lang: Language, x: Partial<Reply> = {}): { type: 'reply'; reply: Reply } { return { type: 'reply', reply: { say: '', show, lang, more: false, ...x } }; }

  /** Reads one utterance. Changes nothing yet. */
  async hear(text: string, signal: AbortSignal): Promise<Turn> {
    const { locked, currency } = await this.d.standing(), touched = this.touched, s = { locked, touched };
    this.ctx.currency = currency; this.touched = false;
    const waiting = this.waiting, choice = this.choice, lang = waiting?.lang ?? choice?.lang ?? languageOf(text);
    // Turning the microphone off goes before everything else, also before an answer.
    if ((waiting || choice) && !stopsListening(text, this.now)) {
      const heard = cleanHeard(text), small = smallTalk(text), no = startsWithNo(heard) || answerTo(heard) === 'no' || (refuses(text) && answerTo(heard) !== 'unclear') || (isIndic(heard) && forbids(heard));
      // Whatever follows a no in the same breath goes with it.
      if (this.late || small === 'no' || small === 'end' || small === 'undo' || no) { this.drop(); return this.over(phrase('cancelled', lang), lang); }
      if (waiting && !waiting.tap && confirms(heard, waiting.plan.actions[0]!.action, nameOf(waiting.plan.actions[0]!))) { this.drop(); return this.agreed(waiting.plan, locked); }
      const picked = choice && choose(text, choice);
      if (picked) { this.drop(); return this.settle(picked, s); }
      // Whatever else is said, by whomever, answers nothing: a bare yes, talk, a television.
      return { type: 'wait', id: this.id };
    }
    this.drop();

    let r: Reading;
    try { r = await read(text, { repo: this.d.repo, now: this.now, ctx: this.ctx, llm: this.d.llm(), embedder: this.d.embedder?.() ?? null }); } catch (e) { this.d.trouble?.('voice, understanding', e); return this.over(phrase('failed', lang), lang, { failed: true }); }
    if (signal.aborted) return this.over('', lang);
    this.ctx.pending = null;
    if (r.type === 'plan') return this.settle(r.plan, s);
    if (r.type === 'choose') {
      if (locked) return this.reply(phrase('unlock', r.choice.lang), r.choice.lang, { more: false });
      this.choice = r.choice; this.opened();
      return { type: 'choose', id: this.id, question: phrase('which', r.choice.lang, { t: names(r.choice) }), options: r.choice.options.map((o) => o.label), quiet: touched, lang: r.choice.lang };
    }
    if (r.type === 'say') { if (!r.need) return this.over(phrase(r.key, r.lang), r.lang); this.ctx.pending = r.need; return this.reply(touched ? '' : phrase(r.key, r.lang), r.lang, { show: phrase(r.key, r.lang) }); }
    if (r.type === 'thanks') return this.over(phrase('welcome', r.lang), r.lang);
    if (r.type === 'repeat') for (const id of quotedItems(this.last?.citations)) if ((await this.d.repo.db.all('SELECT 1 FROM item WHERE id = ? AND deleted = 1', [id])).length) this.last = null; // its note was deleted since
    if (r.type === 'repeat') return this.last && !locked ? { type: 'reply', reply: this.last } : this.over(phrase(locked ? 'unlock' : 'nothingToRepeat', r.lang), r.lang);
    if (r.type === 'help') return this.over(phrase('help', r.lang), r.lang);
    if (r.type === 'end') return this.over('', r.lang);
    if (r.type === 'undo') return locked ? this.over(phrase('unlock', r.lang), r.lang) : this.undo(r.lang, touched);
    // "Cancel that" right after something was done takes it back. Otherwise there is nothing to cancel, and the conversation ends.
    if (r.type === 'no') return /\b(?:that|it|this)\b/i.test(text) && this.last?.undo && !locked ? this.undo(r.lang, touched) : this.over(phrase('cancelled', r.lang), r.lang);
    return this.over(phrase('unheard', r.lang), r.lang);
  }

  /** The last check before anything happens: the action must be on the list, complete and still possible. */
  private vet(p: Plan): Exclude<Turn, { type: 'wait' }> | null {
    for (const a of p.actions) { const c = checkAction(a, this.now.getTime()); if (!c.ok && !/has passed/.test(c.why)) this.d.trouble?.('voice, check', new Error(`${a.action}: ${c.why}`)); if (!c.ok) return this.over(phrase(/has passed/.test(c.why) ? 'past' : 'failed', p.lang), p.lang, { failed: true }); }
    return null;
  }
  /** Agreed to, by its name or by its button. The phone may have been locked since it was asked. */
  private agreed(p: Plan, locked: boolean): Exclude<Turn, { type: 'wait' }> {
    if (p.actions.some((a) => judge(a, { ...p, mention: false, locked, touched: true }).go === 'unlock')) return this.reply(phrase('unlock', p.lang), p.lang, { more: false });
    return this.vet(p) ?? { type: 'run', plan: p };
  }
  /** The button of question `id`, or the name of that number under "Which one?". Null when it is no longer open. It is taken away before anything else, so a second tap finds nothing. */
  async approve(id: number, option = 0): Promise<Exclude<Turn, { type: 'wait' }> | null> {
    const w = this.waiting, c = this.choice, open = w ?? c;
    if (!open || this.id !== id) return null;
    this.drop();
    if (this.late) return this.over(phrase('cancelled', open.lang), open.lang);
    const { locked } = await this.d.standing(), p = w?.plan ?? c?.options[option]?.plan;
    // A finger on a name says which one. What deletes or leaves the app is still asked about by itself.
    return !p ? null : c && needsTap(p.actions) ? this.settle(p, { locked, touched: true }) : this.agreed(p, locked);
  }
  private settle(p: Plan, s: { locked: boolean; touched: boolean }): Exclude<Turn, { type: 'wait' }> {
    const bad = this.vet(p);
    if (bad) return bad;
    const verdicts = p.actions.map((a) => judge(a, { ...p, ...s }).go);
    if (verdicts.includes('never')) return this.over(phrase('never', p.lang), p.lang);
    // Nothing is looked up, read out or kept for what nobody asked, or for a question that nothing saved can answer.
    if (verdicts.includes('leave')) return this.over(phrase(p.mention ? 'unheard' : 'noItem', p.lang), p.lang);
    if (verdicts.includes('unlock')) return this.reply(phrase('unlock', p.lang), p.lang, { more: false });
    if (!verdicts.includes('ask')) return { type: 'run', plan: p };
    const question = p.actions.length > 3 ? phrase('askMany', p.lang, { t: String(p.actions.length) }) : p.actions.map((a) => this.question(a, p.lang)).join(' ');
    const guess = !!p.mention || p.known === 'maybe', tap = guess || needsTap(p.actions);
    // Whoever opened the microphone by hand reads it. Aloud, it could be the answer to a television.
    this.waiting = { question, how: howToAgree(p.actions[0]!.action, tap, p.lang), tap, quiet: guess || s.touched, lang: p.lang, plan: p }; this.opened();
    return { type: 'confirm', id: this.id, ...this.waiting };
  }
  private question(a: VoiceAction, lang: Language): string {
    const today = isoDate(this.now), when = (d: string | null, t: string | null) => sayWhen(d, t, today, lang);
    switch (a.action) {
      case 'create_task': return phrase('askTask', lang, { t: a.parameters.title, w: when(a.parameters.due_date, a.parameters.due_time) });
      case 'create_reminder': return phrase('askReminder', lang, { t: a.parameters.title, w: when(a.parameters.due_date, a.parameters.due_time) });
      case 'reschedule_task': return phrase('askMove', lang, { t: a.parameters.title, w: this.to(a.parameters.due_date, a.parameters.due_time, today, lang) });
      case 'delete_task': case 'delete_expense': return phrase('askDelete', lang, { t: a.parameters.title });
      case 'record_expense': return phrase('askExpense', lang, { t: `${formatMoney(a.parameters.amount_minor, a.parameters.currency)}, ${a.parameters.merchant}` });
      case 'set_reminder': { const at = new Date(a.parameters.at); return phrase('askReminder', lang, { t: a.parameters.title, w: when(isoDate(at), `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`) }); }
      case 'answer': return phrase('askAnswer', lang, { t: a.parameters.question });
      case 'set_timer': return phrase('askOther', lang, { t: `${about(a.action, lang)}: ${sayMinutes(a.parameters.minutes, lang)}.` });
      default: return phrase('askOther', lang, { t: `${about(a.action, lang)}${'to' in a.parameters ? `: ${a.parameters.title} → ${a.parameters.to}` : 'title' in a.parameters ? `: ${a.parameters.title}` : 'body' in a.parameters ? `: “${a.parameters.body.slice(0, 120)}”` : 'phone' in a.parameters ? `: ${a.parameters.phone}` : ''}.` });
    }
  }
  private to(d: string | null, t: string | null, today: string, lang: Language): string { const w = sayWhen(d, t, today, lang); return lang === 'en' ? `to ${w.replace(/^on /, '')}` : w; }

  /** Carries out a plan that was judged. Runs one at a time, so that a double "yes" cannot do it twice. */
  async run(p: Plan, signal: AbortSignal): Promise<Reply> {
    if (this.busy) return { say: '', show: '', lang: p.lang, more: false };
    this.busy = true;
    const said: Reply[] = [], undo: (() => Promise<void>)[] = [];
    try {
      for (const a of p.actions) { if (signal.aborted && !undo.length) break; const r = await this.act(a, p.lang, signal, undo); said.push(r); }
      if (p.untimed && said[0]) { const q = ` ${phrase('when', p.lang)}`; said[0] = { ...said[0], say: said[0].say + q, show: said[0].show + q }; }
      if (undo.length) this.back = undo;
      const r: Reply = { say: said.map((x) => x.say).join(' '), show: said.map((x) => x.show).join('\n\n'), lang: said[0]?.lang ?? p.lang, more: said.every((x) => x.more), undo: undo.length > 0, done: p.actions.map((a) => a.action), ...(said[0]?.citations ? { citations: said[0].citations } : {}) };
      this.last = r;
      return r;
    } catch (e) {
      // Several changes belong together: when one fails, those before it are taken back, and the person hears that nothing was done.
      for (const u of undo.reverse()) await u().catch(() => undefined);
      if (signal.aborted) return { say: '', show: '', lang: p.lang, more: false };
      this.d.trouble?.(`voice, ${p.actions.map((a) => a.action).join(' and ')}`, e);
      const say = phrase('failed', p.lang), why = e instanceof Error && e.message.length < 160 ? e.message : '';
      return (this.last = { say, show: why ? `${say} ${why}` : say, lang: p.lang, more: false, failed: true });
    } finally { this.busy = false; }
  }

  private async undo(lang: Language, touched: boolean): Promise<Turn> {
    const steps = this.back;
    if (!steps.length) return this.over(phrase('nothingToUndo', lang), lang);
    if (!touched) return this.over(phrase('tapUndo', lang), lang, { undo: true });
    this.back = [];
    try { for (const u of [...steps].reverse()) await u(); } catch { return this.reply(phrase('failed', lang), lang, { failed: true }); }
    return this.reply(phrase('undone', lang), lang);
  }

  private async act(a: VoiceAction, lang: Language, signal: AbortSignal, undo: (() => Promise<void>)[]): Promise<Reply> {
    const { repo, outside } = this.d, now = this.now, today = isoDate(now), when = (d: string | null, t: string | null) => sayWhen(d, t, today, lang);
    const ok = (say: string, x: Partial<Reply> = {}): Reply => ({ say, show: say, lang, more: true, ...x });
    const taskOf = async (id: string) => { const t = await repo.get('task', id); if (!t) throw new Error('This task no longer exists.'); return t; };
    switch (a.action) {
      case 'create_task': case 'create_reminder': {
        const { title, due_date, due_time } = a.parameters, at = a.action === 'create_reminder' ? a.parameters.at : defaultReminder(due_date, due_time, now);
        const id = await repo.put('task', null, { title, notes: '', priority: 0, category: '', due_date, due_time, remind_at: at, item_id: null, recurrence: null, done_at: null, series_id: null, created_at: now.getTime() });
        await taskOf(id);
        undo.push(() => repo.remove('task', id)); this.ctx.task = id;
        return ok(a.action === 'create_reminder' ? phrase('reminder', lang, { t: title, w: when(due_date, due_time) }) : phrase('task', lang, { t: title, w: when(due_date, due_time) }));
      }
      case 'set_reminder': {
        const t = await taskOf(a.parameters.id), at = new Date(a.parameters.at), clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
        await repo.put('task', t.id, { remind_at: a.parameters.at, ...(a.parameters.due_date ? { due_date: a.parameters.due_date, due_time: a.parameters.due_time } : {}) });
        undo.push(async () => { await repo.put('task', t.id, { remind_at: t.remind_at, due_date: t.due_date, due_time: t.due_time }); }); this.ctx.task = t.id;
        return ok(phrase('reminder', lang, { t: t.title, w: when(isoDate(at), clock) }));
      }
      case 'cancel_reminder': {
        const t = await taskOf(a.parameters.id);
        await repo.put('task', t.id, { remind_at: null });
        undo.push(async () => { await repo.put('task', t.id, { remind_at: t.remind_at }); }); this.ctx.task = t.id;
        return ok(phrase('unreminded', lang, { t: t.title }));
      }
      case 'renewal_reminder': {
        const { id, days } = a.parameters, sub = await repo.get('subscription', id);
        if (!sub) throw new Error('This subscription no longer exists.');
        const next = days === null ? null : planReminders([], [{ ...sub, remind_days: days }], now)[0];
        if (days !== null && !next) throw new Error('No date is known for the renewal.');
        await repo.put('subscription', id, { remind_days: days });
        undo.push(async () => { await repo.put('subscription', id, { remind_days: sub.remind_days }); });
        if (days === null) return ok(phrase('unreminded', lang, { t: sub.name }));
        // The day is said, because the reminder for this renewal may be too late already, and then it is the one for the next.
        const day = isoDate(new Date(next!.at));
        return ok(phrase('reminder', lang, { w: when(day, '09:00'), t: phrase('renews', lang, { t: sub.name, w: when(addDays(day, days), null) }) }));
      }
      case 'reschedule_task': {
        const t = await taskOf(a.parameters.id), { due_date } = a.parameters, due_time = a.parameters.due_time ?? t.due_time;
        await repo.put('task', t.id, { due_date, due_time, remind_at: movedReminder(t, due_date, due_time, now) });
        undo.push(async () => { await repo.put('task', t.id, { due_date: t.due_date, due_time: t.due_time, remind_at: t.remind_at }); }); this.ctx.task = t.id;
        return ok(phrase('moved', lang, { t: t.title, w: this.to(due_date, due_time, today, lang) }));
      }
      case 'rename_task': {
        const t = await taskOf(a.parameters.id);
        await repo.put('task', t.id, { title: a.parameters.to });
        undo.push(async () => { await repo.put('task', t.id, { title: t.title }); }); this.ctx.task = t.id;
        return ok(phrase('renamed', lang, { t: a.parameters.to }));
      }
      case 'complete_task': {
        const t = await taskOf(a.parameters.id);
        await completeTask(repo, t.id, now);
        undo.push(() => reopenTask(repo, t.id)); this.ctx.task = t.id;
        return ok(phrase('completed', lang, { t: t.title }));
      }
      case 'delete_task': case 'delete_expense': {
        const kind = a.action === 'delete_task' ? 'task' : 'expense', old = await repo.get(kind, a.parameters.id);
        if (!old) throw new Error('It no longer exists.');
        await repo.remove(kind, old.id);
        // A deletion reaches the hub as final, so taking it back makes a new copy.
        const { id: _, ...fields } = old as unknown as { id: string } & Record<string, unknown>;
        undo.push(async () => { await repo.put(kind, null, fields as never); });
        this.ctx.task = null; this.ctx.expense = null;
        return ok(phrase('deleted', lang, { t: a.parameters.title }));
      }
      case 'save_note': {
        const { body } = a.parameters, id = await repo.put('item', null, { kind: 'note', title: body.length > 60 ? `${body.slice(0, 60).replace(/\s+\S*$/, '')}…` : body, body, status: 'ready', created_at: now.getTime() });
        await indexText(repo, id);
        undo.push(() => repo.remove('item', id)); this.ctx.item = { id, title: body.slice(0, 60) };
        return ok(phrase('noted', lang), { show: `${phrase('noted', lang)}\n“${body}”` });
      }
      case 'record_expense': {
        const { merchant, amount_minor, currency, spent_on } = a.parameters, category = expenseTopic(merchant, '', await repo.list('expense', "category <> ''", [], 'ORDER BY created_at DESC LIMIT 500'));
        const id = await repo.put('expense', null, { merchant, amount_minor, currency, spent_on, category, note: '', item_id: null, created_at: now.getTime() });
        undo.push(() => repo.remove('expense', id)); this.ctx.expense = id;
        return ok(phrase('spent', lang, { t: `${formatMoney(amount_minor, currency)}, ${merchant}` }));
      }
      case 'answer': {
        const r = await this.d.ask(a.parameters.question, signal);
        if (signal.aborted) throw new Error('stopped');
        this.ctx.question = a.parameters.question;
        const task = r.citations.filter((c) => c.kind === 'task'), item = r.citations.find((c) => c.n && c.item_id);
        if (task.length === 1) this.ctx.task = task[0]!.id;
        if (item?.item_id) this.ctx.item = { id: item.item_id, title: item.label };
        return ok(forEar(forSpeech(r.content), languageOf(r.content)), { show: r.content, citations: r.citations, lang: languageOf(r.content) });
      }
      case 'briefing': {
        const { name } = await this.d.standing(), b = await briefing(repo, now, name, (await this.d.events()?.(today, today)) ?? []);
        if (lang !== 'en') {
          const list = (x: string[]) => x.slice(0, 3).join(', '), parts = [b.events.length ? phrase('dayEvents', lang, { t: list(b.events.map((e) => e.title)) }) : '', b.today.length ? phrase('dayDue', lang, { t: list(b.today.map((t) => `${t.title}${t.due_time ? ` ${sayWhen(null, t.due_time, today, lang)}` : ''}`)) }) : phrase('dayFree', lang), b.overdue.length ? phrase('dayLate', lang, { t: list(b.overdue.map((t) => t.title)) }) : ''].filter(Boolean);
          return ok(parts.join(' '), { show: parts.join('\n') });
        }
        const first = [...b.overdue.slice(0, 2).map((t) => `Overdue: ${t.title}.`), ...b.today.slice(0, 3).map((t) => `Today: ${t.title}${t.due_time ? ` at ${sayWhen(null, t.due_time, today, 'en').replace('at ', '')}` : ''}.`), ...b.events.slice(0, 2).map((e) => `Calendar: ${e.title}.`)];
        return ok([`${b.greeting}.`, b.line, ...first].join(' '), { lang: 'en', show: [`${b.greeting}.`, b.line, ...first.map((x) => `- ${x}`)].join('\n') });
      }
      case 'list_reminders': {
        const list = planReminders(await repo.list('task', 'remind_at > ? AND done_at IS NULL', [now.getTime()]), await repo.list('subscription', 'active = 1'), now, 5);
        if (!list.length) return ok(phrase('noReminders', lang));
        const lines = list.map((r) => {
          const d = new Date(r.at), day = isoDate(d), time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          return lang === 'en' ? `- ${r.ahead.title}, ${sayDate(day, today)} at ${sayWhen(null, time, today, 'en').replace('at ', '')}` : `- ${sayWhen(day, time, today, lang)}: ${r.ahead.title}`;
        });
        return ok(forEar(lines.join('\n'), lang), { lang, show: lines.join('\n') });
      }
      case 'compare': {
        const c = await compareItems(repo, a.parameters.a, a.parameters.b), differ = c.facts.filter((f) => f.a && f.b && !f.same).slice(0, 3);
        const shown = await outside.open(`/compare?a=${a.parameters.a}&b=${a.parameters.b}`);
        const lines = differ.map((f) => `${f.label}: ${f.a!.value} and ${f.b!.value}`);
        return ok(lines.length ? `They differ here. ${lines.join('. ')}.` : phrase(shown ? 'opening' : 'tap', lang, { t: a.parameters.titles }), { more: false });
      }
      case 'open_screen': return ok(phrase((await outside.open(SCREENS[a.parameters.screen as keyof typeof SCREENS])) ? 'opening' : 'tap', lang, { t: a.parameters.screen }), { more: false });
      case 'open_item': {
        const { id, route, title } = a.parameters;
        if (route.startsWith('/item/') ? !(await repo.get('item', id)) : !(await repo.get('task', id))) throw new Error('It no longer exists.');
        const shown = await outside.open(route); if (route.startsWith('/item/')) this.ctx.item = { id, title };
        return ok(phrase(shown ? 'opening' : 'tap', lang, { t: title }));
      }
      case 'start_recording': return ok((await outside.record()) ? '' : phrase('tap', lang), { more: false });
      case 'set_timer': { const m = a.parameters.minutes; await outside.timer(m); return ok(phrase('timer', lang, { t: sayMinutes(m, lang) }), { more: false }); }
      case 'dial': return ok(phrase((await outside.dial(a.parameters.phone)) ? 'dialling' : 'tap', lang), { more: false });
      case 'write_message': return ok(phrase((await outside.message(a.parameters.body)) ? 'message' : 'tap', lang), { more: false });
      case 'share_item': return ok(phrase((await outside.share(a.parameters.id)) ? 'share' : 'tap', lang), { more: false });
      case 'stop_listening': await outside.stopListening(); return ok(phrase('off', lang), { more: false });
      case 'pay': throw new Error('not allowed');
    }
  }
}
