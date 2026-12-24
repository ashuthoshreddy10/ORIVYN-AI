import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import { findRange, isoDate, sayDate } from '@core/dates';
import { formatMoney } from '@core/money';
import type { Expense, ItemKind, Subscription, Task } from '@core/schema';
import { groupByItem, queryTerms, search, type ItemResult } from '@core/search';
import { embedder, getRepo, useApp } from '@/lib/app';
import { radius, space, useTheme } from '@/lib/theme';
import { Chips, Empty, IconButton, Row, Screen, Section, T, typeface } from '@/ui/kit';
import { KIND, KindIcon, TaskRow } from '@/ui/parts';

interface Results { query: string; items: ItemResult[]; tasks: Task[]; expenses: Expense[]; subs: Subscription[]; questions: { id: string; conversation_id: string; content: string }[] }
type Kind = 'all' | ItemKind | 'task' | 'money';
const TIMES = [{ value: 'any', label: 'Any time' }, { value: 'this week', label: 'This week' }, { value: 'this month', label: 'This month' }, { value: 'last month', label: 'Last month' }, { value: 'this year', label: 'This year' }];

export default function Search() {
  const t = useTheme(), router = useRouter(), [text, setText] = useState(''), [kind, setKind] = useState<Kind>('all'), [time, setTime] = useState('any'), [res, setRes] = useState<Results | null>(null);
  const meaning = useApp((s) => (s.settings.mode === 'auto' && s.online && !!s.status?.embed.available) || s.models.includes('embed')), today = isoDate(new Date());
  useEffect(() => {
    const query = text.trim();
    let live = true;
    const timer = setTimeout(async () => {
      if (query.length < 2) { if (live) setRes(null); return; }
      const repo = getRepo(), itemKind = kind in KIND ? [kind as ItemKind] : undefined, range = time === 'any' ? null : findRange(time, today);
      const hits = await search(repo, query, { itemKinds: itemKind, range, kinds: ['item', 'chunk', 'task', 'expense', 'subscription', 'message'] }, embedder());
      const rows = async <K extends 'task' | 'expense' | 'subscription' | 'message'>(k: K) => (await Promise.all(hits.filter((h) => h.kind === k).slice(0, 12).map((h) => repo.get(k, h.id)))).filter((x) => x !== null);
      const wantItems = kind !== 'task' && kind !== 'money', all = kind === 'all';
      const next: Results = { query, items: wantItems ? (await groupByItem(repo, hits)).slice(0, 30) : [], tasks: all || kind === 'task' ? await rows('task') : [], expenses: all || kind === 'money' ? await rows('expense') : [], subs: all || kind === 'money' ? await rows('subscription') : [], questions: all && time === 'any' ? (await rows('message')).slice(0, 4) : [] };
      if (live) setRes(next);
    }, 180);
    return () => { live = false; clearTimeout(timer); };
  }, [text, kind, time, today]);
  const none = res && !res.items.length && !res.tasks.length && !res.expenses.length && !res.subs.length && !res.questions.length;
  return (
    <Screen testID="search" title="Search" keyboard>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.raised, borderWidth: 1, borderColor: t.line, borderRadius: radius.m, paddingLeft: 14 }}>
        <TextInput testID="search-box" accessibilityLabel="Search" autoFocus value={text} onChangeText={setText} placeholder="A word, a name, or an idea" placeholderTextColor={t.faint} selectionColor={t.accent} returnKeyType="search" autoCorrect={false} style={[typeface.body, { flex: 1, minHeight: 50, color: t.ink }]} />
        {text ? <IconButton icon={X} label="Clear" tone="soft" size={19} onPress={() => setText('')} /> : null}
      </View>
      <View style={{ gap: space.s, marginTop: space.m, marginRight: -space.l - 4 }}>
        <Chips wrap={false} value={kind} onChange={setKind} options={[{ value: 'all' as Kind, label: 'Everything' }, ...(Object.keys(KIND) as ItemKind[]).map((k) => ({ value: k as Kind, label: `${KIND[k].name}s` })), { value: 'task' as Kind, label: 'Tasks' }, { value: 'money' as Kind, label: 'Money' }]} />
        <Chips wrap={false} value={time} onChange={setTime} options={TIMES} />
      </View>
      {!res && <T tone="faint" style={{ marginTop: space.xl }}>{meaning ? 'Searches words and meaning, so “rental agreement” also finds a lease.' : 'Searches the words in everything you saved. To search by meaning, connect a hub or install the small search model in Settings.'}</T>}
      {none && <Empty title="No matches" text={time !== 'any' || kind !== 'all' ? 'Try without the filters.' : 'Nothing you saved mentions this. Try another word.'} />}
      {!!res?.items.length && <Section title="Saved items">{res.items.map((r, i) => (
        <Row key={r.item.id} testID="hit" first={!i} left={<KindIcon kind={r.item.kind} />} title={r.item.title || 'Untitled'} onPress={() => router.push(`/item/${r.item.id}${r.chunk ? `?chunk=${r.chunk.id}` : ''}`)}
          detail={r.chunk ? <T as="small" tone="soft" numberOfLines={2}><Snippet text={r.chunk.text} query={res.query} /></T> : sayDate(isoDate(new Date(r.item.created_at)), today)} />))}</Section>}
      {!!res?.tasks.length && <Section title="Tasks">{res.tasks.map((x, i) => <TaskRow key={x.id} task={x} first={!i} />)}</Section>}
      {!!(res && res.expenses.length + res.subs.length) && <Section title="Money">
        {res.expenses.map((e, i) => <Row key={e.id} first={!i} title={e.merchant} detail={e.spent_on ? sayDate(e.spent_on, today) : 'Expense'} right={<T as="strong">{formatMoney(e.amount_minor, e.currency)}</T>} onPress={() => router.push(`/expense/${e.id}`)} />)}
        {res.subs.map((s) => <Row key={s.id} title={s.name} detail="Subscription" right={<T as="strong">{formatMoney(s.amount_minor, s.currency)}</T>} onPress={() => router.push(`/subscription/${s.id}`)} />)}</Section>}
      {!!res?.questions.length && <Section title="Asked before">{res.questions.map((q, i) => <Row key={q.id} first={!i} title={q.content} lines={2} onPress={() => router.push(`/chat/${q.conversation_id}`)} />)}</Section>}
    </Screen>
  );
}
/** The part of the passage that contains the search words, with those words in bold. */
function Snippet({ text, query }: { text: string; query: string }) {
  const terms = queryTerms(query), flat = text.replace(/\s+/g, ' '), low = flat.toLowerCase();
  const at = Math.min(...terms.map((w) => low.indexOf(w)).filter((i) => i >= 0), Infinity), from = Number.isFinite(at) && at > 50 ? flat.lastIndexOf(' ', at - 30) + 1 : 0, part = (from ? '…' : '') + flat.slice(from, from + 170);
  if (!terms.length) return part;
  const re = new RegExp(`(${terms.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return part.split(re).map((p, i) => (i % 2 ? <T key={i} as="small" style={{ fontFamily: typeface.head.fontFamily }}>{p}</T> : p));
}
