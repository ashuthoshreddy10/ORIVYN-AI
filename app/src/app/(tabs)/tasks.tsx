import { useRouter } from 'expo-router';
import { Bell, CalendarDays, Plus, Wallet } from 'lucide-react-native';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { addDays, findDates, isoDate, sayDate } from '@core/dates';
import { cleanTaskTitle } from '@core/extract';
import { TASK_TOPICS, type Task } from '@core/schema';
import { defaultReminder, isOverdue } from '@core/tasks';
import { getRepo } from '@/lib/app';
import { useNow, useQuery } from '@/lib/hooks';
import { askForNotifications } from '@/lib/notify';
import { radius, space, useTheme } from '@/lib/theme';
import { Chips, Empty, IconButton, Screen, Section, success, T, typeface } from '@/ui/kit';
import { cap, TaskRow } from '@/ui/parts';

export default function Tasks() {
  const router = useRouter(), now = useNow(), today = isoDate(now), [view, setView] = useState<'open' | 'done'>('open'), [topic, setTopic] = useState('all');
  const openAll = useQuery((r) => r.list('task', 'done_at IS NULL', [], 'ORDER BY due_date IS NULL, due_date, due_time IS NULL, due_time, priority DESC, created_at'), ['task']);
  const doneAll = useQuery((r) => r.list('task', 'done_at IS NOT NULL', [], 'ORDER BY done_at DESC LIMIT 200'), ['task']);
  const topics = TASK_TOPICS.filter((c) => openAll?.some((x) => x.category === c) || doneAll?.some((x) => x.category === c)), only = topics.includes(topic) ? topic : null;
  const open = openAll?.filter((x) => !only || x.category === only), done = doneAll?.filter((x) => !only || x.category === only);
  const late = (x: Task) => isOverdue(x, now), week = addDays(today, 7);
  const groups: [string, Task[]][] = open ? [
    ['Overdue', open.filter(late)], ['Today', open.filter((x) => x.due_date === today && !late(x))], ['Next 7 days', open.filter((x) => x.due_date && x.due_date > today && x.due_date <= week)],
    ['Later', open.filter((x) => x.due_date && x.due_date > week)], ['Any time', open.filter((x) => !x.due_date)],
  ] : [];
  return (
    <Screen testID="tasks" title="Tasks" large back={false} keyboard right={<><IconButton icon={Bell} label="Reminders" onPress={() => router.push('/reminders')} /><IconButton icon={Wallet} label="Expenses and subscriptions" onPress={() => router.push('/money')} /><IconButton icon={CalendarDays} label="Calendar" onPress={() => router.push('/calendar')} /></>}>
      <QuickAdd topic={only ?? ''} />
      <View style={{ marginTop: space.l }}><Chips value={view} onChange={setView} options={[{ value: 'open', label: 'Open' }, { value: 'done', label: 'Done' }]} /></View>
      {topics.length > 0 && <View style={{ marginTop: space.s, marginRight: -space.l - 4 }}><Chips wrap={false} value={only ?? 'all'} onChange={setTopic} options={[{ value: 'all', label: 'Any topic' }, ...topics.map((c) => ({ value: c, label: cap(c) }))]} /></View>}
      {view === 'open' ? (
        <>
          {groups.filter(([, x]) => x.length).map(([title, x], i) => <Section key={title} title={title} gap={i > 0 || true}>{x.map((task, j) => <TaskRow key={task.id} task={task} first={!j} now={now} />)}</Section>)}
          {open && !open.length && only && <Empty title={`Nothing to do for ${only}`} text="Other topics may still have open tasks." />}
          {open && !open.length && !only && <Empty title="Nothing to do" text="Type a task above, or save a note: promises you write down show up as suggestions." />}
        </>
      ) : (
        <>
          {done?.map((x, i) => <TaskRow key={x.id} task={x} first={!i} now={now} />)}
          {done && !done.length && <Empty title="No finished tasks yet" text="Tasks you complete are kept here as a history." />}
        </>
      )}
    </Screen>
  );
}

/** "Call Ana tomorrow at 3pm" becomes a task with a date, a time and a reminder. The reading is shown before it is saved. */
function QuickAdd({ topic }: { topic: string }) {
  const t = useTheme(), [text, setText] = useState(''), now = new Date(), today = isoDate(now), d = findDates(text, today)[0], title = d ? cleanTaskTitle(text) : text.trim();
  const add = async () => {
    if (!title) return;
    const remind_at = defaultReminder(d?.date ?? null, d?.time ?? null, now);
    await getRepo().put('task', null, { title: title.charAt(0).toUpperCase() + title.slice(1), notes: '', priority: 0, category: topic, due_date: d?.date ?? null, due_time: d?.time ?? null, remind_at });
    setText(''); success();
    if (remind_at) await askForNotifications();
  };
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.raised, borderWidth: 1, borderColor: t.line, borderRadius: radius.m, paddingLeft: 14 }}>
        <TextInput testID="quick-task" accessibilityLabel="New task" value={text} onChangeText={setText} onSubmitEditing={() => void add()} submitBehavior="submit" returnKeyType="done" placeholder="Call Ana tomorrow at 3pm" placeholderTextColor={t.faint} selectionColor={t.accent} style={[typeface.body, { flex: 1, minHeight: 50, color: t.ink }]} />
        <IconButton icon={Plus} label="Add task" tone="accent" disabled={!title} onPress={() => void add()} />
      </View>
      {d && <T as="small" tone="accent" accessibilityLiveRegion="polite">{`${title}, ${sayDate(d.date, today)}${d.time ? ` at ${d.time}` : ''}`}</T>}
    </View>
  );
}
