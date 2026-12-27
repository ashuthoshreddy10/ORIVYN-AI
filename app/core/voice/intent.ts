/**
 * Reads what was said into a plan. Fixed rules come first; they are quick, work without any model and are tested one by one.
 * Only the person's own words are read here. Text from saved documents never reaches this file, so a document cannot give orders.
 */
import type { LLMProvider } from '../ai';
import { detectIntent, detectStatement } from '../assistant';
import { fromIso, isoDate } from '../dates';
import { cleanTaskTitle, words } from '../extract';
import { isIndic, languageOf, type Language } from '../language';
import { expenseTopic, findMoney, toMinor } from '../money';
import type { Repo } from '../repo';
import type { Expense, Task } from '../schema';
import { groupByItem, search } from '../search';
import { word } from '../indic';
import { ACTIONS, checkAction, SCREENS, type ScreenName, type VoiceAction } from './actions';
import { type Phrase } from './phrases';
import { amountsInDigits, findWhen, sameHalf, spokenNumber, type When } from './when';

export interface Plan { actions: VoiceAction[]; from: 'rules' | 'model'; /** Asked for, not only mentioned. */ explicit: boolean; lang: Language }
/** Which of several was meant. The answer finishes the plan. */
export interface Choice { options: { label: string; plan: Plan }[]; lang: Language }
export type Reading =
  | { type: 'plan'; plan: Plan } | { type: 'choose'; choice: Choice } | { type: 'say'; key: Phrase; lang: Language; /** Ask what the reminder is about, or when. */ need?: Pending }
  | { type: 'yes' | 'no' | 'end' | 'thanks' | 'undo' | 'repeat' | 'help'; lang: Language };

/** What was just talked about, for "it", "that" and "the previous reminder". */
/** What an answer is still needed for. */
export type Pending = { what: 'title'; when: When } | { what: 'merchant'; amount_minor: number; currency: string; spent_on: string };
export interface Context { task: string | null; item: { id: string; title: string } | null; expense: string | null; pending: Pending | null; currency: string }
export const noContext = (currency = 'USD'): Context => ({ task: null, item: null, expense: null, pending: null, currency });

const SMALL: [Exclude<Reading['type'], 'plan' | 'choose' | 'say'>, RegExp, RegExp][] = [
  ['thanks', /^(?:ok(?:ay)?,? )?(?:thanks?(?: you)?|thank you)(?: (?:so|very) much| a lot)?(?:,? orivy)?$/i, word('धन्यवाद|शुक्रिया|थैंक यू|ధన్యవాదాలు|థాంక్స్|థ్యాంక్స్|థాంక్యూ')],
  ['repeat', /^(?:please )?(?:repeat(?: that| it)?|say (?:that|it) again|what did you say|come again|pardon)$/i, word('फिर से (?:बोलो|कहो|बताओ)|दोबारा (?:बोलो|बताओ)|మళ్ళీ (?:చెప్పు|చెప్పండి)|మళ్లీ (?:చెప్పు|చెప్పండి)')],
  ['help', /^(?:help(?: me)?|what can (?:you|i) (?:do|say)|what do you do)$/i, word('तुम क्या कर सकते हो|आप क्या कर सकते हैं|మీరు ఏం చేయగలరు|నువ్వు ఏం చేయగలవు')],
  ['undo', /^(?:please )?(?:undo(?: that| it| the last (?:one|thing))?|take (?:that|it) back|revert(?: that)?)$/i, word('वापस (?:करो|कर दो)|పూర్వస్థితికి')],
  ['end', /^(?:stop(?: orivy| it| talking)?|orivy,? stop|that'?s (?:all|it)|(?:good ?)?bye|be quiet|quiet|shut up|go away|nothing(?: else)?)$/i, word('बस|चुप|रुको|ఆపు|ఆగు|చాలు')],
  ['no', /^(?:no|nope|nah|no,? (?:thanks|thank you|don'?t|cancel)|don'?t|do not|cancel(?: (?:that|it|this))?|never ?mind|forget it|stop,? cancel)$/i, word('नहीं|मत करो|रद्द करो|रहने दो|వద్దు|కాదు|రద్దు చెయ్యి')],
  ['yes', /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|correct|right|go ahead|do it|please do|confirm(?:ed)?|yes,? (?:please|do it|go ahead|sure)|that'?s right|of course)$/i, word('हाँ|हां|जी हाँ|ठीक है|कर दो|అవును|సరే|చెయ్యి|చేయండి')],
];
/** Without the name it was called by, and without the noise around it. */
export const cleanHeard = (s: string): string => s.replace(/^\s*(?:hey|hi|okay|ok)?[\s,]*(?:orivy|orivi|orivee|oreevy|o'?rivy|orrivy|ory ?v(?:ee|y)|ori ?v(?:ee|y))\b[\s,.!?:-]*/i, '').replace(/^(?:um+|uh+|so|well|please|can you|could you|would you|will you)[,\s]+(?=\S)/i, '').replace(/^(?:please)[,\s]+/i, '').replace(/\s+/g, ' ').replace(/[\s.!]+$/g, '').trim();
export function smallTalk(raw: string): Exclude<Reading['type'], 'plan' | 'choose' | 'say'> | null {
  const s = cleanHeard(raw).replace(/[.!?।,]+$/, '').trim();
  if (isIndic(s)) return s.split(/\s+/).length <= 4 ? SMALL.find(([, , r]) => r.test(s))?.[0] ?? null : null;
  return SMALL.find(([, r]) => r.test(s))?.[0] ?? null;
}

const SCREEN_WORDS: [ScreenName, RegExp][] = [
  ['tasks', /^(?:my )?(?:tasks?|to-?dos?|task list|to-?do list)$/i], ['money', /^(?:my )?(?:money|expenses?|spending|subscriptions?|finances?)$/i], ['calendar', /^(?:my )?(?:calendar|agenda|schedule)$/i],
  ['memory', /^(?:my )?(?:memory|memories|library|notes|documents|everything)$/i], ['home', /^(?:home|today|the (?:home|start|main) (?:screen|page))$/i], ['assistant', /^(?:the )?(?:assistant|chat)$/i],
  ['voice', /^(?:the )?(?:voice|hey orivy|orivy)(?: settings)?$/i], ['settings', /^(?:the )?settings$/i], ['reminders', /^(?:my )?reminders$/i], ['review', /^(?:my )?(?:review|suggestions)$/i],
  ['scan', /^(?:the )?(?:scanner|document scanner|camera)$/i], ['week', /^(?:my )?(?:week|weekly review)$/i], ['search', /^(?:the )?search$/i], ['note', /^(?:a )?new note$/i],
];
const screenOf = (s: string): ScreenName | null => { const t = s.replace(/^(?:the )?/i, '').replace(/ (?:screen|page|tab)$/i, '').trim(); return SCREEN_WORDS.find(([, r]) => r.test(t) || r.test(s.trim()))?.[0] ?? null; };
const TASK_NOUN = '(?:the |my |a )?(?:tasks?|to-?dos?|reminders?)';
const strip = (s: string): string => s.replace(new RegExp(`^${TASK_NOUN}(?: (?:called|named|to|about|for|that says))? `, 'i'), '').replace(/^(?:the|my) /i, '').replace(/ (?:task|to-?do|reminder)$/i, '').replace(/[?.!,]+$/, '').trim();
const POINTS = /^(?:it|that|this|that one|this one|(?:the |my )?(?:last|previous|latest) (?:one|task|to-?do|reminder)|(?:that|this|the) (?:task|to-?do|reminder)|(?:the |my )?(?:task|reminder))$/i;

export interface ReadDeps { repo: Repo; now: Date; ctx: Context; llm?: LLMProvider | null }

/** Open tasks that fit the words, the best first, and only those that are clearly meant. */
export async function matchTasks(repo: Repo, said: string, done = false): Promise<Task[]> {
  const want = words(said);
  if (!want.length) return [];
  const like = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 3 && (a.startsWith(b) || b.startsWith(a)));
  const scored = (await repo.list('task', done ? '1=1' : 'done_at IS NULL', [], 'ORDER BY due_date IS NULL, due_date, created_at LIMIT 500')).map((t) => { const have = words(t.title); return { t, hit: want.filter((w) => have.some((h) => like(w, h))).length / want.length, back: have.filter((h) => want.some((w) => like(w, h))).length / Math.max(1, have.length) }; })
    .filter((x) => x.hit >= 0.6).sort((a, b) => b.hit - a.hit || b.back - a.back);
  const best = scored[0];
  return best ? scored.filter((x) => x.hit === best.hit && (best.back < 1 || x.back === 1)).map((x) => x.t).slice(0, 4) : [];
}

export async function read(raw: string, d: ReadDeps): Promise<Reading> {
  const { repo, now, ctx } = d, heard = cleanHeard(raw), today = isoDate(now), lang = languageOf(heard);
  const plan = (actions: VoiceAction[], explicit = true): Reading => ({ type: 'plan', plan: { actions, from: 'rules', explicit, lang } });
  const say = (key: Phrase): Reading => ({ type: 'say', key, lang });
  if (!heard) return say('unheard');
  const small = smallTalk(heard);
  if (small) return { type: small, lang };
  const s = heard.replace(/\?+$/, '').trim();

  // The answer to "What should I remind you about?"
  const open_ = ctx.pending, asks = /^(?:what|when|where|who|which|how|open|show|find)\b/i.test(s);
  if (open_?.what === 'merchant' && !asks) { const { amount_minor, currency, spent_on } = open_, merchant = cleanTaskTitle(s.replace(/^(?:it was |that was )?(?:on|for|at) /i, ''), []); if (merchant) return plan([{ action: 'record_expense', parameters: { merchant, amount_minor, currency, spent_on } }]); }
  if (open_?.what === 'title' && !asks) return create(cleanTaskTitle(s.replace(/^(?:to|about|that)\s+/i, '')), open_.when, true);

  /** Something with one of the tasks: the one just mentioned, or the one the words describe. */
  async function onTask(said: string, make: (t: Task) => VoiceAction, done = false): Promise<Reading> {
    let found: Task[];
    if (POINTS.test(said.trim())) { const t = ctx.task ? await repo.get('task', ctx.task) : null; found = t ? [t] : /last|previous|latest/i.test(said) ? await repo.list('task', 'done_at IS NULL', [], 'ORDER BY created_at DESC LIMIT 1') : []; } else found = await matchTasks(repo, strip(said), done);
    if (!found.length) return say('noTask');
    if (found.length === 1) return plan([make(found[0]!)]);
    return { type: 'choose', choice: { lang, options: found.map((t) => ({ label: t.title, plan: { actions: [make(t)], from: 'rules', explicit: true, lang } })) } };
  }
  function create(title: string, w: When, remind: boolean): Reading {
    if (title.length < 2) return { type: 'say', key: 'what', lang, need: { what: 'title', when: w } };
    const at = w.at ?? (w.date && w.time ? fromIso(w.date, w.time).getTime() : null);
    if (remind && at !== null) return at <= now.getTime() ? say('past') : plan([{ action: 'create_reminder', parameters: { title, due_date: w.date!, due_time: w.time!, at } }]);
    return plan([{ action: 'create_task', parameters: { title, due_date: w.date, due_time: w.time } }]);
  }

  if (/^(?:(?:please )?(?:stop|quit) listening|(?:turn|switch) (?:off|yourself off|hey orivy off|the microphone off|off (?:hey orivy|the microphone|voice))|disable (?:hey orivy|the wake word)|go to sleep)$/i.test(s) || /(?:सुनना बंद|వినడం ఆపు)/u.test(s)) return plan([{ action: 'stop_listening', parameters: {} }]);
  if (/^(?:start|begin|make) (?:a )?(?:new )?(?:voice )?recording|^record (?:this|a meeting|the meeting|a voice (?:note|memo)|audio)$|^start recording/i.test(s)) return plan([{ action: 'start_recording', parameters: {} }]);
  if (/\b(?:pay|transfer|wire|send)\b.*\b(?:rupees?|euros?|dollars?|pounds?|money|bill|rent|invoice|to my (?:bank|account)|upi)\b/i.test(s) && /^(?:please )?(?:pay|transfer|wire|send)\b/i.test(s) || /^(?:buy|sell) .*\b(?:shares?|stocks?|bitcoin|crypto)\b/i.test(s)) return plan([{ action: 'pay', parameters: {} }]);

  const timer = /^(?:set|start)(?: me)? (?:a |an )?(?:(.+?)[ -])?timer(?: for (.+))?$/i.exec(s);
  if (timer) {
    const m = /(\d+(?:[.,]\d)?|half an|an?|[a-z]+(?:[ -][a-z]+)?)[ -]?(seconds?|minutes?|mins?|hours?)/i.exec(timer[2] ?? timer[1] ?? ''), n = m ? (/^half/i.test(m[1]!) ? 0.5 : spokenNumber(m[1]!)) : NaN;
    if (n > 0) return plan([{ action: 'set_timer', parameters: { minutes: /^s/i.test(m![2]!) ? n / 60 : /^h/i.test(m![2]!) ? n * 60 : n } }]);
  }

  // --- reminders and tasks -------------------------------------------------------------------------------------------------
  const cancel = /^(?:cancel|remove|delete|turn off|clear) ((?:the |my |that |this )?(?:last |previous |latest )?reminder)(?: (?:for|to|about) (.+))?$/i.exec(s);
  if (cancel) return onTask(cancel[2] ?? cancel[1]!, (t) => ({ action: 'cancel_reminder', parameters: { id: t.id, title: t.title } }));
  const remind = /^(?:also |and |then )*(?:please )?(?:remind me|(?:set|add|create|make)(?: me)? (?:a |another )?(?:new )?reminder|don'?t let me forget|wake me)\b(.*)$/i.exec(s);
  if (remind) {
    const w = findWhen(remind[1]!, now);
    let title = w.rest.replace(/^[\s,]*(?:also\s+)?(?:(?:to|about|that|for|of)\b\s*)?/i, '').replace(/^(?:to|about)\s+/i, '');
    if (/^(?:that|it|this|again)?$/i.test(title)) title = '';
    // "Also remind me at 9": the thing just talked about.
    if (!title && ctx.task && (w.time || w.date)) { const t = await repo.get('task', ctx.task); if (t) return remindOn(t, w); }
    return create(title ? cleanTaskTitle(title) : '', w, true);
  }
  function remindOn(t: Task, w: When): Reading {
    const date = w.date && (w.time === null || t.due_date === null || findWhen(s, now).rest !== s) ? w.date : t.due_date ?? w.date ?? today, asked = w.time ?? t.due_time ?? '09:00';
    const onDue = t.due_date && t.due_date > today && !/\b(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(?:st|nd|rd|th)|in )\b/i.test(s) ? t.due_date : date;
    const time = onDue > today ? sameHalf(asked, w.guessed, null) : asked, at = w.at ?? fromIso(onDue, time).getTime();
    return at <= now.getTime() ? say('past') : plan([{ action: 'set_reminder', parameters: { id: t.id, title: t.title, at, due_date: t.due_date ? null : onDue, due_time: t.due_date ? null : time } }]);
  }
  const add = /^(?:also |and |then )*(?:(?:add|create|make|new)(?: me)? (?:a |an |another )?(?:new )?(?:task|to-?do)(?: (?:to|called|that says|for|saying))?[:,]?\s+(.+)|(?:add|put) (.+?) (?:to|on|in) (?:my |the )?(?:tasks?|to-?dos?|task list|to-?do list|list))$/i.exec(s);
  if (add) { const w = findWhen((add[1] ?? add[2])!, now); return create(cleanTaskTitle(w.rest), w, false); }
  const doneWith = /^(?:mark|set|check|tick) (.+?) (?:as )?(?:done|complete(?:d)?|finished|off)$|^(?:complete|finish|check off|tick off) (.+)$|^(?:i(?:'ve| have)?|i am|i'm) (?:just )?(?:finished|completed|done with|did) (.+)$/i.exec(s);
  if (doneWith) { const r = await onTask((doneWith[1] ?? doneWith[2] ?? doneWith[3])!, (t) => ({ action: 'complete_task', parameters: { id: t.id, title: t.title } })); if (r.type !== 'say' || !doneWith[3]) return r; }
  const remove = /^(?:delete|remove|erase|get rid of) (.+)$/i.exec(s);
  if (remove) {
    if (/^(?:the |my |that |this )?(?:last |previous )?expense$/i.test(remove[1]!) || (/^(?:it|that)$/i.test(remove[1]!) && ctx.expense)) {
      const e = ctx.expense ? await repo.get('expense', ctx.expense) : (await repo.list('expense', '1=1', [], 'ORDER BY created_at DESC LIMIT 1'))[0];
      return e ? plan([{ action: 'delete_expense', parameters: { id: e.id, title: e.merchant || 'Unnamed' } }]) : say('noItem');
    }
    return onTask(remove[1]!, (t) => ({ action: 'delete_task', parameters: { id: t.id, title: t.title } }));
  }
  const move = /^(?:also |and |no,? |actually,? )*(?:(?:move|reschedule|postpone|push|shift|change|make|snooze|delay)) (.+)$/i.exec(s);
  if (move) {
    const called = /^(.+?) to say (.+)$|^(?:rename )?(.+?) (?:to|into) ["“](.+)["”]$/i.exec(move[1]!);
    if (called) return onTask((called[1] ?? called[3])!, (t) => ({ action: 'rename_task', parameters: { id: t.id, title: t.title, to: cleanTaskTitle((called[2] ?? called[4])!, []) } }));
    const w = findWhen(move[1]!.replace(/^((?:it|that|this|the (?:task|reminder))|.+(?= to )) (?:to )?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/i, '$1 at $2'), now), who = w.rest.replace(/\s+(?:to|for|until|till|by|back|at|on)$/i, '').replace(/\s+(?:to|for|until|till|by|at|on)\s*$/i, '').trim() || 'it';
    if (w.date || w.time) return onTask(who, (t) => {
      const timeOnly = !!w.time && !!t.due_date && !new RegExp('\\b(?:today|tomorrow|tonight|next|week|month|(?:sun|mon|tues|wednes|thurs|fri|satur)day|\\d{1,2}(?:st|nd|rd|th)|january|february|march|april|may|june|july|august|september|october|november|december|in)\\b', 'i').test(move[1]!);
      return { action: 'reschedule_task', parameters: { id: t.id, title: t.title, due_date: timeOnly ? t.due_date! : w.date!, due_time: w.time && timeOnly ? sameHalf(w.time, w.guessed, t.due_time) : w.time } };
    });
  }
  // Only a time, after a task was talked about: the answer to "When should I remind you?"
  if (ctx.task && !isIndic(s)) { const w = findWhen(s, now); if ((w.date || w.time) && /^(?:(?:and|also|on|at|by|for|to|make it|actually|no|please)[\s,]*)*$/i.test(w.rest)) { const t = await repo.get('task', ctx.task); if (t) return remindOn(t, w); } }

  // --- notes and money ------------------------------------------------------------------------------------------------------
  const noted = /^(?:(?:take|make|write|save|add|create) (?:a |this |down a )?(?:new )?note(?: that| saying| to self)?|note(?: down)?(?: that)?|write (?:this )?down(?: that)?|remember(?: that)?)[:,]?\s+(.+)$/i.exec(s);
  if (noted && !/^(?:to|when|what|where|who|how)\b/i.test(noted[1]!)) return plan([{ action: 'save_note', parameters: { body: noted[1]!.replace(/^./, (c) => c.toUpperCase()) } }]);
  if (/^remember to /i.test(s)) { const w = findWhen(s.replace(/^remember to /i, ''), now); return create(cleanTaskTitle(w.rest), w, true); }
  const spent = /^(?:(?:also|and) )?(?:(?:add|record|log|save|note)(?: an?| the)?(?: new)? (?:expense|spending)(?: of| for|:)?|(?:i(?:'ve| have)? )?(?:just )?(?:spent|paid)|(?:add|record|log) (?=[\d₹$€£]))\s*(.+)$/i.exec(s);
  if (spent) {
    const e = expenseOf(spent[1]!, today, ctx.currency, await repo.list('expense', "category <> ''", [], 'ORDER BY created_at DESC LIMIT 500'));
    if (e && 'need' in e) return { type: 'say', key: 'onWhat', lang, need: e.need };
    if (e) return plan([e.action], e.sure);
  }

  // --- finding and opening ----------------------------------------------------------------------------------------------------
  const open = /^(?:open|show(?: me)?|go to|take me to|bring up|pull up|find|search for|look for|get(?: me)?|where is|where'?s)\s+(.+)$/i.exec(s);
  if (open) {
    const target = open[1]!, go = /^(?:open|show|go to|take me to|bring up|pull up)/i.test(s), screen = go && screenOf(target);
    if (screen) return plan([{ action: 'open_screen', parameters: { screen } }]);
    if (POINTS.test(target) && ctx.item) return plan([{ action: 'open_item', parameters: { id: ctx.item.id, title: ctx.item.title, route: `/item/${ctx.item.id}` } }]);
    if (POINTS.test(target) && ctx.task) { const t = await repo.get('task', ctx.task); if (t) return plan([{ action: 'open_item', parameters: { id: t.id, title: t.title, route: `/task/${t.id}` } }]); }
    if (!/\b(?:how much|overdue|due|tasks?|reminders?|spent|spending|subscriptions?)\b/i.test(target)) {
      const found = await findItems(repo, target);
      if (found.length) {
        const as = (i: { id: string; title: string }): Plan => ({ actions: [{ action: 'open_item', parameters: { id: i.id, title: i.title || 'Untitled', route: `/item/${i.id}` } }], from: 'rules', explicit: true, lang });
        return found.length === 1 ? { type: 'plan', plan: as(found[0]!) } : { type: 'choose', choice: { lang, options: found.map((i) => ({ label: i.title || 'Untitled', plan: as(i) })) } };
      }
      if (/^(?:open|find|search for|look for|pull up|bring up)/i.test(s)) return say('noItem');
    }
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
  if (/^(?:good morning|good evening|good afternoon|(?:give me |read |what(?:'s| is) )?(?:my |the |today'?s )?(?:daily |morning )?(?:briefing|brief)|brief me|what(?:'s| is) (?:my day like|on today|happening today|new today)|how(?:'s| is| does) my day(?: look(?:ing)?)?(?: like)?|what does my day look like)$/i.test(s) || word('सुप्रभात|శుభోదయం').test(s)) return plan([{ action: 'briefing', parameters: {} }]);
  if (/^(?:what|which|list|show|read)\b.*\breminders?\b/i.test(s) && !/\b(?:today|tomorrow|week|overdue)\b/i.test(s)) return plan([{ action: 'list_reminders', parameters: {} }]);

  // --- the assistant's own reading, also in Hindi and Telugu ---------------------------------------------------------------------
  const intent = detectIntent(s, today);
  if (intent.type === 'create') { const w = findWhen(s, now); return create(intent.payload.title, w.date || w.time ? w : { ...w, date: intent.payload.due_date, time: intent.payload.due_time }, true); }
  if (intent.type === 'search') {
    const said = detectStatement(s, today, await repo.list('expense', "category <> ''", [], 'ORDER BY created_at DESC LIMIT 500'));
    const w = findWhen(s, now), actions = said.flatMap((x): VoiceAction[] => x.type === 'task' ? [{ action: 'create_task', parameters: { title: x.payload.title, due_date: x.payload.due_date ?? w.date, due_time: x.payload.due_time ?? (said.length === 1 ? w.time : null) } }] : x.type === 'expense' && x.payload.currency ? [{ action: 'record_expense', parameters: { merchant: x.payload.merchant, amount_minor: x.payload.amount_minor, currency: x.payload.currency, spent_on: x.payload.spent_on ?? today } }] : []);
    if (actions.length) return plan(actions, false);
    const guess = d.llm && COMMAND.test(s) ? await askModel(s, d.llm) : null;
    if (guess) { const r = await fromModel(guess, now, repo, lang); if (r) return r; }
  }
  return plan([{ action: 'answer', parameters: { question: s.replace(/^./, (c) => c.toUpperCase()) } }]);
}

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
  return checked.ok ? { type: 'plan', plan: { actions: [checked.action], from: 'model', explicit: true, lang } } : null;
}

/** "The second one", "the dentist". Null: neither, so it is taken as a new request. */
export function choose(raw: string, c: Choice): Plan | null {
  const s = cleanHeard(raw).toLowerCase().replace(/(?<=\w) ones?\b/, ''), n = [/\b(?:first|1st|one|1)\b|पहला|पहली|మొదటి/, /\b(?:second|2nd|two|2)\b|दूसरा|दूसरी|రెండో|రెండవ/, /\b(?:third|3rd|three|3)\b|तीसरा|तीसरी|మూడో|మూడవ/, /\b(?:fourth|4th|four|4)\b|चौथा|चौथी|నాలుగో|నాలుగవ/].findIndex((r) => r.test(s));
  const want = words(s).filter((w) => !/^(?:one|first|second|third|fourth)$/.test(w)), byName = want.length ? c.options.filter((o) => want.every((w) => words(o.label).some((h) => h.startsWith(w) || w.startsWith(h)))) : [];
  if (byName.length === 1) return byName[0]!.plan;
  if (/\blast\b/.test(s)) return c.options.at(-1)!.plan;
  return n >= 0 ? c.options[n]?.plan ?? null : null;
}
export { ACTIONS, SCREENS };
