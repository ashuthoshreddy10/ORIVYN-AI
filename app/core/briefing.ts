import { addDays, isoDate, sayDate } from './dates';
import { eventsOn, type CalendarEvent } from './events';
import { formatMoney, nextRenewal } from './money';
import type { Repo } from './repo';
import type { Item, Subscription, Suggestion, Task } from './schema';
import { findEntities, search } from './search';
import { isOverdue, planReminders, urgentFirst, type Reminder } from './tasks';

export interface Briefing {
  greeting: string; line: string;
  today: Task[]; overdue: Task[]; upcoming: Task[]; renewals: { sub: Subscription; date: string }[]; review: Suggestion[]; recent: Item[]; opened: Item[]; failed: Item[];
  /** The next reminder within a day. */ reminder: Reminder | null; /** Open, without a date, and either important or old. */ waiting: Task[]; /** In the phone's calendar today and not over yet. */ events: CalendarEvent[]; /** Saved items that belong to what is coming up. */ helpful: { item: Item; task: Task }[];
}

/** For each task that is coming up, the saved item that fits it: where it came from, what mentions the same person or place, or what uses its words. */
export async function helpfulFor(repo: Repo, tasks: Task[], limit = 3): Promise<{ item: Item; task: Task }[]> {
  const out: { item: Item; task: Task }[] = [];
  for (const task of tasks.slice(0, 6)) {
    if (out.length === limit) break;
    let id = task.item_id;
    if (!id || !(await repo.get('item', id))) {
      const names = (await findEntities(repo, task.title)).filter((e) => (e.type === 'person' || e.type === 'org' || e.type === 'place') && ` ${task.title.toLowerCase()} `.includes(` ${e.name.toLowerCase()} `));
      id = names.length ? (await repo.list('item', 'id IN (SELECT item_id FROM mention WHERE entity_id = ? AND deleted = 0)', [names[0]!.id], 'ORDER BY created_at DESC LIMIT 1'))[0]?.id ?? null : null;
      id ??= (await search(repo, task.title, { kinds: ['item', 'chunk'] })).find((h) => h.coverage >= 0.75)?.item_id ?? null;
    }
    const item = id && !out.some((o) => o.item.id === id) ? await repo.get('item', id) : null;
    if (item) out.push({ item, task });
  }
  return out;
}

/** Counted from the user's records by code, so it cannot mention something that is not there. */
export async function briefing(repo: Repo, now: Date, name = '', calendar: CalendarEvent[] = []): Promise<Briefing> {
  const today = isoDate(now), h = now.getHours();
  const open = await repo.list('task', 'done_at IS NULL AND due_date IS NOT NULL AND due_date <= ?', [addDays(today, 7)], 'ORDER BY due_date, due_time IS NULL, due_time, priority DESC');
  const overdue = open.filter((t) => t.due_date! < today), dueToday = open.filter((t) => t.due_date === today), upcoming = open.filter((t) => t.due_date! > today);
  const renewals = (await repo.list('subscription', 'active = 1')).map((sub) => ({ sub, date: nextRenewal(sub, today) })).filter((r): r is { sub: Subscription; date: string } => !!r.date && r.date <= addDays(today, 7)).sort((a, b) => a.date.localeCompare(b.date));
  const review = urgentFirst(await repo.list('suggestion', "state = 'pending' AND item_id IS NOT NULL", [], 'ORDER BY created_at DESC'));
  const recent = await repo.list('item', '1=1', [], 'ORDER BY created_at DESC LIMIT 5');
  const seen = new Set(recent.map((i) => i.id)), opened = (await repo.list('item', "kind IN ('document','photo') AND id IN (SELECT item_id FROM opened)", [], 'ORDER BY (SELECT at FROM opened WHERE item_id = item.id) DESC LIMIT 8')).filter((i) => !seen.has(i.id)).slice(0, 4);
  const failed = await repo.list('item', "status = 'failed'", [], 'ORDER BY created_at DESC LIMIT 3');

  const reminder = planReminders(await repo.list('task', 'remind_at > ? AND done_at IS NULL', [now.getTime()]), await repo.list('subscription', 'active = 1'), now, 1).find((r) => r.at < now.getTime() + 86_400_000) ?? null;
  const waiting = await repo.list('task', 'done_at IS NULL AND due_date IS NULL AND (priority > 0 OR created_at < ?)', [now.getTime() - 14 * 86_400_000], 'ORDER BY priority DESC, created_at LIMIT 3');
  const helpful = await helpfulFor(repo, [...dueToday, ...overdue, ...upcoming]);

  const events = eventsOn(calendar, today).filter((e) => e.allDay || e.end > now.getTime() || e.start >= now.getTime());
  const parts: string[] = [], n = (c: number, w: string) => `${c === 1 ? 'one' : c} ${w}${c === 1 ? '' : 's'}`;
  if (events.length) parts.push(`${n(events.length, 'event')} in your calendar`);
  if (dueToday.length) parts.push(`${n(dueToday.length, 'task')} due today`);
  if (overdue.length) parts.push(`${n(overdue.length, 'task')} overdue`);
  if (review.length) parts.push(`${n(review.length, 'suggestion')} to review`);
  let line = parts.length ? `You have ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.` : recent.length ? 'Nothing is due today.' : 'Save something and ORIVYN will start remembering.';
  const next = upcoming[0];
  if (!dueToday.length && next) line += ` Next up: ${next.title}, ${sayDate(next.due_date!, today)}.`;
  if (renewals[0]) line += ` ${renewals[0].sub.name} renews ${sayDate(renewals[0].date, today)} for ${formatMoney(renewals[0].sub.amount_minor, renewals[0].sub.currency)}.`;
  const hello = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return { greeting: name ? `${hello}, ${name}` : hello, line, today: dueToday, overdue, upcoming, renewals, review, recent, opened, failed, reminder, waiting, helpful, events };
}
export { isOverdue };
