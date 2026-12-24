import { useRouter } from 'expo-router';
import { useState } from 'react';
import { addDays, isoDate, sayDate } from '@core/dates';
import { formatMoney, nextRenewal } from '@core/money';
import type { Subscription } from '@core/schema';
import { useNow, useQuery } from '@/lib/hooks';
import { Row, Screen, Section, T } from '@/ui/kit';
import { ItemRow, MonthGrid, TaskRow } from '@/ui/parts';

export default function CalendarScreen() {
  const router = useRouter(), now = useNow(), today = isoDate(now), [day, setDay] = useState(today), [month, setMonth] = useState(today.slice(0, 7));
  const from = addDays(`${month}-01`, -7), to = addDays(`${month}-01`, 45);
  const d = useQuery(async (r) => ({ tasks: await r.list('task', 'due_date BETWEEN ? AND ?', [from, to], 'ORDER BY due_time IS NULL, due_time'), subs: await r.list('subscription', 'active = 1') }), ['task', 'subscription'], [from, to]);
  const saved = useQuery((r) => r.list('item', "date(coalesce(occurred_at, created_at) / 1000, 'unixepoch', 'localtime') = ?", [day], 'ORDER BY created_at'), ['item'], [day]);
  const renewals = new Map<string, Subscription[]>();
  for (const s of d?.subs ?? []) for (let x = nextRenewal(s, from > today ? from : today); x && x <= to; x = nextRenewal(s, addDays(x, 1))) renewals.set(x, [...(renewals.get(x) ?? []), s]);
  const marks = new Map<string, 'due' | 'accent'>();
  for (const x of renewals.keys()) marks.set(x, 'accent');
  for (const t of d?.tasks ?? []) if (!t.done_at) marks.set(t.due_date!, t.due_date! < today ? 'due' : 'accent');
  const tasks = d?.tasks.filter((t) => t.due_date === day) ?? [], subs = renewals.get(day) ?? [];
  return (
    <Screen testID="calendar" title="Calendar">
      <MonthGrid month={month} onMonth={setMonth} selected={day} onSelect={(x) => { setDay(x); setMonth(x.slice(0, 7)); }} marks={marks} />
      <Section title={sayDate(day, today).replace(/^./, (c) => c.toUpperCase())}>
        {tasks.map((t, i) => <TaskRow key={t.id} task={t} first={!i} now={now} />)}
        {subs.map((s, i) => <Row key={s.id} first={!tasks.length && !i} title={`${s.name} renews`} detail={formatMoney(s.amount_minor, s.currency)} onPress={() => router.push(`/subscription/${s.id}`)} />)}
        {!tasks.length && !subs.length && <T tone="soft">Nothing planned.</T>}
      </Section>
      {!!saved?.length && <Section title="Saved that day">{saved.map((i, n) => <ItemRow key={i.id} item={i} first={!n} />)}</Section>}
    </Screen>
  );
}
