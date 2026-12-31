import { useRouter } from 'expo-router';
import { BellOff, ChevronDown, ChevronUp } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AppState, Linking, View } from 'react-native';
import { addDays, fromIso, isoDate, sayDate } from '@core/dates';
import type { Task } from '@core/schema';
import { planReminders, type Reminder } from '@core/tasks';
import { getRepo, useApp } from '@/lib/app';
import { useNow, useQuery } from '@/lib/hooks';
import { askForNotifications, notificationsAllowed } from '@/lib/notify';
import { space, useTheme } from '@/lib/theme';
import { Button, Empty, Notice, Row, Screen, Section, success, T } from '@/ui/kit';
import { hhmm, TaskRow } from '@/ui/parts';

/** Everything this phone will send, from the same plan the system is given (lib/notify.ts). */
export default function Reminders() {
  const router = useRouter(), now = useNow(), today = isoDate(now), settings = useApp((s) => s.settings), [allowed, setAllowed] = useState(true);
  const d = useQuery(async (r) => ({
    plan: planReminders(await r.list('task', 'remind_at IS NOT NULL AND done_at IS NULL'), await r.list('subscription', 'active = 1'), now, 500),
    missed: await r.list('task', 'done_at IS NULL AND remind_at BETWEEN ? AND ?', [now.getTime() - 7 * 86_400_000, now.getTime()], 'ORDER BY remind_at DESC'),
  }), ['task', 'subscription'], [today, now.getHours(), now.getMinutes()]);
  useEffect(() => {
    const look = () => void notificationsAllowed().then(setAllowed);
    look();
    const sub = AppState.addEventListener('change', (x) => { if (x === 'active') look(); });
    return () => sub.remove();
  }, []);
  const days = new Map<string, Reminder[]>();
  for (const r of d?.plan ?? []) { const day = isoDate(new Date(r.at)); days.set(day, [...(days.get(day) ?? []), r]); }
  return (
    <Screen testID="reminders" title="Reminders">
      {!allowed && <Notice tone="due" action="Turn on notifications" onAction={() => void askForNotifications().then((ok) => { setAllowed(ok); if (!ok) void Linking.openSettings(); })}>Notifications are off, so none of these will reach you.</Notice>}
      {[...days].map(([day, list]) => <Section key={day} title={sayDate(day, today).replace(/^./, (c) => c.toUpperCase())}>{list.map((r, i) => <Entry key={r.key} r={r} first={!i} now={now} />)}</Section>)}
      {d && !d.plan.length && <Empty title="No reminders ahead" text="Give a task a date, or a subscription a renewal day, and its reminder shows up here." action="Go to tasks" onAction={() => router.push('/tasks')} />}
      {!!d?.missed.length && <Section title="Reminded, still open">{d.missed.map((t, i) => <TaskRow key={t.id} task={t} first={!i} now={now} />)}</Section>}
      <Section title="Morning briefing" action="Change" onAction={() => router.push('/settings/briefing')}><T as="small" tone="soft">{settings.morning ? `Every morning at ${settings.hour}:00.` : 'Off.'}</T></Section>
    </Screen>
  );
}

function Entry({ r, first, now }: { r: Reminder; first: boolean; now: Date }) {
  const t = useTheme(), router = useRouter(), [open, setOpen] = useState(false), [kind, id] = r.key.split(':') as ['task' | 'sub', string], Icon = open ? ChevronUp : ChevronDown;
  const move = async (remind_at: number | null) => { await getRepo().put('task', id, { remind_at } as Partial<Task>); success(); setOpen(false); };
  const morning = fromIso(addDays(isoDate(now), 1), '09:00').getTime();
  return (
    <View>
      <Row first={first} testID="reminder" title={r.ahead.title} lines={2} label={`${hhmm(r.at)}: ${r.ahead.title}. ${r.ahead.detail}`} detail={[hhmm(r.at), r.ahead.detail].filter(Boolean).join('. ')} right={<Icon size={19} color={t.faint} />} onPress={() => setOpen(!open)} />
      {open && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, paddingBottom: space.m }}>
          {kind === 'task' && <Button title="In an hour" kind="quiet" onPress={() => move(Date.now() + 3_600_000)} style={{ minHeight: 42 }} />}
          {kind === 'task' && <Button title="Tomorrow at 9:00" kind="quiet" onPress={() => move(morning)} style={{ minHeight: 42 }} />}
          <Button title="Turn off" icon={BellOff} kind="quiet" onPress={() => (kind === 'task' ? move(null) : getRepo().put('subscription', id, { remind_days: null }).then(success))} style={{ minHeight: 42 }} />
          <Button title={kind === 'task' ? 'Open task' : 'Open subscription'} kind="plain" onPress={() => router.push(kind === 'task' ? `/task/${id}` : `/subscription/${id}`)} style={{ minHeight: 42 }} />
        </View>
      )}
    </View>
  );
}
