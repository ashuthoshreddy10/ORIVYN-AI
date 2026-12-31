import { useRouter } from 'expo-router';
import { AudioLines, Check, ChevronLeft, ChevronRight, FileText, Image as ImageIcon, Link2, StickyNote, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { addDays, addMonths, findTime, fromIso, isoDate, sayDate } from '@core/dates';
import { formatMoney } from '@core/money';
import type { EntityType, Item, ItemKind, Suggestion, Task } from '@core/schema';
import { acceptSuggestion, completeTask, defaultReminder, dismissSuggestion, isOverdue, reopenTask } from '@core/tasks';
import { getRepo, useApp } from '@/lib/app';
import { askForNotifications } from '@/lib/notify';
import { radius, space, useTheme } from '@/lib/theme';
import { Button, Chips, Field, IconButton, Mark, Row, success, T, tap } from './kit';

export const KIND: Record<ItemKind, { icon: LucideIcon; name: string }> = {
  note: { icon: StickyNote, name: 'Note' }, voice: { icon: AudioLines, name: 'Recording' }, photo: { icon: ImageIcon, name: 'Photo' }, document: { icon: FileText, name: 'Document' }, link: { icon: Link2, name: 'Link' },
};
export const ENTITY: Record<EntityType, string> = { person: 'Person', org: 'Organisation', place: 'Place', topic: 'Topic' };
export const CATEGORY = ['invoice', 'receipt', 'contract', 'meeting', 'travel', 'health', 'education', 'work', 'finance', 'home', 'personal', 'reference', 'other'];
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const when = (ms: number) => sayDate(isoDate(new Date(ms)), isoDate(new Date()));
/** The time of day, written like the due times of tasks. */
export const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
export const clock = (ms: number) => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };

export function KindIcon({ kind }: { kind: ItemKind }) {
  const t = useTheme(), { icon: Icon } = KIND[kind] ?? KIND.note;
  return <View style={{ width: 40, height: 40, borderRadius: radius.s + 2, backgroundColor: t.sunk, alignItems: 'center', justifyContent: 'center' }}><Icon size={19} color={t.soft} strokeWidth={1.8} /></View>;
}

export function statusText(i: Item): string | null {
  if (i.status === 'failed') return i.error || 'Could not be read';
  if (i.status === 'processing') return 'Being read…';
  if (i.status === 'queued') return i.kind === 'voice' ? 'Waiting to be transcribed' : 'Waiting to be read';
  return null;
}
export function ItemRow({ item, first, detail }: { item: Item; first?: boolean; detail?: string }) {
  const router = useRouter(), status = statusText(item);
  return <Row first={first} left={<KindIcon kind={item.kind} />} title={item.title || 'Untitled'} label={`${KIND[item.kind]?.name ?? 'Item'}: ${item.title || 'Untitled'}`} onPress={() => router.push(`/item/${item.id}`)}
    detail={status ? <T as="small" tone={item.status === 'failed' ? 'bad' : 'soft'} numberOfLines={2}>{status}</T> : detail ?? [cap(when(item.occurred_at ?? item.created_at)), item.category ? cap(item.category) : KIND[item.kind]?.name].filter(Boolean).join(', ')} />;
}

export function TaskRow({ task, first, now = new Date() }: { task: Task; first?: boolean; now?: Date }) {
  const t = useTheme(), router = useRouter(), late = isOverdue(task, now), done = !!task.done_at;
  const due = task.due_date ? `${sayDate(task.due_date, isoDate(now))}${task.due_time ? `, ${task.due_time}` : ''}` : '';
  const toggle = async () => { if (done) { tap(); await reopenTask(getRepo(), task.id); } else { success(); await completeTask(getRepo(), task.id); } };
  return (
    <Row first={first} title={task.title} lines={2} tone={done ? 'faint' : 'ink'} onPress={() => router.push(`/task/${task.id}`)} label={`Task: ${task.title}${due ? `, due ${due}` : ''}${done ? ', done' : ''}`}
      detail={due || task.recurrence || task.category ? <T as="small" tone={late ? 'due' : 'soft'}>{[due && (late ? `Was due ${due}` : cap(due)), task.recurrence && `repeats ${task.recurrence === 'weekdays' ? 'on weekdays' : task.recurrence}`, task.category && (due || task.recurrence ? task.category : cap(task.category))].filter(Boolean).join(', ')}</T> : undefined}
      left={<Pressable accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={done ? `Reopen ${task.title}` : `Mark ${task.title} as done`} onPress={() => void toggle()} style={{ width: 44, height: 44, marginVertical: -9, marginRight: -space.m, justifyContent: 'center' }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 1.8, borderColor: done ? t.accent : late ? t.due : t.faint, backgroundColor: done ? t.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{done && <Check size={16} color={t.onAccent} strokeWidth={3} />}</View></Pressable>}
      right={task.priority > 0 && !done ? <T as="label" tone="due">{task.priority > 1 ? 'High' : 'Medium'}</T> : undefined} />
  );
}

const TITLE = { task: 'Add this task?', expense: 'Record this expense?', subscription: 'Track this subscription?' };
/** Nothing found by ORIVYN takes effect until one of these is accepted. */
export function SuggestionCard({ s, showSource = true }: { s: Suggestion; showSource?: boolean }) {
  const t = useTheme(), router = useRouter(), today = isoDate(new Date()), fallback = useApp((x) => x.settings.currency);
  const needsCurrency = s.type !== 'task' && !s.payload.currency;
  const main = s.type === 'task' ? s.payload.title : s.type === 'expense' ? s.payload.merchant : s.payload.name;
  const detail = s.type === 'task' ? (s.payload.due_date ? `Due ${sayDate(s.payload.due_date, today)}${s.payload.due_time ? ` at ${s.payload.due_time}` : ''}` : 'No date found')
    : `${needsCurrency ? (s.payload.amount_minor / 100).toFixed(2) : formatMoney(s.payload.amount_minor, s.payload.currency!)}${s.type === 'subscription' ? ` ${s.payload.period}` : s.payload.spent_on ? `, ${sayDate(s.payload.spent_on, today)}` : ''}`;
  const accept = async () => {
    const repo = getRepo();
    if (s.type === 'task') {
      const at = defaultReminder(s.payload.due_date, s.payload.due_time, new Date());
      if (at) await askForNotifications();
      await acceptSuggestion(repo, s, {}, at);
    } else await acceptSuggestion(repo, s, needsCurrency ? { currency: fallback } : {});
    success();
  };
  return (
    <View testID="suggestion" style={{ marginTop: space.m, padding: space.l, borderRadius: radius.l, backgroundColor: t.raised, borderWidth: 1, borderColor: t.line, gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Mark origin={s.origin === 'user' ? 'saved' : 'inferred'} /><T as="label" tone="soft">{TITLE[s.type]}</T></View>
      <T as="head">{main || 'Untitled'}</T>
      <T as="small" tone="soft">{detail}{needsCurrency ? `. The currency is not in the text; ${fallback} will be used.` : ''}</T>
      {showSource && !!s.quote && s.origin !== 'user' && <Pressable disabled={!s.item_id} accessibilityRole="link" onPress={() => router.push(`/item/${s.item_id}`)} style={{ paddingVertical: 10, marginVertical: -10 }}><T as="small" tone="faint" numberOfLines={3} style={{ borderLeftWidth: 2, borderColor: t.line, paddingLeft: 10, marginTop: 4 }}>{s.quote}</T></Pressable>}
      <View style={{ flexDirection: 'row', gap: space.s, marginTop: space.s }}>
        <Button title="Add" onPress={accept} style={{ flex: 1, minHeight: 44 }} />
        <Button title="Edit" kind="quiet" onPress={() => router.push(`/review/${s.id}`)} style={{ flex: 1, minHeight: 44 }} />
        <Button title="Dismiss" kind="quiet" onPress={async () => { tap(); await dismissSuggestion(getRepo(), s.id); }} style={{ flex: 1.15, minHeight: 44 }} />
      </View>
    </View>
  );
}

export function MonthGrid({ month, onMonth, selected, onSelect, marks }: { month: string; onMonth: (m: string) => void; selected: string | null; onSelect: (d: string) => void; marks?: Map<string, 'due' | 'accent'> }) {
  const t = useTheme(), first = fromIso(`${month}-01`), today = isoDate(new Date());
  const start = addDays(`${month}-01`, -((first.getDay() + 6) % 7)), days = Array.from({ length: 42 }, (_, i) => addDays(start, i)).filter((d, i) => i < 35 || (d.slice(0, 7) === month) || addDays(start, 35).slice(0, 7) === month);
  const move = (n: number) => onMonth(addMonths(`${month}-01`, n).slice(0, 7));
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <T as="head" style={{ flex: 1 }}>{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</T>
        <IconButton icon={ChevronLeft} label="Previous month" onPress={() => move(-1)} /><IconButton icon={ChevronRight} label="Next month" onPress={() => move(1)} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <View key={d} style={{ width: '14.28%', alignItems: 'center', paddingVertical: 4 }}><T as="label" tone="faint">{d}</T></View>)}
        {days.map((d) => {
          const on = d === selected, mark = marks?.get(d), outside = d.slice(0, 7) !== month;
          return (
            <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${fromIso(d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}${mark ? ', has entries' : ''}`} onPress={() => { tap(); onSelect(d); }} style={{ width: '14.28%', height: 46, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? t.accent : 'transparent', borderWidth: d === today && !on ? 1.4 : 0, borderColor: t.accent }}>
                <T as="small" tone={on ? 'onAccent' : outside ? 'faint' : 'ink'}>{Number(d.slice(8))}</T>
                {mark && <View style={{ position: 'absolute', bottom: 4, width: 5, height: 5, borderRadius: 3, backgroundColor: on ? t.onAccent : t[mark] }} />}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Common days in one tap, any other day in two. */
export function DateField({ label, value, onChange, optional = true, past = false }: { label: string; value: string | null; onChange: (d: string | null) => void; optional?: boolean; past?: boolean }) {
  const today = isoDate(new Date()), [open, setOpen] = useState(false), [month, setMonth] = useState((value ?? today).slice(0, 7));
  const quick = past ? [{ value: today, label: 'Today' }, { value: addDays(today, -1), label: 'Yesterday' }] : [{ value: today, label: 'Today' }, { value: addDays(today, 1), label: 'Tomorrow' }, { value: addDays(today, 7), label: 'In a week' }];
  const other = value !== null && !quick.some((q) => q.value === value);
  return (
    <View>
      <Chips label={label} value={open ? 'pick' : value ?? 'none'} options={[...(optional ? [{ value: 'none', label: 'None' }] : []), ...quick, { value: other && !open ? value : 'pick', label: other ? sayDate(value, today) : 'Pick a day' }]}
        onChange={(v) => { if (v === 'pick' || (other && v === value)) setOpen(!open); else { setOpen(false); onChange(v === 'none' ? null : v); } }} />
      {open && <View style={{ marginTop: space.s }}><MonthGrid month={month} onMonth={setMonth} selected={value} onSelect={(d) => { onChange(d); setOpen(false); }} /></View>}
    </View>
  );
}
export function TimeField({ label, value, onChange }: { label: string; value: string | null; onChange: (t: string | null) => void }) {
  const [text, setText] = useState(value ?? ''), parsed = findTime(text) ?? (/^\d{1,2}$/.test(text.trim()) && Number(text) < 24 ? `${text.trim().padStart(2, '0')}:00` : null);
  return <Field label={label} value={text} placeholder="Any time" hint={parsed && parsed !== text ? `Understood as ${parsed}` : undefined} error={text && !parsed ? 'Try 15:00 or 3pm.' : null}
    onChangeText={(v) => { setText(v); onChange(findTime(v) ?? (/^\d{1,2}$/.test(v.trim()) && Number(v) < 24 ? `${v.trim().padStart(2, '0')}:00` : null)); }} />;
}
export function AmountField({ label, minor, currency, onChange }: { label: string; minor: number; currency: string; onChange: (minor: number | null) => void }) {
  const places = currency === 'JPY' ? 0 : 2, [text, setText] = useState(minor ? (minor / 10 ** places).toFixed(places) : '');
  const parse = (v: string) => { const n = Number(v.replace(/\s/g, '').replace(',', '.')); return v.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 10 ** places) : null; };
  return <Field label={label} value={text} keyboardType="decimal-pad" placeholder="0.00" error={text && parse(text) === null ? 'Enter an amount like 12.50.' : null} onChangeText={(v) => { setText(v); onChange(parse(v)); }} />;
}
