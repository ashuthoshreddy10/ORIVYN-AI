import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { addDays, isoDate, sayDate } from '@core/dates';
import { formatMoney } from '@core/money';
import { reviewWeek, sayClash, settlePromise, writeWeek } from '@core/week';
import { chatModel, getRepo, timed, useApp } from '@/lib/app';
import { useEvents } from '@/lib/calendar';
import { useNow, useQuery } from '@/lib/hooks';
import { space } from '@/lib/theme';
import { Rich } from '@/ui/conversation';
import { Button, IconButton, Notice, problem, Row, Screen, Section, T } from '@/ui/kit';
import { ItemRow, SuggestionCard, TaskRow } from '@/ui/parts';
import { CalendarClock, Check } from 'lucide-react-native';

const count = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
export default function WeekScreen() {
  const router = useRouter(), now = useNow(), today = isoDate(now), events = useEvents(today, addDays(today, 7), now), [settled, setSettled] = useState(0);
  const w = useQuery((r) => reviewWeek(r, now, events), ['task', 'item', 'expense', 'suggestion', 'subscription', 'mention', 'chunk'], [today, now.getHours(), events, settled]);
  const [text, setText] = useState<Awaited<ReturnType<typeof writeWeek>> | 'none'>(null);
  useApp((s) => `${s.online}${s.status?.llm.available}${s.models.length}${s.settings.mode}`);
  const model = chatModel();
  if (!w) return <Screen title="Your week"><View /></Screen>;
  const write = async () => { try { setText((await timed('Sum up the week', () => writeWeek(w, getRepo(), model!))) ?? 'none'); } catch (e) { problem(e, 'The summary could not be written'); } };
  const money = (x: [string, number][]) => x.map(([c, v]) => formatMoney(v, c)).join(' + ');
  const nothing = !w.done.length && !w.saved.length && !w.ahead.length && !w.late.length && !w.theirs.length && !w.waiting.length;
  return (
    <Screen testID="week" title="Your week">
      <T as="lead" tone="soft">{nothing ? 'Nothing was saved or done in the last 7 days.' : `In the last 7 days you finished ${count(w.done.length, 'task')} and saved ${count(w.saved.length, 'item')}.${w.spent.length ? ` You recorded ${money(w.spent)} of expenses${w.before.length ? `, after ${money(w.before)} the week before` : ''}.` : ''}`}</T>
      {w.clashes.map((c, i) => <Notice key={i} tone="due" icon={CalendarClock} action={c.tasks[0] ? 'Open the task' : undefined} onAction={c.tasks[0] ? () => router.push(`/task/${c.tasks[0]}`) : undefined}>{sayClash(c, today)}</Notice>)}
      {model && w.saved.length >= 3 && (text === null ? <Button title="Sum up what I saved" kind="quiet" onPress={write} style={{ marginTop: space.l, alignSelf: 'flex-start' }} />
        : <Section title="What it was about">{text === 'none' ? <T tone="soft">There was too little to sum up, or the text did not match what you saved, so it is not shown.</T> : <Rich text={text.content} citations={text.citations} />}{text !== 'none' && <T as="label" tone="faint" style={{ marginTop: space.s }}>Written by {model.label} from the items it links to</T>}</Section>)}
      {w.late.length > 0 && <Section title="Late">{w.late.slice(0, 8).map((x, i) => <TaskRow key={x.id} task={x} first={!i} now={now} />)}</Section>}
      {w.waiting.length > 0 && <Section title="You said you would">{w.waiting.slice(0, 5).map((s) => <SuggestionCard key={s.id} s={s} />)}</Section>}
      {w.theirs.length > 0 && <Section title="Others said they would">{w.theirs.slice(0, 8).map((p, i) => (
        <Row key={p.id} first={!i} title={`${p.who}: ${p.what}`} lines={3} detail={[p.due && `${p.due < today ? 'Was due' : 'By'} ${sayDate(p.due, today)}`, `from “${p.item.title || 'Untitled'}”`].filter(Boolean).join(', ')} onPress={() => router.push(`/item/${p.item.id}`)}
          right={<IconButton icon={Check} label={`Done: ${p.who}, ${p.what}`} tone="soft" onPress={() => void settlePromise(getRepo(), p.id).then(() => setSettled((n) => n + 1))} />} />))}</Section>}
      {w.ahead.length > 0 && <Section title="Next 7 days" action="Calendar" onAction={() => router.push('/calendar')}>{w.ahead.slice(0, 8).map((x, i) => <TaskRow key={x.id} task={x} first={!i} now={now} />)}</Section>}
      {w.renewals.length > 0 && <Section title="Renewing">{w.renewals.map(({ sub, date }, i) => <Row key={sub.id} first={!i} title={sub.name} detail={sayDate(date, today)} right={<T as="strong">{formatMoney(sub.amount_minor, sub.currency)}</T>} onPress={() => router.push(`/subscription/${sub.id}`)} />)}</Section>}
      {w.done.length > 0 && <Section title="Done">{w.done.slice(0, 8).map((x, i) => <TaskRow key={x.id} task={x} first={!i} now={now} />)}</Section>}
      {w.people.length > 0 && <Section title="People">{w.people.map((p, i) => <Row key={p.id} first={!i} title={p.name} detail={`In ${count(p.n, 'item')}`} onPress={() => router.push(`/entity/${p.id}`)} />)}</Section>}
      {w.saved.length > 0 && <Section title="Saved" action="All" onAction={() => router.push('/memory')}>{w.saved.slice(0, 5).map((x, i) => <ItemRow key={x.id} item={x} first={!i} />)}</Section>}
    </Screen>
  );
}
