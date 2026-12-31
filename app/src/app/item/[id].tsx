import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, type AudioPlayer } from 'expo-audio';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ArrowLeftRight, Check, Copy, ExternalLink, Eye, MessageCircle, MoreHorizontal, Pause, Pencil, Play, RefreshCw, Square, Trash2, Volume2, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { isoDate, sayDate } from '@core/dates';
import { versionsOf } from '@core/compare';
import type { Chunk, Fact } from '@core/schema';
import { related } from '@core/search';
import { urgentFirst } from '@core/tasks';
import { getRepo, originalUri, readAgain, useApp } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { useSpeech } from '@/lib/speak';
import { radius, space, useTheme } from '@/lib/theme';
import { Button, Chips, confirm, Field, IconButton, Mark, Notice, problem, Row, Screen, Section, success, T, tap } from '@/ui/kit';
import { cap, CATEGORY, clock, ItemRow, KIND, statusText, SuggestionCard, TaskRow } from '@/ui/parts';

export default function ItemScreen() {
  const { id, chunk } = useLocalSearchParams<{ id: string; chunk?: string }>(), t = useTheme(), router = useRouter(), session = useApp((s) => !!s.session);
  const d = useQuery(async (r) => {
    const item = await r.get('item', id);
    if (!item) return null;
    const [files, chunks, facts, suggestions, tasks, money, subs, people, near] = await Promise.all([
      r.list('attachment', 'item_id = ?', [id], 'ORDER BY ord'), r.list('chunk', 'item_id = ?', [id], 'ORDER BY ord'), r.list('fact', "item_id = ? AND state <> 'rejected'", [id], 'ORDER BY vtype, label'), r.list('suggestion', "item_id = ? AND state = 'pending'", [id], 'ORDER BY confidence DESC'),
      r.list('task', 'item_id = ?', [id], 'ORDER BY due_date'), r.list('expense', 'item_id = ?', [id]), r.list('subscription', 'item_id = ?', [id]),
      r.db.all<{ id: string; name: string; type: string }>('SELECT e.id, e.name, e.type FROM mention m JOIN entity e ON e.id = m.entity_id AND e.deleted = 0 WHERE m.item_id = ? AND m.deleted = 0 ORDER BY e.type, e.name', [id]), related(r, id, 4)]);
    return { item, files, chunks, facts, suggestions: urgentFirst(suggestions), tasks, money, subs, people, near };
  }, ['item', 'attachment', 'chunk', 'fact', 'suggestion', 'task', 'expense', 'subscription', 'mention'], [id]);
  const versions = useQuery((r) => versionsOf(r, id), ['item', 'chunk'], [id]), [seek, setSeek] = useState<{ at: number; n: number } | null>(null);
  useEffect(() => { void getRepo().db.run('INSERT INTO opened VALUES (?, ?) ON CONFLICT(item_id) DO UPDATE SET at = excluded.at', [id, Date.now()]).catch(() => undefined); }, [id]);
  const speech = useSpeech((e) => problem(e, 'This could not be read aloud'));
  const [menu, setMenu] = useState(false), [editing, setEditing] = useState(false), [showAll, setShowAll] = useState(!!chunk);
  const scroll = useRef<ScrollViewInstance>(null), textAt = useRef(0), jumped = useRef(false);
  const audio = d?.item.kind === 'voice' ? d.files[0] : undefined;
  if (d === undefined) return <Screen title=""><View /></Screen>;
  if (d === null) return <Screen title="Not here any more"><T tone="soft">This item was deleted.</T></Screen>;
  const { item, files, chunks, facts, suggestions, tasks, money, subs, people, near } = d;
  const sheets = files.reduce((n, f) => n + (f.pages ?? (item.kind === 'voice' ? 0 : files.length > 1 ? 1 : 0)), 0);
  const today = isoDate(new Date()), status = statusText(item), busy = item.status === 'queued' || item.status === 'processing', thinking = item.engine === 'pending' && item.status === 'ready';
  const remove = async () => {
    setMenu(false);
    if (!(await confirm('Delete this item?', `The ${KIND[item.kind].name.toLowerCase()}, its files, everything ORIVYN found in it and answers made from it are removed for good${session ? ', here, on your hub, and on your other phones when they next connect' : ''}. Tasks and expenses you accepted stay.\n\n${session ? 'Backups of the hub keep a copy for about five weeks. A phone with an older ORIVYN can keep parts of it until it is updated. ' : ''}Backups and exports you saved yourself are not changed.`, 'Delete'))) return;
    router.back();
    await getRepo().remove('item', id);
  };
  return (
    <View style={{ flex: 1 }}>
      <Screen testID="item" title={KIND[item.kind].name} scroll={false} right={<>
        {item.kind === 'note' && <IconButton icon={Pencil} label="Edit" onPress={() => router.push(`/note?id=${id}`)} />}
        {item.source_url && <IconButton icon={ExternalLink} label="Open the page" onPress={() => void WebBrowser.openBrowserAsync(item.source_url!)} />}
        {files.length > 0 && item.kind !== 'voice' && <IconButton icon={Eye} label="View the original" onPress={() => router.push(`/viewer/${id}`)} />}
        <IconButton icon={MoreHorizontal} label="More" onPress={() => setMenu(!menu)} /></>}>
        <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: space.l + 4, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          {menu && (
            <View style={{ backgroundColor: t.raised, borderRadius: radius.l, borderWidth: 1, borderColor: t.line, paddingHorizontal: space.l, marginBottom: space.l }}>
              <Row first title="Change title and topic" left={<Pencil size={19} color={t.soft} />} onPress={() => { setMenu(false); setEditing(true); }} />
              <Row title="Compare with another item" left={<ArrowLeftRight size={19} color={t.soft} />} onPress={() => { setMenu(false); router.push(`/compare?a=${id}`); }} />
              {files.length > 0 && <Row title="Read it again" left={<RefreshCw size={19} color={t.soft} />} onPress={() => { setMenu(false); void readAgain(id); }} />}
              <Row title="Delete" tone="bad" left={<Trash2 size={19} color={t.bad} />} onPress={() => void remove()} />
            </View>
          )}
          {editing ? <Edit id={id} title={item.title} category={item.category} onDone={() => setEditing(false)} /> : <T as="display" testID="item-title" selectable>{item.title || 'Untitled'}</T>}
          <T as="small" tone="soft" style={{ marginTop: 6 }}>{[`Saved ${sayDate(isoDate(new Date(item.created_at)), today)}`, item.category && cap(item.category), sheets ? `${sheets} ${sheets === 1 ? 'page' : 'pages'}` : ''].filter(Boolean).join(', ')}</T>

          {busy && <Notice><View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><ActivityIndicator color={t.accent} /><T as="small" style={{ flex: 1 }}>{status?.replace("…", "")}. You can leave this screen.</T></View></Notice>}
          {item.status === 'failed' && <Notice tone="bad" action="Try again" onAction={() => void readAgain(id)}>{status ?? ''}</Notice>}
          {item.status === 'ready' && item.error && <Notice tone="due" action="Read it again" onAction={() => void readAgain(id)}>{item.error}</Notice>}

          {versions?.slice(0, 2).map((v) => <Notice key={v.id} icon={Copy} action={v.same ? 'Open it' : 'See what changed'} onAction={() => router.push(v.same ? `/item/${v.id}` : `/compare?a=${v.newer ? id : v.id}&b=${v.newer ? v.id : id}`)}>{v.same ? `“${v.title}” has the same text.` : `“${v.title}” is ${v.newer ? 'a newer' : 'an earlier'} item with mostly the same text. ${v.changed} ${v.changed === 1 ? 'sentence differs' : 'sentences differ'}.`}</Notice>)}
          {audio && <Player attachment={audio.id} known={audio.duration_ms} seek={seek} />}
          {!!item.summary && <View style={{ marginTop: space.l, flexDirection: 'row', gap: 10 }}><View style={{ paddingTop: 9 }}><Mark origin="inferred" /></View><T as="lead" selectable testID="summary" style={{ flex: 1 }}>{item.summary}</T></View>}
          {chunks.length > 0 && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, marginTop: space.l }}>
            <Button title="Ask about this" icon={MessageCircle} kind="quiet" onPress={() => router.push(`/chat/new?about=${id}`)} />
            <Button title={speech.speaking ? 'Stop reading' : 'Read aloud'} icon={speech.speaking ? Square : Volume2} kind="quiet" onPress={() => speech.toggle(chunks.map((c) => c.text).join('\n'))} />
          </View>}
          {thinking && <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', marginTop: space.l }}><ActivityIndicator size="small" color={t.accent} /><T as="small" tone="soft">Looking for tasks, dates and people…</T></View>}

          {suggestions.length > 0 && <Section title="To review">{suggestions.map((s) => <SuggestionCard key={s.id} s={s} />)}</Section>}
          {facts.length > 0 && <Section title="Key details">{facts.map((f, i) => <FactRow key={f.id} f={f} first={!i} />)}</Section>}
          {tasks.length + money.length + subs.length > 0 && (
            <Section title="From this item">
              {tasks.map((x, i) => <TaskRow key={x.id} task={x} first={!i} />)}
              {money.map((x) => <Row key={x.id} title={x.merchant} detail="Expense" onPress={() => router.push(`/expense/${x.id}`)} />)}
              {subs.map((x) => <Row key={x.id} title={x.name} detail="Subscription" onPress={() => router.push(`/subscription/${x.id}`)} />)}
            </Section>
          )}
          {people.length > 0 && <Section title="Mentions"><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: space.s }}>{people.map((p) => <Pressable key={p.id} accessibilityRole="link" accessibilityLabel={`${p.name}, ${p.type}`} onPress={() => router.push(`/entity/${p.id}`)} style={{ minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 19, backgroundColor: t.sunk }}><T as="label">{p.name}</T></Pressable>)}</View></Section>}

          {chunks.length > 0 && (
            <View onLayout={(e) => { textAt.current = e.nativeEvent.layout.y; }}>
              <Section title={item.kind === 'voice' ? 'Transcript' : item.kind === 'note' ? 'Note' : 'Text'} action={item.kind === 'voice' ? undefined : files.length ? 'View original' : undefined} onAction={() => router.push(`/viewer/${id}`)}>
                {(showAll ? chunks : chunks.slice(0, 6)).map((c, i, a) => <Passage key={c.id} c={c} active={c.id === chunk} previous={a[i - 1]} item={id} onTime={audio ? (ms) => { setSeek({ at: ms, n: (seek?.n ?? 0) + 1 }); scroll.current?.scrollTo({ y: 0, animated: true }); } : undefined} onPlace={(y) => { if (c.id === chunk && !jumped.current) { jumped.current = true; setTimeout(() => scroll.current?.scrollTo({ y: textAt.current + y - 60, animated: true }), 80); } }} />)}
                {!showAll && chunks.length > 6 && <Button title={`Show all ${chunks.length} passages`} kind="plain" onPress={() => setShowAll(true)} style={{ alignSelf: 'flex-start' }} />}
              </Section>
            </View>
          )}
          {near.length > 0 && <Section title="Related">{near.map((r, i) => <ItemRow key={r.item.id} item={r.item} first={!i} detail={r.why} />)}</Section>}
        </ScrollView>
      </Screen>
    </View>
  );
}

function FactRow({ f, first }: { f: Fact; first: boolean }) {
  const [open, setOpen] = useState(false), t = useTheme(), set = async (state: Fact['state']) => { tap(); await getRepo().put('fact', f.id, { state }); };
  return (
    <View>
      <Row first={first} testID="fact" label={`${f.label}: ${f.value}. ${f.state === 'confirmed' ? 'Confirmed by you' : 'Not confirmed'}`} left={<Mark origin={f.state === 'confirmed' ? 'confirmed' : 'inferred'} />} title={f.value} detail={f.label} onPress={() => setOpen(!open)} />
      {open && (
        <View style={{ paddingLeft: 23, paddingBottom: space.m, gap: space.s }}>
          {!!f.quote && <T as="small" tone="soft" style={{ borderLeftWidth: 2, borderColor: t.line, paddingLeft: 10 }}>{f.quote}</T>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {f.state !== 'confirmed' && <Button title="Correct" icon={Check} kind="quiet" onPress={() => set('confirmed')} style={{ minHeight: 42 }} />}
            <Button title="Wrong" icon={X} kind="quiet" onPress={() => set('rejected')} style={{ minHeight: 42 }} />
          </View>
        </View>
      )}
    </View>
  );
}

function Passage({ c, active, previous, item, onTime, onPlace }: { c: Chunk; active: boolean; previous?: Chunk; item: string; onTime?: (ms: number) => void; onPlace: (y: number) => void }) {
  const t = useTheme(), router = useRouter(), doubtful = c.source === 'ocr' && c.confidence !== null && c.confidence < 0.7;
  return (
    <View onLayout={(e) => onPlace(e.nativeEvent.layout.y)} style={{ marginTop: space.m, padding: active ? space.m : 0, borderRadius: radius.m, backgroundColor: active ? t.wash : 'transparent' }}>
      {c.page !== null && c.page !== previous?.page && <Pressable accessibilityRole="link" onPress={() => router.push(`/viewer/${item}?page=${c.page}`)}><T as="label" tone="accent" style={{ marginBottom: 4 }}>Page {c.page}</T></Pressable>}
      {c.t0 !== null && (onTime ? <Pressable accessibilityRole="button" accessibilityLabel={`Play from ${clock(c.t0)}`} onPress={() => onTime(c.t0!)} style={{ alignSelf: 'flex-start', minWidth: 44, minHeight: 44, justifyContent: 'center', marginVertical: -11 }}><T as="label" tone="accent" style={{ marginBottom: 4 }}>{clock(c.t0)}</T></Pressable> : <T as="label" tone="faint" style={{ marginBottom: 4 }}>{clock(c.t0)}</T>)}
      <T selectable>{c.text}</T>
      {doubtful && <T as="small" tone="due">Hard to read. Check it against the original.</T>}
    </View>
  );
}

function Edit({ id, title, category, onDone }: { id: string; title: string; category: string; onDone: () => void }) {
  const [name, setName] = useState(title), [topic, setTopic] = useState(category);
  return (
    <View style={{ gap: space.m }}>
      <Field label="Title" value={name} onChangeText={setName} maxLength={160} autoFocus />
      <Chips label="Topic" value={topic} onChange={setTopic} options={CATEGORY.map((c) => ({ value: c, label: cap(c) }))} />
      <Button title="Save" onPress={async () => { await getRepo().put('item', id, { title: name.trim(), category: topic }); success(); onDone(); }} />
    </View>
  );
}

/** An iPhone switched to silent plays nothing unless the app says that the sound was asked for. */
async function play(player: AudioPlayer) {
  if (Platform.OS === 'ios') await setAudioModeAsync({ playsInSilentMode: true });
  player.play();
}
function Player({ attachment, known, seek }: { attachment: string; known: number | null; seek: { at: number; n: number } | null }) {
  const t = useTheme(), [uri, setUri] = useState<string | null>(null), player = useAudioPlayer(uri), s = useAudioPlayerStatus(player), [width, setWidth] = useState(1);
  const total = s.duration > 0 ? s.duration * 1000 : known ?? 0, at = s.currentTime * 1000, wanted = useRef(false), from = useRef<number | null>(null), done = useRef(0);
  useEffect(() => {
    if (!uri || !s.isLoaded || !wanted.current) return;
    wanted.current = false;
    const start = from.current; from.current = null;
    void (async () => { if (start !== null) await player.seekTo(start / 1000); await play(player); })().catch(problem);
  }, [uri, s.isLoaded, player]);
  // A tapped time in the transcript plays from there.
  useEffect(() => {
    if (!seek || seek.n === done.current) return;
    done.current = seek.n;
    if (uri && s.isLoaded) { void player.seekTo(seek.at / 1000).then(() => play(player)).catch(problem); return; }
    wanted.current = true; from.current = seek.at;
    if (!uri) originalUri(attachment).then(setUri).catch(problem);
  }, [seek, uri, s.isLoaded, player, attachment]);
  const toggle = async () => {
    if (!uri) { wanted.current = true; try { setUri(await originalUri(attachment)); } catch (e) { problem(e); } return; }
    if (s.playing) player.pause(); else { if (s.didJustFinish || at >= total - 100) await player.seekTo(0); await play(player); }
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.l }}>
      <Pressable accessibilityRole="button" accessibilityLabel={s.playing ? 'Pause' : 'Play'} onPress={() => void toggle()} style={{ width: 50, height: 50, borderRadius: 25, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>{s.playing ? <Pause size={21} color={t.onAccent} fill={t.onAccent} /> : <Play size={21} color={t.onAccent} fill={t.onAccent} style={{ marginLeft: 3 }} />}</Pressable>
      <Pressable accessibilityRole="adjustable" accessibilityLabel="Position" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onPress={(e) => { if (uri && total) void player.seekTo((e.nativeEvent.locationX / width) * (total / 1000)); }} style={{ flex: 1, height: 44, justifyContent: 'center' }}>
        <View style={{ height: 5, borderRadius: 3, backgroundColor: t.line }}><View style={{ height: 5, borderRadius: 3, backgroundColor: t.accent, width: `${total ? Math.min(100, (at / total) * 100) : 0}%` }} /></View>
      </Pressable>
      <T as="label" tone="soft" style={{ fontVariant: ['tabular-nums'] }}>{clock(at)} / {clock(total)}</T>
    </View>
  );
}
