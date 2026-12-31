import { useRouter } from 'expo-router';
import { X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { TextInput, View } from 'react-native';
import { findRange, isoDate, sayDate } from '@core/dates';
import { formatMoney } from '@core/money';
import type { Expense, ItemKind, Subscription, Task } from '@core/schema';
import { findEntities, groupByItem, queryTerms, search, type EntityHit, type ItemResult } from '@core/search';
import { embedder, getRepo, timed, trouble, useApp } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { runsLlama } from '@/lib/models';
import { radius, space, useTheme } from '@/lib/theme';
import { Chips, Empty, IconButton, Row, Screen, Section, T, typeface } from '@/ui/kit';
import { cap, CATEGORY, DateField, ENTITY, KIND, KindIcon, TaskRow } from '@/ui/parts';

interface Results { query: string; people: EntityHit[]; items: ItemResult[]; tasks: Task[]; expenses: Expense[]; subs: Subscription[]; questions: { id: string; conversation_id: string; content: string }[] }
type Kind = 'all' | ItemKind | 'task' | 'money';
const TIMES = [{ value: 'any', label: 'Any time' }, { value: 'this week', label: 'This week' }, { value: 'this month', label: 'This month' }, { value: 'last month', label: 'Last month' }, { value: 'this year', label: 'This year' }, { value: 'pick', label: 'Pick days' }];

export default function Search() {
  const t = useTheme(), router = useRouter(), [text, setText] = useState(''), [kind, setKind] = useState<Kind>('all'), [time, setTime] = useState('any'), [res, setRes] = useState<Results | null>(null);
  const [topic, setTopic] = useState('all'), [from, setFrom] = useState<string | null>(null), [to, setTo] = useState<string | null>(null);
  const used = useQuery((r) => r.db.all<{ category: string }>("SELECT category FROM item WHERE deleted = 0 AND category <> '' UNION SELECT category FROM task WHERE deleted = 0 AND category <> ''"), ['item', 'task']), topics = CATEGORY.filter((c) => used?.some((u) => u.category === c));
  const meaning = useApp((s) => (s.settings.mode === 'auto' && s.online && !!s.status?.embed.available) || s.models.includes('embed')), today = isoDate(new Date());
  useEffect(() => {
    const query = text.trim();
    let live = true;
    const timer = setTimeout(() => void look().catch((e) => trouble('search', e)), 180);
    const look = async () => {
      if (query.length < 2) { if (live) setRes(null); return; }
      const repo = getRepo(), itemKind = kind in KIND ? [kind as ItemKind] : undefined, range = time === 'any' ? null : time !== 'pick' ? findRange(time, today) : from || to ? { from: from ?? '1900-01-01', to: to ?? '2200-12-31', label: '' } : null;
      const category = topic === 'all' ? undefined : topic, hits = await timed('Search', () => search(repo, query, { itemKinds: itemKind, range, category, kinds: ['item', 'chunk', 'task', 'expense', 'subscription', 'message'] }, embedder()));
      const rows = async <K extends 'task' | 'expense' | 'subscription' | 'message'>(k: K) => (await Promise.all(hits.filter((h) => h.kind === k).slice(0, 12).map((h) => repo.get(k, h.id)))).filter((x) => x !== null);
      const wantItems = kind !== 'task' && kind !== 'money', all = kind === 'all';
      const next: Results = { query, people: all && !range && !category ? await findEntities(repo, query, 4) : [], items: wantItems ? (await groupByItem(repo, hits)).slice(0, 30) : [], tasks: all || kind === 'task' ? await rows('task') : [], expenses: all || kind === 'money' ? await rows('expense') : [], subs: all || kind === 'money' ? await rows('subscription') : [], questions: all && !category ? (await rows('message')).slice(0, 4) : [] };
      if (live) setRes(next);
    };
    return () => { live = false; clearTimeout(timer); };
  }, [text, kind, time, topic, from, to, today]);
  const none = res && !res.people.length && !res.items.length && !res.tasks.length && !res.expenses.length && !res.subs.length && !res.questions.length;
  return (
    <Screen testID="search" title="Search" keyboard>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: t.raised, borderWidth: 1, borderColor: t.line, borderRadius: radius.m, paddingLeft: 14 }}>
        <TextInput testID="search-box" accessibilityLabel="Search" autoFocus value={text} onChangeText={setText} placeholder="A word, a name, or an idea" placeholderTextColor={t.faint} selectionColor={t.accent} returnKeyType="search" autoCorrect={false} style={[typeface.body, { flex: 1, minHeight: 50, color: t.ink }]} />
        {text ? <IconButton icon={X} label="Clear" tone="soft" size={19} onPress={() => setText('')} /> : null}
      </View>
      <View style={{ gap: space.s, marginTop: space.m, marginRight: -space.l - 4 }}>
        <Chips wrap={false} value={kind} onChange={setKind} options={[{ value: 'all' as Kind, label: 'Everything' }, ...(Object.keys(KIND) as ItemKind[]).map((k) => ({ value: k as Kind, label: `${KIND[k].name}s` })), { value: 'task' as Kind, label: 'Tasks' }, { value: 'money' as Kind, label: 'Money' }]} />
        <Chips wrap={false} value={time} onChange={setTime} options={TIMES} />
        {topics.length > 0 && <Chips wrap={false} value={topic} onChange={setTopic} options={[{ value: 'all', label: 'Any topic' }, ...topics.map((c) => ({ value: c, label: cap(c) }))]} />}
      </View>
      {time === 'pick' && <View><DateField past label="From" value={from} onChange={setFrom} /><DateField past label="Until" value={to} onChange={setTo} /></View>}
      {!res && <T tone="faint" style={{ marginTop: space.xl }}>{meaning ? 'Searches words and meaning, so “rental agreement” also finds a lease.' : `Searches the words in everything you saved. To search by meaning, connect a hub${runsLlama ? ' or install the small search model in Settings' : ''}.`}</T>}
      {none && <Empty title="No matches" text={time !== 'any' || kind !== 'all' || topic !== 'all' ? 'Try without the filters.' : 'Nothing you saved mentions this. Try another word.'} />}
      {!!res?.people.length && <Section title="People and places">{res.people.map((e, i) => <Row key={e.id} testID="entity-hit" first={!i} title={e.name} detail={`${ENTITY[e.type]}, in ${e.n} ${e.n === 1 ? 'item' : 'items'}`} onPress={() => router.push(`/entity/${e.id}`)} />)}</Section>}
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
