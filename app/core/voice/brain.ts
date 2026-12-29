/**
 * From words to a finished action: read, judge, ask if needed, carry out, answer. Knows nothing about microphones or screens.
 * An action counts as done only after the database or the phone has said so; what is said aloud is made from that result.
 */
import type { LLMProvider } from '../ai';
import type { Answer } from '../assistant';
import { briefing } from '../briefing';
import { compareItems } from '../compare';
import { addDays, fromIso, isoDate, sayDate } from '../dates';
import type { ReadEvents } from '../events';
import { forSpeech, languageOf, type Language } from '../language';
import { expenseTopic, formatMoney } from '../money';
import { indexText } from '../pipeline';
import type { Repo } from '../repo';
import type { Task } from '../schema';
import { completeTask, defaultReminder, planReminders, reopenTask } from '../tasks';
import { checkAction, SCREENS, type VoiceAction } from './actions';
import { afterNo, afterYes, agrees, answerTo, refuses } from './answers';
import { choose, cleanHeard, noContext, read, smallTalk, stopsListening, type Choice, type Context, type Plan, type Reading } from './intent';
import { affirms } from './orders';
import { about, forEar, phrase, sayMinutes, sayWhen } from './phrases';
import { judge } from './policy';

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
  events(): ReadEvents | undefined;
  /** The lock at this moment, and what the person has chosen. */
  /** Keeps a note of a fault, for the list of problems. Never of what was said. */ trouble?(where: string, e: unknown): void;
  standing(): Promise<{ locked: boolean; askFirst: boolean; currency: string; name: string }>;
}
export interface Reply { say: string; show: string; lang: Language; /** Whether a follow-up makes sense. */ more: boolean; citations?: Answer['citations']; /** Can be taken back with "undo". */ undo?: boolean; failed?: boolean; done?: VoiceAction['action'][] }
export type Turn = { type: 'reply'; reply: Reply } | { type: 'confirm'; question: string; lang: Language; plan: Plan } | { type: 'run'; plan: Plan } | { type: 'choose'; question: string; options: string[]; lang: Language };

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
const same = (a: Plan, b: Plan): boolean => a.actions.length === 1 && b.actions.length === 1 && a.actions[0]!.action === b.actions[0]!.action && JSON.stringify(a.actions[0]!.parameters) === JSON.stringify(b.actions[0]!.parameters);

const ADDS = new Set<string>(['create_task', 'create_reminder', 'record_expense', 'save_note']);

export class Brain {
  private ctx: Context = noContext();
  private waiting: { plan: Plan; until: number; question: string } | null = null;
  /** How often the same question was already put again. */ private doubts = 0;
  private choice: Choice | null = null;
  private back: (() => Promise<void>)[] = [];
  private last: Reply | null = null;
  private busy = false;
  constructor(private readonly d: BrainDeps) {}
  private get now(): Date { return this.d.now?.() ?? new Date(); }

  /** A new conversation. What can be undone is kept: "undo" makes sense a minute later too. */
  fresh(): void { this.doubts = 0; this.ctx = { ...noContext(this.ctx.currency), task: this.ctx.task }; this.waiting = null; this.choice = null; }
  get asking(): boolean { return !!this.waiting || !!this.choice; }

  private reply(say: string, lang: Language, x: Partial<Reply> = {}): Turn { const r: Reply = { say, show: say, lang, more: true, ...x }; this.last = r; return { type: 'reply', reply: r }; }

  /** Reads one utterance. Changes nothing yet. */
  async hear(text: string, signal: AbortSignal): Promise<Turn> {
    const { locked, askFirst, currency } = await this.d.standing();
    this.ctx.currency = currency;
    const waiting = this.waiting, choice = this.choice, lang = waiting?.plan.lang ?? choice?.lang ?? languageOf(text);
    this.waiting = null; this.choice = null;
    let said = text;
    const small = smallTalk(text);
    // No path may agree when there is a word in it that refuses, whatever else was said.
    const willing = waiting && !refuses(cleanHeard(text)) && !refuses(text) && (small === 'yes' || (waiting.plan.actions.length === 1 && affirms(cleanHeard(text), waiting.plan.actions[0]!.action)));
    // "Do it" may be the rest of "don't do it". That is enough to add something, not to delete, call, send or change several things.
    const weak = !!willing && !agrees(text) && !(waiting.plan.actions.length === 1 && ADDS.has(waiting.plan.actions[0]!.action));
    if (willing && !weak) return this.now.getTime() > waiting.until ? this.reply(phrase('cancelled', lang), lang) : this.vet(waiting.plan) ?? { type: 'run', plan: waiting.plan };
    if ((waiting || choice) && (small === 'no' || small === 'end' || small === 'undo')) return this.reply(phrase('cancelled', lang), lang);
    // Turning the microphone off goes before everything else, also before an answer.
    if ((waiting || choice) && !stopsListening(text, this.now)) {
      const a = weak ? 'unclear' : answerTo(cleanHeard(text));
      if (a === 'no') return this.reply(phrase('cancelled', lang), lang);
      // Yes and no in one breath, or a doubt: nothing runs on that. It is asked once more, and then given up.
      if (a === 'unclear' && this.doubts++ < 1) {
        if (waiting) { this.waiting = { ...waiting, until: this.now.getTime() + 60_000 }; return { type: 'confirm', question: `${phrase('yesOrNo', lang)} ${waiting.question}`, lang, plan: waiting.plan }; }
        this.choice = choice; return { type: 'choose', question: phrase('which', lang, { t: names(choice!) }), options: choice!.options.map((o) => o.label), lang };
      }
      if (a === 'unclear') return this.reply(phrase('cancelled', lang), lang);
      if (choice) { const p = choose(text, choice); if (p) return this.settle(p, { locked, askFirst }); }
      said = afterNo(afterYes(cleanHeard(text)) ?? cleanHeard(text));
    }

    let r: Reading;
    try { r = await read(said, { repo: this.d.repo, now: this.now, ctx: this.ctx, llm: this.d.llm() }); } catch (e) { this.d.trouble?.('voice, understanding', e); return this.reply(phrase('failed', lang), lang, { failed: true }); }
    if (signal.aborted) return this.reply('', lang, { more: false });
    this.ctx.pending = null;
    // "Yes, delete the gym task": a yes, when it names the very thing that was asked about.
    if (r.type === 'plan' && waiting && !refuses(text) && afterYes(cleanHeard(text)) !== null && this.now.getTime() <= waiting.until && same(r.plan, waiting.plan)) return this.vet(waiting.plan) ?? { type: 'run', plan: waiting.plan };
    if (r.type === 'plan') return this.settle(r.plan, { locked, askFirst });
    if (r.type === 'choose') {
      if (locked) return this.reply(phrase('unlock', r.choice.lang), r.choice.lang, { more: false });
      this.choice = r.choice;
      this.doubts = 0;
      return { type: 'choose', question: phrase('which', r.choice.lang, { t: names(r.choice) }), options: r.choice.options.map((o) => o.label), lang: r.choice.lang };
    }
    if (r.type === 'say') { if (r.need) this.ctx.pending = r.need; return this.reply(phrase(r.key, r.lang), r.lang); }
    if (r.type === 'thanks') return this.reply(phrase('welcome', r.lang), r.lang, { more: false });
    if (r.type === 'repeat') return locked ? this.reply(phrase('unlock', r.lang), r.lang, { more: false }) : this.last ? { type: 'reply', reply: this.last } : this.reply(phrase('nothingToRepeat', r.lang), r.lang);
    if (r.type === 'help') return this.reply(phrase('help', r.lang), r.lang);
    if (r.type === 'end') return this.reply('', r.lang, { more: false });
    if (r.type === 'undo') { if (locked) return this.reply(phrase('unlock', r.lang), r.lang, { more: false }); return this.undo(r.lang); }
    // "Cancel that" right after something was done takes it back. Otherwise there is nothing to cancel, and the conversation ends.
    if (r.type === 'no') return /\b(?:that|it|this)\b/i.test(text) && this.last?.undo && !locked ? this.undo(r.lang) : this.reply(phrase('cancelled', r.lang), r.lang, { more: false });
    return this.reply(phrase('unheard', r.lang), r.lang);
  }

  /** The last check before anything happens: the action must be on the list, complete and still possible. */
  private vet(p: Plan): Turn | null {
    for (const a of p.actions) { const c = checkAction(a, this.now.getTime()); if (!c.ok && !/has passed/.test(c.why)) this.d.trouble?.('voice, check', new Error(`${a.action}: ${c.why}`)); if (!c.ok) return this.reply(phrase(/has passed/.test(c.why) ? 'past' : 'failed', p.lang), p.lang, { failed: true }); }
    return null;
  }
  private settle(p: Plan, s: { locked: boolean; askFirst: boolean }): Turn {
    const bad = this.vet(p);
    if (bad) return bad;
    const verdicts = p.actions.map((a) => judge(a, { ...s, from: p.from, explicit: p.explicit }).go);
    if (verdicts.includes('never')) return this.reply(phrase('never', p.lang), p.lang);
    if (verdicts.includes('unlock')) return this.reply(phrase('unlock', p.lang), p.lang, { more: false });
    if (!verdicts.includes('ask')) return { type: 'run', plan: p };
    const question = p.actions.length > 3 ? phrase('askMany', p.lang, { t: String(p.actions.length) }) : p.actions.map((a) => this.question(a, p.lang)).join(' ');
    this.waiting = { plan: p, until: this.now.getTime() + 60_000, question }; this.doubts = 0;
    return { type: 'confirm', question, lang: p.lang, plan: p };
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

  private async undo(lang: Language): Promise<Turn> {
    const steps = this.back;
    this.back = [];
    if (!steps.length) return this.reply(phrase('nothingToUndo', lang), lang);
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
        const task = r.citations.filter((c) => c.kind === 'task'), item = r.citations.find((c) => c.item_id);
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
