import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import { briefing } from '@core/briefing';
import { addDays, fromIso, isoDate } from '@core/dates';
import type { Repo } from '@core/repo';
import { completeTask, planReminders, type Reminder } from '@core/tasks';
import type { Settings } from './app';
import { readEvents } from './calendar';

const { DATE } = Notifications.SchedulableTriggerInputTypes;
let ready = false;

export async function setupNotifications(): Promise<void> {
  if (ready) return;
  ready = true;
  Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }) });
  await Notifications.setNotificationChannelAsync('reminders', { name: 'Reminders', importance: AndroidImportance.HIGH, lockscreenVisibility: AndroidNotificationVisibility.PRIVATE });
  await Notifications.setNotificationChannelAsync('briefing', { name: 'Morning briefing', importance: AndroidImportance.DEFAULT, lockscreenVisibility: AndroidNotificationVisibility.PRIVATE });
  await Notifications.setNotificationCategoryAsync('task', [
    { identifier: 'done', buttonTitle: 'Done', options: { opensAppToForeground: false } },
    { identifier: 'snooze', buttonTitle: 'In 1 hour', options: { opensAppToForeground: false } },
  ]);
}
export const notificationsAllowed = async (): Promise<boolean> => (await Notifications.getPermissionsAsync()).granted;
export async function askForNotifications(): Promise<boolean> { await setupNotifications(); return (await notificationsAllowed()) || (await Notifications.requestPermissionsAsync()).granted; }

let last: Promise<void> = Promise.resolve();
/** Makes the system's list of scheduled notifications equal to what the records say it should be. */
export function refreshNotifications(repo: Repo, settings: Settings): Promise<void> {
  last = last.catch(() => undefined).then(() => refresh(repo, settings));
  return last;
}
async function refresh(repo: Repo, settings: Settings): Promise<void> {
  if (!(await notificationsAllowed())) return;
  await setupNotifications();
  const now = new Date();
  type Planned = Omit<Reminder, 'ahead'> & { channel: string; category: string | undefined };
  const want = new Map<string, Planned>(planReminders(await repo.list('task', 'remind_at > ? AND done_at IS NULL', [now.getTime()]), await repo.list('subscription', 'active = 1'), now)
    .map((r) => [`${r.key}@${r.at}#${r.title}#${r.body}`, { ...r, channel: 'reminders', category: r.key.startsWith('task:') ? 'task' : undefined }]));
  if (settings.morning) {
    // Written ahead of time from the records, so the lines are real even if the phone stays offline until then.
    const time = `${String(settings.hour).padStart(2, '0')}:00`;
    let day = isoDate(now);
    if (fromIso(day, time) <= now) day = addDays(day, 1);
    const at = fromIso(day, time), b = await briefing(repo, at, settings.name, await readEvents(day, day));
    want.set(`briefing@${at.getTime()}#${b.line}`, { key: 'briefing', at: at.getTime(), title: b.greeting, body: b.line, route: '/', channel: 'briefing', category: undefined });
  }
  if (settings.weekly) {
    let day = isoDate(now);
    while (fromIso(day).getDay() !== 0 || fromIso(day, '18:00') <= now) day = addDays(day, 1);
    const at = fromIso(day, '18:00').getTime();
    // Without numbers: they would be those of the last time the app was open, not of Sunday.
    want.set(`week@${at}`, { key: 'week', at, title: 'Your week', body: 'See what got done, what is late, and what comes next.', route: '/week', channel: 'briefing', category: undefined });
  }
  const have = await Notifications.getAllScheduledNotificationsAsync(), seen = new Set<string>();
  for (const n of have) if (want.has(n.identifier)) seen.add(n.identifier); else await Notifications.cancelScheduledNotificationAsync(n.identifier);
  for (const [identifier, r] of want) {
    if (seen.has(identifier)) continue;
    await Notifications.scheduleNotificationAsync({ identifier, content: { title: r.title, body: r.body, data: { route: r.route, key: r.key }, categoryIdentifier: r.category }, trigger: { type: DATE, date: r.at, channelId: r.channel } });
  }
}

/** Buttons on a reminder, and taps that open the app. */
export async function handleResponse(repo: Repo, r: Notifications.NotificationResponse, open: (route: string) => void): Promise<void> {
  const data = r.notification.request.content.data as { route?: string; key?: string; resume?: boolean } | undefined, task = data?.key?.startsWith('task:') ? data.key.slice(5) : null;
  if (task && r.actionIdentifier === 'done') await completeTask(repo, task);
  else if (task && r.actionIdentifier === 'snooze') await repo.put('task', task, { remind_at: Date.now() + 3_600_000 });
  else if (data?.route) open(data.route);
  await Notifications.dismissNotificationAsync(r.notification.request.identifier).catch(() => undefined);
}
