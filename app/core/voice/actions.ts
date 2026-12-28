/**
 * Everything Orivy may do, and nothing else can be done by voice. Each action names the exact fields it takes, how much care it needs,
 * and whether it can be undone. A plan, also one a language model has made, is checked against this list before anything happens.
 */
import { isIsoDate } from '../dates';
import { CURRENCIES } from '../money';

/** A reads. B changes something that can be undone. C deletes, or leaves the app. D would move money, and is never done. */
export type Risk = 'A' | 'B' | 'C' | 'D';
type Field = 'text' | 'date' | 'time' | 'moment' | 'id' | 'amount' | 'currency' | 'screen' | 'number' | 'phone' | 'minutes' | 'route' | 'days';
interface Spec { risk: Risk; /** Shows or says saved things, so it waits while the phone is locked. */ personal: boolean; undo: boolean; about: string; fields: Record<string, { type: Field; optional?: boolean }> }

const text = { type: 'text' } as const, maybe = <T extends Field>(type: T) => ({ type, optional: true }) as const;
export const ACTIONS = {
  answer: { risk: 'A', personal: true, undo: false, about: 'Answer a question from what was saved', fields: { question: text } },
  briefing: { risk: 'A', personal: true, undo: false, about: 'Say what matters today', fields: {} },
  open_screen: { risk: 'A', personal: true, undo: false, about: 'Open a part of the app', fields: { screen: { type: 'screen' } } },
  open_item: { risk: 'A', personal: true, undo: false, about: 'Open a saved item', fields: { id: { type: 'id' }, title: text, route: { type: 'route' } } },
  list_reminders: { risk: 'A', personal: true, undo: false, about: 'Say which reminders are set', fields: {} },
  compare: { risk: 'A', personal: true, undo: false, about: 'Compare two saved items', fields: { a: { type: 'id' }, b: { type: 'id' }, titles: text } },
  create_task: { risk: 'B', personal: false, undo: true, about: 'Add a task', fields: { title: text, due_date: maybe('date'), due_time: maybe('time') } },
  create_reminder: { risk: 'B', personal: false, undo: true, about: 'Add a task that reminds', fields: { title: text, due_date: { type: 'date' }, due_time: { type: 'time' }, at: { type: 'moment' } } },
  set_reminder: { risk: 'B', personal: true, undo: true, about: 'Set or move the reminder of a task', fields: { id: { type: 'id' }, title: text, at: { type: 'moment' }, due_date: maybe('date'), due_time: maybe('time') } },
  cancel_reminder: { risk: 'B', personal: true, undo: true, about: 'Take the reminder off a task', fields: { id: { type: 'id' }, title: text } },
  renewal_reminder: { risk: 'B', personal: true, undo: true, about: 'Set how many days before it renews a subscription is reminded of, or take that reminder off', fields: { id: { type: 'id' }, title: text, days: maybe('days') } },
  reschedule_task: { risk: 'B', personal: true, undo: true, about: 'Move a task to another day or time', fields: { id: { type: 'id' }, title: text, due_date: { type: 'date' }, due_time: maybe('time') } },
  rename_task: { risk: 'B', personal: true, undo: true, about: 'Change what a task says', fields: { id: { type: 'id' }, title: text, to: text } },
  complete_task: { risk: 'B', personal: true, undo: true, about: 'Mark a task as done', fields: { id: { type: 'id' }, title: text } },
  save_note: { risk: 'B', personal: false, undo: true, about: 'Save a note', fields: { body: text } },
  record_expense: { risk: 'B', personal: false, undo: true, about: 'Record an expense', fields: { merchant: text, amount_minor: { type: 'amount' }, currency: { type: 'currency' }, spent_on: { type: 'date' } } },
  set_timer: { risk: 'B', personal: false, undo: false, about: "Start a timer in the phone's clock", fields: { minutes: { type: 'minutes' } } },
  start_recording: { risk: 'B', personal: true, undo: false, about: 'Open the recorder and start', fields: {} },
  stop_listening: { risk: 'B', personal: false, undo: false, about: 'Turn off Hey Orivy', fields: {} },
  delete_task: { risk: 'C', personal: true, undo: true, about: 'Delete a task', fields: { id: { type: 'id' }, title: text } },
  delete_expense: { risk: 'C', personal: true, undo: true, about: 'Delete an expense', fields: { id: { type: 'id' }, title: text } },
  dial: { risk: 'C', personal: true, undo: false, about: 'Open the dialler with a number. The person presses call', fields: { phone: { type: 'phone' } } },
  write_message: { risk: 'C', personal: true, undo: false, about: 'Open the messages app with a text. The person presses send', fields: { body: text } },
  share_item: { risk: 'C', personal: true, undo: false, about: 'Open the share sheet for a saved item. The person picks who gets it', fields: { id: { type: 'id' }, title: text } },
  pay: { risk: 'D', personal: true, undo: false, about: 'Move money. Never done', fields: {} },
} as const satisfies Record<string, Spec>;
export type ActionName = keyof typeof ACTIONS;
export const specOf = (a: ActionName): Spec => ACTIONS[a];

type ValueOf<F extends Field> = F extends 'amount' | 'moment' | 'number' | 'minutes' | 'days' ? number : string;
type FieldsOf<A extends ActionName> = (typeof ACTIONS)[A]['fields'];
type Params<A extends ActionName> = { [K in keyof FieldsOf<A>]: FieldsOf<A>[K] extends { type: infer T extends Field; optional: true } ? ValueOf<T> | null : FieldsOf<A>[K] extends { type: infer T extends Field } ? ValueOf<T> : never };
export type VoiceAction = { [A in ActionName]: { action: A; parameters: Params<A> } }[ActionName];
export type ActionOf<A extends ActionName> = Extract<VoiceAction, { action: A }>;

export const SCREENS = { home: '/', memory: '/memory', tasks: '/tasks', assistant: '/assistant', money: '/money', calendar: '/calendar', week: '/week', search: '/search', scan: '/scan', note: '/note', review: '/review', reminders: '/reminders', settings: '/settings', voice: '/settings/voice' } as const;
export type ScreenName = keyof typeof SCREENS;

const CHECK: Record<Field, (v: unknown) => boolean> = {
  text: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 4000,
  date: isIsoDate, time: (v) => typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v),
  moment: (v) => typeof v === 'number' && Number.isInteger(v) && v > 1_600_000_000_000 && v < 7_300_000_000_000,
  id: (v) => typeof v === 'string' && /^[\w-]{8,64}$/.test(v),
  amount: (v) => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 1e13,
  currency: (v) => typeof v === 'string' && CURRENCIES.includes(v), screen: (v) => typeof v === 'string' && Object.hasOwn(SCREENS, v),
  number: (v) => typeof v === 'number' && Number.isFinite(v), minutes: (v) => typeof v === 'number' && v > 0 && v <= 1440,
  phone: (v) => typeof v === 'string' && /^\+?\d{3,15}$/.test(v), route: (v) => typeof v === 'string' && /^\/[a-z]+\/[\w-]+$/.test(v), days: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 90,
};
/** The action exactly as described above, or the reason why not. Fields nobody asked for are refused, not dropped. */
export function checkAction(raw: unknown, now = Date.now()): { ok: true; action: VoiceAction } | { ok: false; why: string } {
  const r = raw as { action?: unknown; parameters?: Record<string, unknown> } | null;
  if (!r || typeof r.action !== 'string' || !Object.hasOwn(ACTIONS, r.action)) return { ok: false, why: 'unknown action' };
  const spec = specOf(r.action as ActionName), given = r.parameters ?? {}, out: Record<string, unknown> = {};
  for (const k of Object.keys(given)) if (!Object.hasOwn(spec.fields, k)) return { ok: false, why: `unknown field ${k}` };
  for (const [k, f] of Object.entries(spec.fields)) {
    const v = given[k] ?? null;
    if (v === null) { if (!f.optional) return { ok: false, why: `missing ${k}` }; out[k] = null; continue; }
    if (!CHECK[f.type](v)) return { ok: false, why: `bad ${k}` };
    if (f.type === 'moment' && (v as number) <= now) return { ok: false, why: `${k} has passed` };
    out[k] = v;
  }
  return { ok: true, action: { action: r.action, parameters: out } as VoiceAction };
}
