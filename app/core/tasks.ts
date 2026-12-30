import { addDays, addMonths, fromIso, isoDate, sayDate } from './dates';
import { derivedId } from './ids';
import { formatMoney, nextRenewal } from './money';
import type { Repo } from './repo';
import type { Recurrence, Subscription, Suggestion, Task } from './schema';

export const isOverdue = (t: Task, now: Date): boolean => {
  if (t.done_at || !t.due_date) return false;
  return t.due_time ? fromIso(t.due_date, t.due_time) < now : t.due_date < isoDate(now);
};

export function nextDue(date: string, r: Recurrence, today: string, day = Number(date.slice(8))): string {
  let d = date;
  do {
    if (r === 'daily') d = addDays(d, 1);
    else if (r === 'weekdays') do d = addDays(d, 1); while ([0, 6].includes(fromIso(d).getDay()));
    else if (r === 'weekly') d = addDays(d, 7);
    else d = addMonths(d, r === 'monthly' ? 1 : 12, day);
  } while (d < today); // catching up after a break yields one task, not a backlog
  return d;
}

/** Completing a repeating task keeps it in history and creates the next one. */
export async function completeTask(repo: Repo, id: string, now: Date = new Date()): Promise<void> {
  await repo.tx(async (tx) => {
    const t = await tx.get('task', id);
    if (!t || t.done_at) return;
    await tx.put('task', id, { done_at: now.getTime() });
    if (!t.recurrence || !t.due_date) return;
    const series = t.series_id ?? t.id, first = (await tx.get('task', series))?.due_date ?? t.due_date;
    const due = nextDue(t.due_date, t.recurrence, isoDate(now), Number(first.slice(8)));
    const shift = fromIso(due).getTime() - fromIso(t.due_date).getTime();
    await tx.put('task', await tx.freshId('task', series, due), {
      title: t.title, notes: t.notes, priority: t.priority, category: t.category, item_id: t.item_id, recurrence: t.recurrence,
      due_date: due, due_time: t.due_time, remind_at: t.remind_at ? t.remind_at + shift : null, done_at: null, series_id: series, created_at: now.getTime(),
    });
  });
}

export async function reopenTask(repo: Repo, id: string): Promise<void> {
  await repo.tx(async (tx) => {
    const t = await tx.get('task', id);
    if (!t?.done_at) return;
    if (t.recurrence && t.due_date) {
      const later = await tx.list('task', 'series_id = ? AND done_at IS NULL AND due_date > ? AND id <> ?', [t.series_id ?? t.id, t.due_date, t.id]);
      for (const n of later) await tx.remove('task', n.id);
    }
    await tx.put('task', id, { done_at: null });
  });
}

export interface Reminder {
  key: string; at: number; /** Worded for the moment it arrives. */ title: string; body: string; route: string;
  /** The same, worded for someone looking ahead at `now`. */ ahead: { title: string; detail: string };
}
/** The complete set of notifications that should be scheduled now. The app diffs this against the system's list. */
export function planReminders(tasks: Task[], subs: Subscription[], now: Date, limit = 60): Reminder[] {
  const today = isoDate(now), out: Reminder[] = [];
  for (const t of tasks) {
    if (t.remind_at && !t.done_at && t.remind_at > now.getTime()) {
      out.push({ key: `task:${t.id}`, at: t.remind_at, title: t.title, body: t.due_date ? `Due ${sayDate(t.due_date, isoDate(new Date(t.remind_at)))}${t.due_time ? ` at ${t.due_time}` : ''}` : 'Reminder', route: `/task/${t.id}`,
        ahead: { title: t.title, detail: t.due_date ? `Due ${sayDate(t.due_date, today)}${t.due_time ? ` at ${t.due_time}` : ''}` : '' } });
    }
  }
  for (const s of subs) {
    const renews = s.active && s.remind_days !== null ? nextRenewal(s, today) : null;
    if (!renews) continue;
    let at = fromIso(addDays(renews, -s.remind_days!), '09:00').getTime();
    let date = renews;
    if (at <= now.getTime()) { date = nextRenewal({ ...s, next_renewal: s.next_renewal }, addDays(renews, 1))!; at = fromIso(addDays(date, -s.remind_days!), '09:00').getTime(); }
    if (at > now.getTime()) out.push({ key: `sub:${s.id}:${date}`, at, title: `${s.name} renews ${sayDate(date, isoDate(new Date(at)))}`, body: formatMoney(s.amount_minor, s.currency), route: '/money',
      ahead: { title: s.name, detail: `Renews ${sayDate(date, today)}, ${formatMoney(s.amount_minor, s.currency)}` } });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, limit); // iOS keeps at most 64 pending notifications
}

/** Apply a suggestion the user approved. Nothing the AI finds reaches tasks or money any other way. */
export async function acceptSuggestion(repo: Repo, s: Suggestion, edits: Record<string, unknown> = {}, remindAt: number | null = null): Promise<string> {
  let id = '';
  await repo.tx(async (tx) => {
    const now = await tx.get('suggestion', s.id);
    id = tx.idsOf(derivedId('accepted', now?.id ?? s.id))[0]!; // the suggestion may have a sealed id by now
    if (now?.state === 'accepted') return; // what was made of it before the ids were sealed has another id
    const p = { ...s.payload, ...edits } as never;
    if (s.type === 'task') await tx.put('task', id, { notes: '', priority: 0, category: '', ...(p as object), item_id: s.item_id, remind_at: remindAt });
    else if (s.type === 'expense') {
      if (!(p as { currency: string | null }).currency) throw new Error('Choose a currency first.');
      await tx.put('expense', id, { note: '', ...(p as object), item_id: s.item_id });
    } else {
      if (!(p as { currency: string | null }).currency) throw new Error('Choose a currency first.');
      await tx.put('subscription', id, { active: true, remind_days: 2, ...(p as object), item_id: s.item_id });
    }
    await tx.put('suggestion', s.id, { state: 'accepted' });
  });
  return id;
}
export const dismissSuggestion = (repo: Repo, id: string) => repo.put('suggestion', id, { state: 'dismissed' });

/** Default reminder: 30 minutes before the due time, at the due time when that is sooner, or 9:00 on the day. */
export function defaultReminder(due: string | null, time: string | null, now: Date): number | null {
  if (!due) return null;
  const at = fromIso(due, time ?? '09:00').getTime(), early = time ? at - 30 * 60_000 : at;
  return early > now.getTime() ? early : at > now.getTime() ? at : null;
}

/** Suggestions with a deadline first, the soonest on top, then money, then tasks without a date. Otherwise the given order stays. */
export function urgentFirst(list: Suggestion[]): Suggestion[] {
  const rank = (s: Suggestion) => (s.type !== 'task' ? '~1' : s.payload.due_date ?? '~2');
  return [...list].sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
}
