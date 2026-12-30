/**
 * Reads what was said into a plan. Fixed rules come first; they are quick, work without any model and are tested one by one.
 * Only the person's own words are read here. Text from saved documents never reaches this file, so a document cannot give orders.
 */
import type { EmbeddingProvider, LLMProvider } from '../ai';
import { detectIntent, detectStatement, followsUp, gather } from '../assistant';
import { addDays, findDates, fromIso, isoDate } from '../dates';
import { cleanTaskTitle, words } from '../extract';
import { isIndic, languageOf, type Language } from '../language';
import { expenseTopic, findMoney, toMinor } from '../money';
import type { Repo } from '../repo';
import type { Expense, Subscription, Task } from '../schema';
import { groupByItem, search } from '../search';
import { foldIndic, stemIndic, word } from '../indic';
import { ACTIONS, checkAction, SCREENS, type ScreenName, type VoiceAction } from './actions';
import { refuses } from './answers';
import { putRight } from './misheard';
import { indicNumbers } from './numbers';
import { ASKS, forbids, merchantOf, onlyWhen, orderOf, smallIndic, soundsLikeOrder, type Order } from './orders';
import { type Phrase } from './phrases';
import { fromRoman } from './roman';
import { meansAlike, soundsAlike } from './sounds';
import { amountsInDigits, findWhen, sameHalf, spokenNumber, W, type When } from './when';

export interface Plan { actions: VoiceAction[]; from: 'rules' | 'model'; /** Only talked about, or a model's guess: perhaps not meant for the phone at all. */ mention?: boolean; lang: Language; /** Asked for a reminder without saying when. */ untimed?: boolean; /** For a question: whether the assistant will find something saved that fits. */ known?: Known }
/** maybe: only close in meaning, so that a model has to decide. */
export type Known = 'yes' | 'maybe' | 'no';
/** Which of several was meant. The answer finishes the plan. */
export interface Choice { options: { label: string; plan: Plan }[]; lang: Language }
export type Reading =
  | { type: 'plan'; plan: Plan } | { type: 'choose'; choice: Choice } | { type: 'say'; key: Phrase; lang: Language; /** Ask what the reminder is about, or when. */ need?: Pending }
  | { type: 'yes' | 'no' | 'end' | 'thanks' | 'undo' | 'repeat' | 'help'; lang: Language };

/** What was just talked about, for "it", "that" and "the previous reminder". */
/** What an answer is still needed for. */
export type Pending = { what: 'title'; when: When } | { what: 'merchant'; amount_minor: number; currency: string; spent_on: string };
export interface Context { task: string | null; item: { id: string; title: string } | null; expense: string | null; pending: Pending | null; currency: string; /** The last question that was answered, for "and when is it due?" */ question: string | null }
export const noContext = (currency = 'USD'): Context => ({ task: null, item: null, expense: null, pending: null, currency, question: null });

const SMALL: [Exclude<Reading['type'], 'plan' | 'choose' | 'say'>, RegExp][] = [
  ['thanks', /^(?:ok(?:ay)?,? )?(?:thanks?(?: you)?|thank you)(?: (?:so|very) much| a lot)?(?:,? orivy)?$/i],
  ['repeat', /^(?:please )?(?:repeat(?: that| it)?|say (?:that|it) again|what did you say|come again|pardon)$/i],
  ['help', /^(?:help(?: me)?|what can (?:you|i) (?:do|say)|what do you do)$/i],
  ['undo', /^(?:please )?(?:undo(?: that| it| the last (?:one|thing))?|take (?:that|it) back|revert(?: that)?)$/i],
  ['end', /^(?:stop(?: orivy| it| talking)?|orivy,? stop|that'?s (?:all|it)|(?:good ?)?bye|be quiet|quiet|shut up|go away|nothing(?: else)?)$/i],
  ['no', /^(?:no|nope|nah|no,? (?:thanks|thank you|don'?t|cancel)|don'?t|do not|cancel(?: (?:that|it|this))?|never ?mind|forget it|stop,? cancel)$/i],
  ['yes', /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|correct|right|go ahead|do it|please do|confirm(?:ed)?|yes,? (?:please|do it|go ahead|sure)|that'?s right|of course)$/i],
];
/** Without the name it was called by, and without the noise around it. */
export const cleanHeard = (s: string): string => s.replace(/^\s*(?:hey|hi|okay|ok)?[\s,]*(?:orivy|orivi|orivee|oreevy|o'?rivy|orrivy|ory ?v(?:ee|y)|ori ?v(?:ee|y))\b[\s,.!?:-]*/i, '').replace(/^(?:um+|uh+|so|well|please|can you|could you|would you|will you)[,\s]+(?=\S)/i, '').replace(/^(?:please)[,\s]+/i, '').replace(/\s+/g, ' ').replace(/[\s.!]+$/g, '').trim();
export function smallTalk(raw: string): Exclude<Reading['type'], 'plan' | 'choose' | 'say'> | null {
  const s = cleanHeard(raw).replace(/[.!?।,]+$/, '').trim();
  const one = (x: string) => (isIndic(x) ? smallIndic(x) : SMALL.find(([, r]) => r.test(x))?.[0]) ?? null, whole = one(s);
  if (whole) return whole;
  // "Yes. Yes.": the same answer twice.
  const parts = s.split(/[.!?,।]+/).map((x) => x.trim()).filter(Boolean), first = parts.length > 1 ? one(parts[0]!) : null;
  return first && parts.every((x) => one(x) === first) ? first : null;
}

const SCREEN_WORDS: [ScreenName, RegExp][] = [
  ['tasks', /^(?:my )?(?:tasks?|to-?dos?|task list|to-?do list)$/i], ['money', /^(?:my )?(?:money|expenses?|spending|subscriptions?|finances?)$/i], ['calendar', /^(?:my )?(?:calendar|agenda|schedule)$/i],
  ['memory', /^(?:my )?(?:memory|memories|library|notes|documents)$/i], ['home', /^(?:home|today|the (?:home|start|main) (?:screen|page))$/i], ['assistant', /^(?:the )?(?:assistant|chat)$/i],
  ['voice', /^(?:the )?(?:voice|hey orivy|orivy)(?: settings)?$/i], ['settings', /^(?:the )?settings$/i], ['reminders', /^(?:my )?reminders$/i], ['review', /^(?:my )?(?:review|suggestions)$/i],
  ['scan', /^(?:the )?(?:scanner|document scanner|camera)$/i], ['week', /^(?:my )?(?:week|weekly review)$/i], ['search', /^(?:the )?search$/i], ['note', /^(?:a )?new note$/i],
];
const screenOf = (s: string): ScreenName | null => { const t = s.replace(/^(?:the )?/i, '').replace(/ (?:screen|page|tab)$/i, '').trim(); return SCREEN_WORDS.find(([, r]) => r.test(t) || r.test(s.trim()))?.[0] ?? null; };
const TASK_NOUN = '(?:the |my |a )?(?:tasks?|to-?dos?|reminders?)';
const strip = (s: string): string => s.replace(new RegExp(`^${TASK_NOUN}(?: (?:called|named|to|about|for|that says))? `, 'i'), '').replace(/^(?:the|my) /i, '').replace(/ (?:task|to-?do|reminder)$/i, '').replace(/[?.!,]+$/, '').trim();
const POINTS = /^(?:it|that|this|that one|this one|(?:the |my )?(?:last|previous|latest) (?:one|task|to-?do|reminder)|(?:that|this|the) (?:task|to-?do|reminder)|(?:the |my )?(?:task|reminder))$/i;

const STOP_LISTENING = /^(?:(?:please )?(?:stop|quit) listening|(?:turn|switch) (?:off|yourself off|hey orivy off|the microphone off|off (?:hey orivy|the microphone|voice))|disable (?:hey orivy|the wake word)|go to sleep)$/i;
/** The order to turn the microphone off, in any of the three languages. */
export const stopsListening = (raw: string, now: Date): boolean => { const s = cleanHeard(raw).replace(/\?+$/, '').trim(); return STOP_LISTENING.test(s) || (isIndic(s) && orderOf(s, now)?.do === 'stop'); };
/** Names something saved, which is not a task. A task that sounds alike must not be offered in its place. */
const SAVED = /\b(?:notes?|documents?|docs?|pdfs?|files?|recordings?|photos?|pictures?|scans?|memor(?:y|ies)|items?)\b/i;
export interface ReadDeps { repo: Repo; now: Date; ctx: Context; llm?: LLMProvider | null; embedder?: EmbeddingProvider | null }

/** The same word, also with another ending. */
function alike(x: string, y: string): boolean {
  const bare = (s: string) => (isIndic(s) ? stemIndic(s).replace(/[\u094D\u0C4D]$/, '') : s), a = bare(x), b = bare(y);
  return a === b || (Math.min(a.length, b.length) > 3 && (a.startsWith(b) || b.startsWith(a))) || soundsAlike(x, y) || soundsAlike(a, b) || meansAlike(x, y);
}
/** The same word with one letter heard wrong, in words long enough for that to mean something. */
function nearly(x: string, y: string): boolean {
  if (alike(x, y)) return true;
  if (Math.min(x.length, y.length) < 4 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0, j = 0;
  while (i < x.length && x[i] === y[i]) i++;
  while (j < Math.min(x.length, y.length) - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  return Math.max(x.length, y.length) - i - j <= 1;
}
/** The running subscription the words name, when there is exactly one and it has a date. */
async function subscriptionOf(repo: Repo, said: string): Promise<Subscription | null> {
  const want = words(said.replace(/\b(?:subscription|plan|membership|renewal|reminder|renews?|payment)\b/gi, ' '));
  if (!want.length) return null;
  const found = (await repo.list('subscription', 'active = 1')).filter((x) => { const have = words(x.name); return want.filter((v) => have.some((h) => alike(h, v))).length / want.length >= 0.6; });
  return found.length === 1 && found[0]!.next_renewal ? found[0]! : null;
}
/** "3 days before Netflix renews": how long before, and what. Null when it is not about a renewal. */
function renewalIn(s: string): { days: number | null; who: string } | null {
  const m = /^\s*(?:(.+?)\s+)?(before|ahead of|when|on the day|about|of|for)\s+(?:that\s+)?(?:the |my |our )?(.+?)(?:'s)?\s+(?:(?:subscription|plan|membership)\s+)?(?:renews?|renewal(?: date)?|is renewed|will renew|gets renewed|(?:is |comes )?up for renewal|expires|runs out)\s*$/i.exec(s);
  if (!m) return null;
  const n = /^(?:(?:about|at least)\s+)?(?:(the|an?|one|two|three|four|five|six|seven|ten|\d{1,2})\s+)?(days?|weeks?|months?)$/i.exec((m[1] ?? '').trim());
  if (m[1] && !n) return null;
  const count = !n ? null : /^(?:the|an?)$/i.test(n[1] ?? 'a') ? 1 : spokenNumber(n[1]!);
  return { days: count !== null ? count * (/^d/i.test(n![2]!) ? 1 : /^w/i.test(n![2]!) ? 7 : 30) : /^(?:when|on the day)$/i.test(m[2]!) ? 0 : null, who: m[3]! };
}

/** Open tasks that fit the words, the best first, and only those that are clearly meant. */
export async function matchTasks(repo: Repo, said: string, like = alike): Promise<Task[]> {
  // "My dentist appointment" is the task "Dentist". What kind of thing it is does not have to be in its title.
  const all = words(said), named = all.filter((w) => !/^(?:appointment|meeting|visit|thing|one|errand|chore|item)$/i.test(w)), want = named.length ? named : all;
  if (!want.length) return [];
  const scored = (await repo.list('task', 'done_at IS NULL', [], 'ORDER BY due_date IS NULL, due_date, created_at LIMIT 500')).map((t) => { const have = words(t.title); return { t, hit: want.filter((w) => have.some((h) => like(w, h))).length / want.length, back: have.filter((h) => want.some((w) => like(w, h))).length / Math.max(1, have.length) }; })
    .filter((x) => x.hit >= 0.6).sort((a, b) => b.hit - a.hit || b.back - a.back);
  const best = scored[0];
  return best ? scored.filter((x) => x.hit === best.hit && (best.back < 1 || x.back === 1)).map((x) => x.t).slice(0, 4) : [];
}

export async function read(raw: string, d: ReadDeps): Promise<Reading> {
  const { repo, now, ctx } = d, bare = fromRoman(putRight(cleanHeard(raw))), heard = isIndic(bare) ? indicNumbers(bare) : bare, today = isoDate(now), order = isIndic(heard) ? orderOf(heard, now) : null;
  // "मेरा gym task complete करो" is Hindi, however many English letters are in it: the order itself is.
  const lang = languageOf(order ? heard.replace(/[a-z]/gi, '') : heard);
  const plan = (actions: VoiceAction[], mention = false): Reading => ({ type: 'plan', plan: { actions, from: 'rules', mention, lang } });
  const say = (key: Phrase): Reading => ({ type: 'say', key, lang });
  if (!heard) return say('unheard');
  const small = smallTalk(heard);
  if (small) return { type: small, lang };
  // "In half an hour remind me to ...", "Tomorrow at 9 add a task ...": the time first. It is read where it usually stands.
  const ahead = isIndic(heard) ? null : /^((?:in|after|at|on|by|tomorrow|tonight|today|this|next)\b[^?]{0,40}?),? (?:please )?((?:remind me|set (?:a |another )?reminder|wake me|add a (?:task|to-?do))\b.*)$/i.exec(heard), w0 = ahead && findWhen(ahead[1]!, now);
  const s = (ahead && w0 && (w0.date || w0.time) && !/[\p{L}\d]/u.test(w0.rest) ? `${ahead[2]!.replace(/\.+$/, '')} ${ahead[1]}` : heard).replace(/\?+$/, '').trim();

  // The answer to "What should I remind you about?"
  const open_ = ctx.pending, asks = !!order || /^(?:what|when|where|who|which|how|open|show|find)\b/i.test(s);
  if (open_?.what === 'merchant' && !asks) { const { amount_minor, currency, spent_on } = open_, merchant = isIndic(s) ? merchantOf(s) : cleanTaskTitle(s.replace(/^(?:it was |that was )?(?:on|for|at) /i, ''), []); if (merchant) return plan([{ action: 'record_expense', parameters: { merchant, amount_minor, currency, spent_on } }]); }
  if (open_?.what === 'title' && !asks) return create(cleanTaskTitle(s.replace(/^(?:to|about|that)\s+/i, '')), open_.when, true);

  /** Something with one of the tasks: the one just mentioned, or the one the words describe. */
  async function onTask(said: string, make: (t: Task) => VoiceAction, first?: (t: Task) => boolean): Promise<Reading> {
    let found: Task[];
    if (POINTS.test(said.trim())) { const t = ctx.task ? await repo.get('task', ctx.task) : null; found = t ? [t] : /last|previous|latest/i.test(said) ? await repo.list('task', 'done_at IS NULL', [], 'ORDER BY created_at DESC LIMIT 1') : []; } else found = await matchTasks(repo, strip(said));
    if (first && found.some(first)) found = found.filter(first);
    // A name that was heard one letter off ("tailer", "school feeds"). Never done without asking, and only when a single task is that close.
    const close = found.length || POINTS.test(said.trim()) ? [] : await matchTasks(repo, strip(said), nearly);
    if (close.length === 1) return plan([make(close[0]!)]);
    if (!found.length) return say('noTask');
    if (found.length === 1) return plan([make(found[0]!)]);
    return { type: 'choose', choice: { lang, options: found.map((t) => ({ label: t.title, plan: { actions: [make(t)], from: 'rules', lang } })) } };
  }
  function create(title: string, w: When, remind: boolean): Reading {
    if (title.length < 2) return { type: 'say', key: 'what', lang, need: { what: 'title', when: w } };
    const at = w.at ?? (w.date && w.time ? fromIso(w.date, w.time).getTime() : null);
    if (remind && at !== null) return at <= now.getTime() ? say('past') : plan([{ action: 'create_reminder', parameters: { title, due_date: w.date!, due_time: w.time!, at } }]);
    const r = plan([{ action: 'create_task', parameters: { title, due_date: w.date, due_time: w.time } }]);
    if (r.type === 'plan' && remind && !w.date) r.plan.untimed = true;
    return r;
  }
  /** Sooner or later by so much. Which way "back" goes differs from person to person, so the new time is always asked about. */
  async function shift(what: string, minutes: number): Promise<Reading> {
    return onTask(what, (t) => {
      const day = t.due_date ?? today;
      if (minutes % 1440 === 0) return { action: 'reschedule_task', parameters: { id: t.id, title: t.title, due_date: addDays(day, minutes / 1440), due_time: t.due_time } };
      const at = new Date(fromIso(day, t.due_time ?? '09:00').getTime() + minutes * 60_000);
      return { action: 'reschedule_task', parameters: { id: t.id, title: t.title, due_date: isoDate(at), due_time: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` } };
    });
  }
  /** No more reminder, for a task or for a subscription. */
  async function unremind(what: string): Promise<Reading> {
    if (/^(?:all|every|both)\b|^(?:सारे|सभी|सब|అన్ని|అన్నీ)(?![\p{L}\p{M}])/u.test(what.trim())) {
      const all = await repo.list('task', 'remind_at > ? AND done_at IS NULL', [now.getTime()]);
      return all.length ? plan(all.map((t) => ({ action: 'cancel_reminder', parameters: { id: t.id, title: t.title } }))) : say('noReminders');
    }
    // "My nine o'clock reminder": the one that rings then.
    const w = findWhen(what.replace(/^(?:the |my )?(?=\d|\w+ (?:am|pm|o'?clock))/i, 'at '), now);
    if (w.time && /^(?:the |my |at |reminder|\s)*$/i.test(w.rest.replace(/[\p{L}\p{M}]*(?:रिमाइंडर|రిమైండర్)[\p{L}\p{M}]*|(?:वाला|का|के|కి|కు|ది)(?![\p{L}\p{M}])/gu, ''))) {
      const half = (Number(w.time.slice(0, 2)) + 12) % 24, hit = (t: Task) => { const d_ = new Date(t.remind_at!); return d_.getMinutes() === Number(w.time!.slice(3)) && (d_.getHours() === Number(w.time!.slice(0, 2)) || (w.guessed && d_.getHours() === half)); };
      const found = (await repo.list('task', 'remind_at > ? AND done_at IS NULL', [now.getTime()])).filter(hit).slice(0, 4), make = (t: Task): VoiceAction => ({ action: 'cancel_reminder', parameters: { id: t.id, title: t.title } });
      if (found.length === 1) return plan([make(found[0]!)]);
      if (found.length) return { type: 'choose', choice: { lang, options: found.map((t) => ({ label: t.title, plan: { actions: [make(t)], from: 'rules', lang } })) } };
    }
    const r = await onTask(what, (t) => ({ action: 'cancel_reminder', parameters: { id: t.id, title: t.title } }), (t) => t.remind_at !== null), sub = r.type === 'say' ? await subscriptionOf(repo, what) : null;
    return sub ? plan([{ action: 'renewal_reminder', parameters: { id: sub.id, title: sub.name, days: null } }]) : r;
  }
  async function lastExpense(): Promise<Reading> {
    const e = ctx.expense ? await repo.get('expense', ctx.expense) : (await repo.list('expense', '1=1', [], 'ORDER BY created_at DESC LIMIT 1'))[0];
    return e ? plan([{ action: 'delete_expense', parameters: { id: e.id, title: e.merchant || 'Unnamed' } }]) : say('noItem');
  }
  /** Something saved, or the task or item just talked about. Null: nothing by that name. */
  async function openThing(target: string): Promise<Reading | null> {
    if (POINTS.test(target) && ctx.item) return plan([{ action: 'open_item', parameters: { id: ctx.item.id, title: ctx.item.title, route: `/item/${ctx.item.id}` } }]);
    if (POINTS.test(target) && ctx.task) { const t = await repo.get('task', ctx.task); if (t) return plan([{ action: 'open_item', parameters: { id: t.id, title: t.title, route: `/task/${t.id}` } }]); }
    if (/\b(?:how much|overdue|due|tasks?|reminders?|spent|spending|subscriptions?)\b/i.test(target)) return null;
    const found = await findItems(repo, target), as = (i: { id: string; title: string }): Plan => ({ actions: [{ action: 'open_item', parameters: { id: i.id, title: i.title || 'Untitled', route: `/item/${i.id}` } }], from: 'rules', lang });
    return !found.length ? null : found.length === 1 ? { type: 'plan', plan: as(found[0]!) } : { type: 'choose', choice: { lang, options: found.map((i) => ({ label: i.title || 'Untitled', plan: as(i) })) } };
  }
  /** Hindi and Telugu. Null: said in a way that needs the rules further down. */
  async function carry(o: Order): Promise<Reading | null> {
    switch (o.do) {
      case 'stop': return plan([{ action: 'stop_listening', parameters: {} }]);
      case 'record': return plan([{ action: 'start_recording', parameters: {} }]);
      case 'pay': return plan([{ action: 'pay', parameters: {} }]);
      case 'reminders': return plan([{ action: 'list_reminders', parameters: {} }]);
      case 'timer': return plan([{ action: 'set_timer', parameters: { minutes: o.minutes } }]);
      case 'note': return plan([{ action: 'save_note', parameters: { body: o.body } }]);
      case 'dial': return plan([{ action: 'dial', parameters: { phone: o.phone } }]);
      case 'add': { const w = findWhen(o.title, now); return create(cleanTaskTitle(o.title), w, false); }
      case 'remind': return create(cleanTaskTitle(o.title), findWhen(o.title, now), true);
      case 'rename': return onTask(o.what, (t) => ({ action: 'rename_task', parameters: { id: t.id, title: t.title, to: cleanTaskTitle(o.to, []) } }));
      case 'shift': return shift(o.what, o.minutes);
      case 'expense': {
        const currency = o.currency ?? ctx.currency, amount_minor = toMinor(o.amount, currency), spent_on = o.on && o.on <= today ? o.on : today;
        return o.merchant ? plan([{ action: 'record_expense', parameters: { merchant: o.merchant, amount_minor, currency, spent_on } }], !o.sure) : o.sure ? { type: 'say', key: 'onWhat', lang, need: { what: 'merchant', amount_minor, currency, spent_on } } : null;
      }
      case 'deleteExpense': return lastExpense();
      case 'deleteSaved': return say('notByVoice');
      case 'delete': return o.what === 'it' && ctx.expense ? lastExpense() : onTask(o.what, (t) => ({ action: 'delete_task', parameters: { id: t.id, title: t.title } }));
      case 'unremind': return unremind(o.what);
      case 'complete': { const r = await onTask(o.what, (t) => ({ action: 'complete_task', parameters: { id: t.id, title: t.title } })); return r.type === 'say' && !o.sure ? null : r; }
      case 'move': {
        const w = findWhen(heard, now), day = findDates(heard, today).length > 0;
        return w.date || w.time ? onTask(o.what, (t) => ({ action: 'reschedule_task', parameters: { id: t.id, title: t.title, due_date: !day && t.due_date ? t.due_date : w.date!, due_time: w.time && !day && t.due_date ? sameHalf(w.time, w.guessed, t.due_time) : w.time } })) : null;
      }
      case 'screen': return plan([{ action: 'open_screen', parameters: { screen: o.screen } }]);
      case 'open': return (await openThing(o.what)) ?? (o.sure ? say('noItem') : null);
    }
  }
  if (order) { const r = await carry(order); if (r) return r; }

  if (STOP_LISTENING.test(s)) return plan([{ action: 'stop_listening', parameters: {} }]);
  if (/^(?:start|begin|make) (?:a )?(?:new )?(?:voice )?recording|^record (?:this|a meeting|the meeting|a voice (?:note|memo)|audio)$|^start recording/i.test(s)) return plan([{ action: 'start_recording', parameters: {} }]);
  if (/\b(?:pay|transfer|wire|send)\b.*\b(?:rupees?|euros?|dollars?|pounds?|money|bill|rent|invoice|to my (?:bank|account)|upi)\b/i.test(s) && /^(?:please )?(?:pay|transfer|wire|send)\b/i.test(s) || /^(?:buy|sell) .*\b(?:shares?|stocks?|bitcoin|crypto)\b/i.test(s)) return plan([{ action: 'pay', parameters: {} }]);

  const timer = /^(?:set|start)(?: me)? (?:a |an )?(?:(.+?)[ -])?timer(?: for (.+))?$/i.exec(s);
  if (timer) {
    const m = /(\d+(?:[.,]\d)?|half an|an?|[a-z]+?(?:[ -][a-z]+?)?)( and a half)?[ -]?(seconds?|minutes?|mins?|hours?)( and a half)?/i.exec(timer[2] ?? timer[1] ?? ''), n = m ? (/^half/i.test(m[1]!) ? 0.5 : spokenNumber(m[1]!)) + (m[2] || m[4] ? 0.5 : 0) : NaN;
    if (n > 0) return plan([{ action: 'set_timer', parameters: { minutes: /^s/i.test(m![3]!) ? n / 60 : /^h/i.test(m![3]!) ? n * 60 : n } }]);
  }

  // --- reminders and tasks -------------------------------------------------------------------------------------------------
  const cancel = /^(?:cancel|remove|delete|turn off|clear) ((?:the |my |that |this )?(?:last |previous |latest )?reminder)(?: (?:for|to|about) (.+))?$/i.exec(s);
  if (cancel) return unremind(cancel[2] ?? cancel[1]!);
  // "Cancel the bank reminder", "Don't remind me about the bank".
  const unwanted = /^(?:cancel|remove|delete|turn off|switch off|clear) (?:the |my |that |this )?(.+?)(?:'s)? reminders?$|^(?:don'?t|do not|stop) remind(?:ing)? me(?: again)?(?: anymore| any more)?(?: (?:to|about|of|for) (.+?))?(?: anymore| any more)?$/i.exec(s);
  if (unwanted) return unremind(unwanted[1] ?? unwanted[2] ?? 'it');
  const remind = /^(?:also |and |then )*(?:please )?(?:remind me|(?:set|add|create|make)(?: me)? (?:a |another )?(?:new )?reminder|don'?t let me forget|wake me)\b(.*)$/i.exec(s);
  if (remind) {
    const w = findWhen(remind[1]!, now), renewal = w.time || w.date ? null : renewalIn(remind[1]!), sub = renewal && (await subscriptionOf(repo, renewal.who));
    if (sub) return plan([{ action: 'renewal_reminder', parameters: { id: sub.id, title: sub.name, days: renewal.days ?? sub.remind_days ?? 2 } }]);
    let title = w.rest.replace(/^[\s,]*(?:also\s+)?(?:(?:to|about|that|for|of)\b\s*)?/i, '').replace(/^(?:to|about)\s+/i, '');
    if (/^(?:that|it|this|again)?$/i.test(title)) title = '';
    // "Also remind me at 9": the thing just talked about.
    if (!title && ctx.task && (w.time || w.date)) { const t = await repo.get('task', ctx.task); if (t) return remindOn(t, w); }
    return create(title ? cleanTaskTitle(title) : '', w, true);
  }
  function remindOn(t: Task, w: When): Reading {
    const date = w.date && (w.time === null || t.due_date === null || findWhen(s, now).rest !== s) ? w.date : t.due_date ?? w.date ?? today, asked = w.time ?? t.due_time ?? '09:00';
    const onDue = t.due_date && t.due_date > today && !/\b(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(?:st|nd|rd|th)|in )\b/i.test(s) && !(isIndic(s) && findDates(s, today).length) ? t.due_date : date;
    const time = onDue > today ? sameHalf(asked, w.guessed, null) : asked, at = w.at ?? fromIso(onDue, time).getTime();
    return at <= now.getTime() ? say('past') : plan([{ action: 'set_reminder', parameters: { id: t.id, title: t.title, at, due_date: t.due_date ? null : onDue, due_time: t.due_date ? null : time } }]);
  }
  const add = /^(?:also |and |then )*(?:(?:add|create|make|new)(?: me)? (?:a |an |another )?(?:new )?(?:task|to-?do)(?: (?:to|called|that says|for|saying))?[:,]?\s+(.+)|(?:add|put) (.+?) (?:to|on|in) (?:my |the )?(?:tasks?|to-?dos?|task list|to-?do list|list))$/i.exec(s);
  if (add) { const w = findWhen((add[1] ?? add[2])!, now); return create(cleanTaskTitle(w.rest), w, false); }
  const doneWith = /^(?:mark|set|check|tick) (.+?) (?:as )?(?:done|complete(?:d)?|finished|off)$|^(?:complete|finish|check off|tick off) (.+)$|^(?:i(?:'ve| have)?|i am|i'm) (?:just )?(?:finished|completed|done with|did) (.+)$/i.exec(s);
  if (doneWith) { const r = await onTask((doneWith[1] ?? doneWith[2] ?? doneWith[3])!, (t) => ({ action: 'complete_task', parameters: { id: t.id, title: t.title } })); if (r.type !== 'say' || !doneWith[3] || /\b(?:finished|completed|done with) /i.test(s)) return r; }
  const remove = /^(?:delete|remove|erase|get rid of) (.+)$/i.exec(s);
  if (remove) {
    if (SAVED.test(remove[1]!) && !/\b(?:task|to-?do|reminder)s?\b/i.test(remove[1]!)) return say('notByVoice');
    if (/^(?:the |my |that |this )?(?:last |previous )?expense$/i.test(remove[1]!) || (/^(?:it|that)$/i.test(remove[1]!) && ctx.expense)) return lastExpense();
    return onTask(remove[1]!, (t) => ({ action: 'delete_task', parameters: { id: t.id, title: t.title } }));
  }
  const move = /^(?:also |and |no,? |actually,? )*(?:(?:move|reschedule|postpone|push|shift|change|make(?! (?:me )?(?:a |an |this |another )?(?:new )?note\b)|snooze|delay)) (.+)$/i.exec(s);
  if (move) {
    const called = /^(.+?) to say (.+)$|^(?:rename )?(.+?) (?:to|into) ["“](.+)["”]$/i.exec(move[1]!);
    if (called) return onTask((called[1] ?? called[3])!, (t) => ({ action: 'rename_task', parameters: { id: t.id, title: t.title, to: cleanTaskTitle((called[2] ?? called[4])!, []) } }));
    const by = new RegExp(`^(.+?) (?:(?:back|forward|ahead|out|on) )?(?:by )?(half an|an?|\\d{1,3}|${W}) (minute|hour|day|week)s?(?: (later|earlier|back|forward|ahead|on))?$`, 'i').exec(move[1]!), n = by ? (/^half/i.test(by[2]!) ? 0.5 : spokenNumber(by[2]!)) : NaN;
    if (by && n > 0 && !/ (?:to|for|in|until|till)$/i.test(by[1]!)) return shift(by[1]!, Math.round(n * { m: 1, h: 60, d: 1440, w: 10080 }[by[3]![0]!.toLowerCase() as 'm' | 'h' | 'd' | 'w']) * (/earlier/i.test(by[4] ?? '') ? -1 : 1));
    const w = findWhen(move[1]!.replace(/^((?:it|that|this|the (?:task|reminder))|.+(?= to )) (?:to )?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/i, '$1 at $2'), now), who = w.rest.replace(/\s+(?:to|for|until|till|by|back|at|on)$/i, '').replace(/\s+(?:to|for|until|till|by|at|on)\s*$/i, '').trim() || 'it';
    if (w.date || w.time) return onTask(who, (t) => {
      const timeOnly = !!w.time && !!t.due_date && !new RegExp('\\b(?:today|tomorrow|tonight|next|week|month|(?:sun|mon|tues|wednes|thurs|fri|satur)day|\\d{1,2}(?:st|nd|rd|th)|january|february|march|april|may|june|july|august|september|october|november|december|in)\\b', 'i').test(move[1]!);
      return { action: 'reschedule_task', parameters: { id: t.id, title: t.title, due_date: timeOnly ? t.due_date! : w.date!, due_time: w.time && timeOnly ? sameHalf(w.time, w.guessed, t.due_time) : w.time } };
    });
  }
  // Only a time, after a task was talked about: the answer to "When should I remind you?"
  if (ctx.task && isIndic(s) && onlyWhen(s, today)) { const w = findWhen(s, now), t = w.date || w.time ? await repo.get('task', ctx.task) : null; if (t) return remindOn(t, w); }
  if (ctx.task && !isIndic(s)) { const w = findWhen(s, now); if ((w.date || w.time) && /^(?:(?:and|also|on|at|by|for|to|make it|actually|no|please)[\s,]*)*$/i.test(w.rest)) { const t = await repo.get('task', ctx.task); if (t) return remindOn(t, w); } }

  // --- notes and money ------------------------------------------------------------------------------------------------------
  const noted = /^(?:(?:take|make|write|save|add|create) (?:a |this |down a )?(?:new )?note(?: that| saying| to self)?|note(?: down(?: that)?| that|(?=.*?(?:[:,]|\b(?:is|are|was|has|have|will)\b|\d)))|write (?:this )?down(?: that)?|remember(?: that(?! (?:night|day|time|one|guy|girl|man|woman|thing|place|summer)\b)|(?= (?:my|our|i|this|the)\b.*?(?:\b(?:is|are|was|has|have|will)\b|\d))))[:,.]?\s+(.+)$/i.exec(s);
  if (noted && !/^(?:to|of|if|when|what|where|who|how)\b/i.test(noted[1]!)) return plan([{ action: 'save_note', parameters: { body: noted[1]!.replace(/^./, (c) => c.toUpperCase()) } }]);
  if (/^remember to /i.test(s)) { const w = findWhen(s.replace(/^remember to /i, ''), now); return create(cleanTaskTitle(w.rest), w, true); }
  const spent = /^(?:(?:also|and) )?(?:(?:add|record|log|save|note)(?: an?| the)?(?: new)? (?:expense|spending)(?: of| for|:)?|(?:i(?:'ve| have)? )?(?:just )?(?:spent|paid)|(?:add|record|log) (?=[\d₹$€£]))\s*(.+)$/i.exec(s);
  if (spent) {
    const e = expenseOf(spent[1]!, today, ctx.currency, await repo.list('expense', "category <> ''", [], 'ORDER BY created_at DESC LIMIT 500'));
    if (e && 'need' in e) return { type: 'say', key: 'onWhat', lang, need: e.need };
    if (e) return plan([e.action], !e.sure && /^(?:(?:also|and) )?(?:i\b|just|spent|paid)/i.test(s));
  }

  // --- finding and opening ----------------------------------------------------------------------------------------------------
  const open = /^(?:open|show(?: me)?|go to|take me to|bring up|pull up|find|search for|look for|get(?: me)?|where is|where'?s)\s+(.+)$/i.exec(s);
  if (open) {
    const target = open[1]!, go = /^(?:open|show|go to|take me to|bring up|pull up)/i.test(s), screen = go && screenOf(target);
    if (screen) return plan([{ action: 'open_screen', parameters: { screen } }]);
    const r = await openThing(target);
    if (r) return r;
    if (/^(?:open|find|search for|look for|pull up|bring up)/i.test(s) && !/\b(?:how much|overdue|due|tasks?|reminders?|spent|spending|subscriptions?)\b/i.test(target)) return say('noItem');
  }
  const compare = /^compare (.+?) (?:and|with|to|against) (.+)$/i.exec(s);
  if (compare) {
    const [a] = await findItems(repo, compare[1]!), [b] = await findItems(repo, compare[2]!);
    if (a && b && a.id !== b.id) return plan([{ action: 'compare', parameters: { a: a.id, b: b.id, titles: `${a.title} and ${b.title}` } }]);
  }
  if (/^share (?:it|that|this)\b/i.test(s) && ctx.item) return plan([{ action: 'share_item', parameters: { id: ctx.item.id, title: ctx.item.title } }]);
  const share = /^share (.+?)(?: with .+)?$/i.exec(s);
  if (share) { const [i] = await findItems(repo, share[1]!); return i ? plan([{ action: 'share_item', parameters: { id: i.id, title: i.title || 'Untitled' } }]) : say('noItem'); }
  const call = /^(?:call|dial|phone|ring)\s+([+\d][\d\s()-]{2,})$/i.exec(s);
  if (call) return plan([{ action: 'dial', parameters: { phone: call[1]!.replace(/[^\d+]/g, '') } }]);
  const text = /^(?:send|write)(?: a)? (?:message|text|sms|whatsapp)(?: (?:to|for) [\p{L} ]+?)?(?:,? (?:saying|that says|that)|:)\s+(.+)$/iu.exec(s);
  if (text) return plan([{ action: 'write_message', parameters: { body: text[1]!.replace(/^./, (c) => c.toUpperCase()) } }]);
  // People greet each other all day.
  if (/^good (?:morning|evening|afternoon)$/i.test(s) || word('सुप्रभात|శుభోదయం').test(s)) return plan([{ action: 'briefing', parameters: {} }], true);
  if (/^(?:(?:give me |read |what(?:'s| is) )?(?:my |the |today'?s )?(?:daily |morning )?(?:briefing|brief)|brief me|what(?:'s| is) (?:my day like|on today|happening today|new today)|how(?:'s| is| does) my day(?: look(?:ing)?)?(?: like)?|what does my day look like)$/i.test(s)) return plan([{ action: 'briefing', parameters: {} }]);
  if (/^(?:what|which|list|show|read)\b.*\breminders?\b/i.test(s) && !/\b(?:today|tomorrow|week|overdue)\b/i.test(s)) return plan([{ action: 'list_reminders', parameters: {} }]);

  // "Don't delete the gym task" is no question for the assistant, and nothing to be done.
  if (isIndic(s) ? !/\?\s*$/.test(raw) && s.split(' ').length <= 7 && forbids(s) : /^(?:please )?(?:don'?t|do not|never) (?:delete|remove|erase|cancel|send|call|dial|share|message|text|change|move|add|save|record|open|do)\b/i.test(s.replace(/’/g, "'"))) return say('leftAlone');

  // --- the assistant's own reading, also in Hindi and Telugu ---------------------------------------------------------------------
  const intent = detectIntent(s, today);
  if (intent.type === 'create') { const w = findWhen(s, now); return create(w.at !== null && isIndic(s) ? cleanTaskTitle(w.rest) : intent.payload.title, w.date || w.time ? w : { ...w, date: intent.payload.due_date, time: intent.payload.due_time }, true); }
  if (intent.type === 'search') {
    const said = detectStatement(s, today, await repo.list('expense', "category <> ''", [], 'ORDER BY created_at DESC LIMIT 500'));
    const w = findWhen(s, now), actions = said.flatMap((x): VoiceAction[] => x.type === 'task' ? [{ action: 'create_task', parameters: { title: x.payload.title, due_date: x.payload.due_date ?? w.date, due_time: x.payload.due_time ?? (said.length === 1 ? w.time : null) } }] : x.type === 'expense' && x.payload.currency ? [{ action: 'record_expense', parameters: { merchant: x.payload.merchant, amount_minor: x.payload.amount_minor, currency: x.payload.currency, spent_on: x.payload.spent_on ?? today } }] : []);
    if (actions.length) return plan(actions, true);
    const guess = d.llm && (isIndic(s) ? soundsLikeOrder(raw) : COMMAND.test(s)) ? await askModel(s, d.llm) : null;
    if (guess) { const r = await fromModel(guess, now, repo, lang); if (r) return r; }
  }
  const goesOn = !!ctx.question && (isIndic(s) ? followsUp(s) : FOLLOWS.test(s)), own = intent.type !== 'search' && (isIndic(s) || (MINE.test(s) && !ALOUD.test(s)));
  const asked = isIndic(raw) || goesOn ? asksSomething(raw) : own ? asksSomething(raw) || s.split(' ').length <= 4 : asksSomething(raw) && !OTHERS.test(s), known = own ? 'yes' : asked ? await isKnown(goesOn ? `${ctx.question} ${s}` : s, d, today) : 'no';
  return { type: 'plan', plan: { actions: [{ action: 'answer', parameters: { question: s.replace(/^./, (c) => c.toUpperCase()) } }], from: 'rules', mention: s.split(/\s+/).length > 25 || !asked, lang, known } };
}
const FOLLOWS = /^(?:and|but|what about|how about)\b|\b(?:it|that|they|them|this|he|she)\b/i;
/** By the assistant's own measure. The words come first; what is only close in meaning takes a model, and is looked for only when the words find nothing. */
async function isKnown(question: string, d: ReadDeps, today: string): Promise<Known> {
  const i = detectIntent(question, today);
  // "The last time" is not the last recording.
  const intent = i.type === 'search' ? { ...i, latest: i.latest && !!i.itemKinds } : { type: 'search' as const, range: null, latest: false };
  if ((await gather(d.repo, question, intent, null, 1)).evidence.length) return (await search(d.repo, question)).some((h) => h.coverage >= 0.6) ? 'yes' : 'maybe';
  return d.embedder && (await gather(d.repo, question, intent, d.embedder, 1)).evidence.length ? 'maybe' : 'no';
}
/** About one's own tasks, money and days. "What are the tasks for the team?" in a meeting is not. */
const MINE = /\b(?:i|my|me|mine|today|tomorrow|tonight|overdue|due)\b/i;
/** What people in stories say to themselves. */
const ALOUD = /^(?:oh,? |but |and )?what (?:do|did|must|should|shall|can|could|will|would|am) i (?:to )?(?:do|be doing)(?: now| then| here)?$/i;
/** People asking each other. Somebody who asks a phone about saved things names them. */
const OTHERS = /\b(?:you|your|yours|yourself|we|us|he|him|his|she|her|hers|they|them|their)\b/i;
/** Asks, as far as the words tell. What is only said near the phone mostly does not. */
const ASKING = /^(?:what|whats|when|where|who|whom|whose|which|why|how|is|are|am|was|were|do|does|did|can|could|will|would|should|has|have|had|tell|give|list|summari[sz]e|explain|read|show|find|compare)\b/i;
const asksSomething = (raw: string): boolean => /\?\s*$/.test(raw) || (isIndic(raw) ? ASKS.test(foldIndic(raw)) || /* how the recogniser writes "when" */ word('ఎప్పుడూ').test(raw) : ASKING.test(cleanHeard(raw)));

export async function findItems(repo: Repo, said: string): Promise<{ id: string; title: string }[]> {
  const q = said.replace(/^(?:the|my|our|that|a|an)\s+/i, '').replace(/\b(?:document|file|pdf|note|recording|photo|saved)\b/gi, ' ').trim() || said, want = words(q);
  if (!want.length) return [];
  const kinds = { document: /\b(?:document|pdf|file)\b/i, note: /\bnote\b/i, voice: /\brecording\b/i, photo: /\bphoto\b/i }, asked = (Object.entries(kinds).filter(([, r]) => r.test(said)).map(([k]) => k)) as ('document' | 'note' | 'voice' | 'photo')[];
  let hits = (await search(repo, q, { kinds: ['item', 'chunk'], ...(asked.length ? { itemKinds: asked.includes('document') ? ['document', 'photo'] : asked } : {}) })).filter((h) => h.coverage >= 0.6);
  if (!hits.length && asked.length) hits = (await search(repo, q, { kinds: ['item', 'chunk'] })).filter((h) => h.coverage >= 0.6);
  const items = await groupByItem(repo, hits), titled = items.filter((i) => { const have = words(i.item.title); return want.every((w) => have.some((h) => h.startsWith(w) || w.startsWith(h))); });
  return (titled.length ? titled : items).slice(0, titled.length ? 4 : 1).map((i) => ({ id: i.item.id, title: i.item.title }));
}

/** "250 rupees on lunch", "for lunch 250". Without a currency the usual one is taken, and then it is asked first. */
function expenseOf(said: string, today: string, currency: string, before: Pick<Expense, 'merchant' | 'category'>[]): { action: VoiceAction; sure: boolean } | { need: Pending } | null {
  const body = amountsInDigits(said).replace(/\b(?:rs\.?|rupees?) ?(?=\d)/gi, '₹').replace(/(\d) ?(?:rs\b\.?|rupees?\b)/gi, '$1 rupees');
  const money = findMoney(body)[0], bare = money ? null : /(?<![\d.,])(\d+(?:[.,]\d{1,2})?)(?![\d.,])/.exec(body);
  const amount = money?.amount ?? (bare ? Number(bare[1]!.replace(',', '.')) : 0), cur = money?.currency ?? currency;
  if (!(amount > 0)) return null;
  const w = findWhen(body.replace(money?.text ?? bare![0], ' '), new Date(`${today}T12:00:00`)), merchant = cleanTaskTitle(w.rest.replace(/^(?:\s*(?:on|for|at|to|of|the|an?|my)\b)+\s*/i, '').replace(/\s+(?:on|for|at|to|of)$/i, ''), []);
  if (!merchant) return money ? { need: { what: 'merchant', amount_minor: toMinor(amount, cur), currency: cur, spent_on: w.date && w.date <= today ? w.date : today } } : null;
  void expenseTopic(merchant, '', before);
  return { action: { action: 'record_expense', parameters: { merchant, amount_minor: toMinor(amount, cur), currency: cur, spent_on: w.date && w.date <= today ? w.date : today } }, sure: !!money };
}

// --- a language model, for wordings the rules do not know --------------------------------------------------------------------------

/** Begins like an order and not like a question. Questions go to the assistant, which has its own checks. */
const COMMAND = /^(?:please |could you |can you |i want you to |i'?d like (?:you )?to |let'?s )?(?:add|put|set|schedule|plan|book|save|store|write|jot|log|keep|mark|make|create|get|let me know|ping|nudge|alert|notify|tell me to|ask me to|move|shift|push|open|launch|bring)\b/i;
const MODEL_ACTIONS = ['create_task', 'create_reminder', 'save_note', 'complete_task', 'reschedule_task', 'answer', 'none'] as const;
const PROMPT = `Sort one spoken request into an action. Reply with JSON only.
- create_reminder: wants to be reminded. create_task: something to do. save_note: something to write down. complete_task: something is finished. reschedule_task: another day or time. answer: a question. none: anything else.
- "title": what it is about, in the person's own words, without the time. "when": the words that say when, copied exactly, or "".`;
async function askModel(s: string, llm: LLMProvider): Promise<{ action: string; title: string; when: string } | null> {
  try {
    const r = await llm.json([{ role: 'system', content: PROMPT }, { role: 'user', content: s }], { type: 'object', properties: { action: { type: 'string', enum: [...MODEL_ACTIONS] }, title: { type: 'string' }, when: { type: 'string' } }, required: ['action', 'title', 'when'], additionalProperties: false }, 120) as { action?: unknown; title?: unknown; when?: unknown } | null;
    if (!r || typeof r.action !== 'string' || typeof r.title !== 'string' || typeof r.when !== 'string') return null;
    // Only words that were really said count. A model that makes up a title or a time is not followed.
    const have = new Set(words(s)), said = (t: string) => words(t).every((w) => have.has(w));
    return said(r.title) && s.toLowerCase().includes(r.when.trim().toLowerCase()) ? { action: r.action, title: r.title, when: r.when } : null;
  } catch { return null; }
}
async function fromModel(g: { action: string; title: string; when: string }, now: Date, repo: Repo, lang: Language): Promise<Reading | null> {
  if (!(MODEL_ACTIONS as readonly string[]).includes(g.action) || g.action === 'none' || g.action === 'answer') return null;
  const w = findWhen(g.when, now), title = cleanTaskTitle(g.title), at = w.at ?? (w.date && w.time ? fromIso(w.date, w.time).getTime() : null);
  let raw: { action: string; parameters: Record<string, unknown> };
  if (g.action === 'save_note') raw = { action: 'save_note', parameters: { body: title } };
  else if (g.action === 'create_reminder' && at) raw = { action: 'create_reminder', parameters: { title, due_date: w.date, due_time: w.time, at } };
  else if (g.action === 'create_task' || g.action === 'create_reminder') raw = { action: 'create_task', parameters: { title, due_date: w.date, due_time: w.time } };
  else { const [t, more] = await matchTasks(repo, title); if (!t || more) return null; raw = g.action === 'complete_task' ? { action: 'complete_task', parameters: { id: t.id, title: t.title } } : { action: 'reschedule_task', parameters: { id: t.id, title: t.title, due_date: w.date, due_time: w.time } }; }
  const checked = checkAction(raw, now.getTime());
  return checked.ok ? { type: 'plan', plan: { actions: [checked.action], from: 'model', mention: true, lang } } : null;
}

/** "The second one", "the dentist". Null: neither, so it is taken as a new request. */
export function choose(raw: string, c: Choice): Plan | null {
  if (refuses(raw)) return null; // "Not the first one" names it as well
  const s = cleanHeard(raw).toLowerCase().replace(/(?<=\w) ones?\b/, ''), n = [/\b(?:first|1st|one|1)\b|पहला|पहली|మొదటి/, /\b(?:second|2nd|two|2)\b|दूसरा|दूसरी|రెండో|రెండవ/, /\b(?:third|3rd|three|3)\b|तीसरा|तीसरी|మూడో|మూడవ/, /\b(?:fourth|4th|four|4)\b|चौथा|चौथी|నాలుగో|నాలుగవ/].findIndex((r) => r.test(s));
  const want = words(s).filter((w) => !/^(?:one|first|second|third|fourth)$/.test(w)), byName = want.length ? c.options.filter((o) => want.every((w) => words(o.label).some((h) => h.startsWith(w) || w.startsWith(h)))) : [];
  if (byName.length === 1) return byName[0]!.plan;
  if (/\blast\b/.test(s)) return c.options.at(-1)!.plan;
  return n >= 0 ? c.options[n]?.plan ?? null : null;
}
export { ACTIONS, SCREENS };
