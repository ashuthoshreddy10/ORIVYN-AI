import { useRouter } from 'expo-router';
import { ArrowUp, History, Mic, Square, SquarePen, Volume2 } from 'lucide-react-native';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, type ScrollViewInstance, Text, TextInput, View } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { converse, startConversation } from '@core/assistant';
import type { Citation, Message } from '@core/schema';
import { chatModel, embedder, getRepo, getState, routeFor, timed, trouble, useApp } from '@/lib/app';
import { readEvents } from '@/lib/calendar';
import { useQuery } from '@/lib/hooks';
import { useSpeech } from '@/lib/speak';
import { askToTalk } from './voice';
import { radius, space, useTheme } from '@/lib/theme';
import { Button, IconButton, Mark, problem, Screen, T, typeface, type Origin } from './kit';
import { clock, ItemRow, SuggestionCard } from './parts';

const IDEAS = ['What do I need to do this week?', 'What am I waiting for?', 'What did I discuss in my last meeting?', 'How much did I spend this month?', 'Which subscriptions do I have?'];
const ABOUT = ['What is this about?', 'What are the important dates?', 'How much money is mentioned?', 'What do I have to do?'];
const TAB_BAR = 56;

export function Conversation({ id: given, back = false, about = null }: { id: string | null; back?: boolean; about?: string | null }) {
  const t = useTheme(), router = useRouter(), inset = useSafeAreaInsets(), scroll = useRef<ScrollViewInstance>(null);
  const [id, setId] = useState(given), [text, setText] = useState(''), [asked, setAsked] = useState<string | null>(null), [partial, setPartial] = useState(''), stop = useRef<AbortController | null>(null);
  const messages = useQuery((r) => (id ? r.list('message', 'conversation_id = ?', [id], 'ORDER BY created_at, id') : Promise.resolve([])), ['message', 'conversation'], [id]);
  const subject = useQuery(async (r) => { const item = about ?? (id ? await r.kv(`about:${id}`) : null); return item ? { id: item, item: await r.get('item', item) } : null; }, ['item', 'conversation'], [id, about]);
  useApp((s) => `${s.online}${s.status?.llm.available}${s.models.length}${s.settings.mode}`);
  const { height } = useReanimatedKeyboardAnimation(), lift = back ? inset.bottom : TAB_BAR + inset.bottom;
  const pad = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -height.value - (back ? 0 : lift)) }));
  useEffect(() => { const x = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60); return () => clearTimeout(x); }, [messages?.length, partial, asked]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || asked) return;
    setText(''); setAsked(question); setPartial('');
    const ctl = new AbortController(), repo = getRepo();
    stop.current = ctl;
    // The conversation gets its id first, so the question is on screen even if the answer never comes.
    const conversation = id ?? (await startConversation(repo, question, about));
    if (!id) setId(conversation);
    try { await timed('Answer', () => converse(question, conversation, { repo, llm: chatModel(), embedder: embedder(), events: getState().settings.calendar ? readEvents : undefined, signal: ctl.signal, onToken: (x) => setPartial((p) => p + x) })); } catch (e) {
      if (!ctl.signal.aborted) trouble('answer', e);
      if (!ctl.signal.aborted) await repo.put('message', null, { conversation_id: conversation, role: 'assistant', content: 'Something went wrong while answering. Your question is saved, so you can ask again.', state: 'error' });
    } finally { stop.current = null; setAsked(null); setPartial(''); }
  };
  const model = chatModel(), r = routeFor('chat'), last = messages?.at(-1);
  const waiting = asked !== null;
  return (
    <Screen testID="assistant" title="Assistant" large={!back} back={back} scroll={false} right={<>{id && !back && <IconButton icon={SquarePen} label="New conversation" onPress={() => { stop.current?.abort(); setId(null); }} />}<IconButton icon={History} label="Earlier conversations" onPress={() => router.push('/conversations')} /></>}>
      <Animated.View style={[{ flex: 1 }, pad]}>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.l + 4, paddingBottom: space.l, flexGrow: 1 }}>
          {subject && <View style={{ marginBottom: space.s }}><T as="label" tone="faint">Only about</T>{subject.item ? <ItemRow item={subject.item} first /> : <T tone="soft">An item that was deleted.</T>}</View>}
          {!messages?.length && !asked && (
            <View style={{ flex: 1, justifyContent: 'center', gap: space.m, paddingVertical: space.xl }}>
              <T as="lead" tone="soft">{subject ? 'Answers here use this item and nothing else.' : 'Ask about anything you have saved, or say what you need to do. Answers show their sources, and if nothing is saved about it, ORIVYN says so.'}</T>
              <View style={{ gap: space.s, marginTop: space.s }}>{(subject || about ? ABOUT : IDEAS).map((q) => <Pressable key={q} accessibilityRole="button" onPress={() => void ask(q)} style={{ minHeight: 48, justifyContent: 'center', borderTopWidth: 1, borderColor: t.line }}><T as="strong" tone="accent">{q}</T></Pressable>)}</View>
            </View>
          )}
          {messages?.map((m) => <Bubble key={m.id} m={m} />)}
          {asked && last?.content !== asked && <Question text={asked} />}
          {waiting && <View style={{ marginTop: space.l }} accessibilityLiveRegion="polite">{partial ? <Rich text={partial} citations={[]} /> : <T tone="faint">Looking through what you saved…</T>}</View>}
        </ScrollView>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: back ? inset.bottom + space.s : space.s, gap: 4 }}>
          <T as="label" tone="faint" numberOfLines={2} testID="engine" style={{ paddingHorizontal: 4 }}>{model ? model.label : `${r.to === 'wait' ? r.why : ''} You still get matching passages.`}</T>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', backgroundColor: t.raised, borderWidth: 1, borderColor: t.line, borderRadius: radius.l, paddingLeft: 14 }}>
            <TextInput testID="ask" accessibilityLabel="Ask a question" value={text} onChangeText={setText} multiline placeholder="Ask about your saved things" placeholderTextColor={t.faint} selectionColor={t.accent} maxLength={2000} style={[typeface.body, { flex: 1, color: t.ink, minHeight: 50, maxHeight: 140, paddingTop: 13, paddingBottom: 13 }]} />
            {asked ? <IconButton icon={Square} label="Stop" tone="bad" size={19} onPress={() => stop.current?.abort()} /> : !text.trim() && !about ? <IconButton icon={Mic} label="Talk to Orivy" tone="accent" onPress={() => void askToTalk()} /> : <IconButton icon={ArrowUp} label="Send" tone="accent" disabled={!text.trim()} onPress={() => void ask(text)} />}
          </View>
        </View>
      </Animated.View>
    </Screen>
  );
}

function Question({ text }: { text: string }) {
  const t = useTheme();
  return <View style={{ alignSelf: 'flex-end', maxWidth: '86%', marginTop: space.xl, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.l, borderBottomRightRadius: 4, backgroundColor: t.wash }}><T selectable>{text}</T></View>;
}

const STATE: Partial<Record<NonNullable<Message['state']>, { origin: Origin; text: string }>> = {
  grounded: { origin: 'saved', text: 'Words and numbers match the source. Open it to be sure' }, data: { origin: 'saved', text: 'Taken directly from your records' },
  unverified: { origin: 'unverified', text: 'Could not be fully checked. Compare it with the sources' },
};
function Bubble({ m }: { m: Message }) {
  const speech = useSpeech((e) => problem(e, 'This could not be read aloud'));
  const suggested = (m.citations ?? []).filter((c) => c.kind === 'suggestion');
  if (m.role === 'user') return <Question text={m.content} />;
  const state = m.state ? STATE[m.state] : undefined, sources = (m.citations ?? []).filter((c) => c.kind !== 'suggestion');
  return (
    <View testID="answer" style={{ marginTop: space.l, gap: space.s }}>
      <Rich text={m.content} citations={sources} />
      {suggested.map((c) => <Pending key={c.id} id={c.id} />)}
      {state && <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><Mark origin={state.origin} size={10} /><T as="label" tone={state.origin === 'unverified' ? 'due' : 'faint'} style={{ flex: 1 }}>{state.text}{m.engine ? `. ${m.engine}` : ''}</T></View>}
      {sources.length > 0 && m.state !== 'data' && <Sources sources={sources} />}
      {m.state !== 'error' && <Button title={speech.speaking ? 'Stop reading' : 'Read aloud'} icon={speech.speaking ? Square : Volume2} kind="plain" onPress={() => speech.toggle(m.content)} style={{ alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 0 }} />}
    </View>
  );
}
function Pending({ id }: { id: string }) {
  const s = useQuery((r) => r.get('suggestion', id), ['suggestion'], [id]);
  if (s === undefined) return null;
  return s?.state === 'pending' ? <SuggestionCard s={s} showSource={false} /> : <T as="small" tone="soft">{s?.state === 'accepted' ? `Added to your ${s.type === 'task' ? 'tasks' : 'expenses'}.` : 'Not added.'}</T>;
}

const target = (c: Citation) => (c.kind === 'chunk' || c.kind === 'item' ? `/item/${c.item_id}?chunk=${c.id}` : c.kind === 'task' ? `/task/${c.id}` : c.kind === 'expense' ? `/expense/${c.id}` : c.kind === 'conversation' ? `/chat/${c.id}` : `/subscription/${c.id}`);
/** Text with tappable [n] markers and simple lists. */
export function Rich({ text, citations }: { text: string; citations: Citation[] }) {
  const t = useTheme(), router = useRouter();
  return (
    <View style={{ gap: 6 }}>
      {text.split(/\n+/).filter(Boolean).map((line, i) => {
        const item = /^\s*(?:[-*•]|\d+[.)])\s+/.exec(line), body = item ? line.slice(item[0].length) : line;
        return (
          <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
            {item && <T tone="accent">•</T>}
            <T selectable style={{ flex: 1 }}>
              {body.split(/(\[\d+\]|\*\*[^*]+\*\*)/).map((p, j) => {
                const n = /^\[(\d+)\]$/.exec(p)?.[1], c = n ? citations.find((x) => x.n === Number(n)) : undefined;
                if (n) return c ? <Text key={j} accessibilityRole="link" accessibilityLabel={`Source ${n}: ${c.label}`} suppressHighlighting onPress={() => router.push(target(c) as '/')} style={{ color: t.accent, fontFamily: typeface.head.fontFamily, fontSize: 13 }}>{` ${n} `}</Text> : null;
                return p.startsWith('**') ? <Text key={j} style={{ fontFamily: typeface.head.fontFamily }}>{p.slice(2, -2)}</Text> : <Fragment key={j}>{p}</Fragment>;
              })}
            </T>
          </View>
        );
      })}
    </View>
  );
}
function Sources({ sources }: { sources: Citation[] }) {
  const t = useTheme(), router = useRouter(), [all, setAll] = useState(false), shown = all ? sources : sources.slice(0, 3);
  return (
    <View style={{ marginTop: 2 }}>
      {shown.map((c) => (
        <Pressable key={c.n} testID="source" accessibilityRole="link" accessibilityLabel={`Open source ${c.n}: ${c.label}${c.page ? `, page ${c.page}` : ''}`} onPress={() => router.push(target(c) as '/')} style={{ flexDirection: 'row', gap: 10, paddingVertical: 9, borderTopWidth: 1, borderColor: t.line }}>
          <T as="label" tone="accent" style={{ width: 16 }}>{c.n}</T>
          <View style={{ flex: 1 }}>
            <T as="label" numberOfLines={1}>{c.label}{c.page ? `, page ${c.page}` : ''}{c.t0 !== null ? `, at ${clock(c.t0)}` : ''}</T>
            {!!c.quote && <T as="small" tone="soft" numberOfLines={2}>{c.quote.replace(/\s+/g, ' ')}</T>}
          </View>
        </Pressable>
      ))}
      {sources.length > 3 && !all && <Button title={`Show ${sources.length - 3} more`} kind="plain" onPress={() => setAll(true)} style={{ alignSelf: 'flex-start', minHeight: 40 }} />}
    </View>
  );
}
