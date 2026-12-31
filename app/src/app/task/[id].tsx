import * as Calendar from 'expo-calendar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarPlus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { addDays, fromIso, isoDate } from '@core/dates';
import { TASK_TOPICS, type Recurrence, type Task } from '@core/schema';
import { completeTask, defaultReminder, reopenTask } from '@core/tasks';
import { getRepo } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { askForNotifications } from '@/lib/notify';
import { space } from '@/lib/theme';
import { Button, Chips, confirm, Field, IconButton, Notice, problem, Screen, Section, success, T } from '@/ui/kit';
import { cap, DateField, ItemRow, TimeField, when } from '@/ui/parts';
import native from '@native';

export default function TaskScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), task = useQuery((r) => r.get('task', id), ['task'], [id]);
  if (task === undefined) return <Screen title=""><View /></Screen>;
  if (!task) return <Screen title="Not here any more"><T tone="soft">This task was deleted.</T></Screen>;
  return <TaskForm key={task.id} task={task} />;
}

type Remind = 'none' | 'auto' | 'before' | 'eve';
function TaskForm({ task }: { task: Task }) {
  const router = useRouter(), now = new Date(), [f, setF] = useState(task), edit = (p: Partial<Task>) => setF({ ...f, ...p });
  const [remind, setRemind] = useState<Remind | 'custom'>(() => (task.remind_at === null ? 'none' : task.remind_at === defaultReminder(task.due_date, task.due_time, new Date(0)) ? 'auto' : 'custom'));
  const source = useQuery((r) => (task.item_id ? r.get('item', task.item_id) : Promise.resolve(null)), ['item'], [task.item_id]);
  const history = useQuery((r) => r.list('task', 'series_id = ?1 AND done_at IS NOT NULL AND id <> ?2', [task.series_id ?? task.id, task.id], 'ORDER BY done_at DESC LIMIT 10'), ['task'], [task.series_id, task.id]);
  const at = (kind: Remind | 'custom'): number | null => {
    if (kind === 'custom') return task.remind_at;
    if (kind === 'none' || !f.due_date) return null;
    if (kind === 'before') return fromIso(f.due_date, f.due_time ?? '09:00').getTime() - 2 * 3_600_000;
    if (kind === 'eve') return fromIso(addDays(f.due_date, -1), '18:00').getTime();
    return defaultReminder(f.due_date, f.due_time, new Date(0));
  };
  const remindAt = at(remind), past = remindAt !== null && remindAt <= now.getTime();
  const save = async () => {
    if (remindAt && !past) await askForNotifications();
    await getRepo().put('task', task.id, { title: f.title.trim(), notes: f.notes, priority: f.priority, category: f.category ?? '', due_date: f.due_date, due_time: f.due_date ? f.due_time : null, recurrence: f.due_date ? f.recurrence : null, remind_at: past ? null : remindAt });
    success(); router.back();
  };
  const toCalendar = async () => {
    if (!f.due_date) return;
    const start = fromIso(f.due_date, f.due_time ?? '00:00');
    try {
      // Android opens the calendar app; iOS shows its own form inside this app and asks once, for adding only.
      if (Platform.OS === 'ios' && !(await Calendar.requestCalendarPermissions(true)).granted) return void Linking.openSettings();
      await Calendar.getDefaultCalendarSync().addEventWithForm({ title: f.title, startDate: start, endDate: f.due_time ? new Date(start.getTime() + 1_800_000) : start, allDay: !f.due_time, notes: f.notes });
    } catch (e) { problem(e, 'The calendar did not open'); }
  };
  return (
    <Screen testID="task" title="Task" keyboard right={<>
      {f.due_date && <IconButton icon={CalendarPlus} label="Add to the phone's calendar" onPress={() => void toCalendar()} />}
      <IconButton icon={Trash2} label="Delete task" onPress={() => void confirm('Delete this task?', 'It is removed for good, together with its reminder.', 'Delete').then(async (y) => { if (y) { router.back(); await getRepo().remove('task', task.id); } })} /></>}
      footer={<View style={{ flexDirection: 'row', gap: space.m }}><Button kind="quiet" title={task.done_at ? 'Reopen' : 'Mark as done'} onPress={async () => { if (task.done_at) await reopenTask(getRepo(), task.id); else await completeTask(getRepo(), task.id); success(); router.back(); }} style={{ flex: 1 }} /><Button title="Save" disabled={!f.title.trim()} onPress={save} style={{ flex: 1 }} /></View>}>
      {task.done_at && <Notice>{`Done ${when(task.done_at)}.`}</Notice>}
      <Field label="What needs doing" value={f.title} onChangeText={(title) => edit({ title })} maxLength={200} multiline style={{ minHeight: 50 }} />
      <DateField label="Due" value={f.due_date} onChange={(due_date) => edit({ due_date })} />
      {f.due_date && (
        <>
          <TimeField label="Time" value={f.due_time} onChange={(due_time) => edit({ due_time })} />
          <Chips label="Remind me" value={remind} onChange={setRemind} options={[{ value: 'none' as const, label: 'No reminder' }, { value: 'auto' as const, label: f.due_time ? '30 minutes before' : 'At 9:00 that day' }, { value: 'before' as const, label: '2 hours before' }, { value: 'eve' as const, label: 'The evening before' }, ...(task.remind_at && remind === 'custom' ? [{ value: 'custom' as const, label: new Date(task.remind_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }] : [])]} />
          {past && <T as="small" tone="due" style={{ marginTop: 6 }}>That moment has passed, so no reminder will be sent.</T>}
          {remindAt !== null && !past && !native.canScheduleExactAlarms() && <T as="small" tone="faint" style={{ marginTop: 6 }}>Android may deliver this up to an hour late. Allow exact alarms in Settings to be on the minute.</T>}
          <Chips label="Repeat" value={f.recurrence ?? 'never'} onChange={(v) => edit({ recurrence: v === 'never' ? null : (v as Recurrence) })} options={[{ value: 'never', label: 'Never' }, { value: 'daily', label: 'Daily' }, { value: 'weekdays', label: 'Weekdays' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }]} />
        </>
      )}
      <Chips label="Priority" value={f.priority} onChange={(priority) => edit({ priority })} options={[{ value: 0, label: 'Normal' }, { value: 1, label: 'Medium' }, { value: 2, label: 'High' }]} />
      <Chips label="Topic" value={f.category ?? ''} onChange={(category) => edit({ category: category === f.category ? '' : category })} options={TASK_TOPICS.map((c) => ({ value: c, label: cap(c) }))} />
      <Field label="Notes" value={f.notes ?? ''} onChangeText={(notes) => edit({ notes })} multiline />
      {source && <Section title="Comes from"><ItemRow item={source} first /></Section>}
      {!!history?.length && <Section title="History">{history.map((h) => <T key={h.id} as="small" tone="soft" style={{ marginTop: 6 }}>{`Done ${isoDate(new Date(h.done_at!))}${h.due_date ? `, was due ${h.due_date}` : ''}`}</T>)}</Section>}
    </Screen>
  );
}
