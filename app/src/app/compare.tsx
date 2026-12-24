import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { compareItems } from '@core/compare';
import { useQuery } from '@/lib/hooks';
import { radius, space, useTheme } from '@/lib/theme';
import { Row, Screen, Section, T, Tag, typeface } from '@/ui/kit';
import { ItemRow, KIND, KindIcon } from '@/ui/parts';

export default function Compare() {
  const { a, b } = useLocalSearchParams<{ a: string; b?: string }>();
  return b ? <Result a={a} b={b} /> : <Pick a={a} />;
}
function Pick({ a }: { a: string }) {
  const t = useTheme(), router = useRouter(), [text, setText] = useState('');
  const rows = useQuery((r) => r.list('item', "id <> ? AND status = 'ready' AND title LIKE ?", [a, `%${text.replace(/[%_]/g, '')}%`], 'ORDER BY created_at DESC LIMIT 40'), ['item'], [a, text]);
  return (
    <Screen title="Compare with" keyboard>
      <TextInput accessibilityLabel="Filter by title" value={text} onChangeText={setText} placeholder="Filter by title" placeholderTextColor={t.faint} style={[typeface.body, { minHeight: 50, paddingHorizontal: 14, borderRadius: radius.m, borderWidth: 1, borderColor: t.line, backgroundColor: t.raised, color: t.ink }]} />
      {rows?.map((i, n) => <Row key={i.id} first={!n} left={<KindIcon kind={i.kind} />} title={i.title} detail={KIND[i.kind].name} onPress={() => router.setParams({ b: i.id })} />)}
      {rows && !rows.length && <T tone="soft" style={{ marginTop: space.l }}>There is nothing else to compare with yet.</T>}
    </Screen>
  );
}
function Result({ a, b }: { a: string; b: string }) {
  const t = useTheme(), d = useQuery(async (r) => ({ A: await r.get('item', a), B: await r.get('item', b), c: await compareItems(r, a, b) }), ['item', 'chunk', 'fact', 'mention'], [a, b]);
  if (!d?.A || !d.B) return <Screen title="Compare"><View /></Screen>;
  const { A, B, c } = d, matched = c.facts.filter((f) => f.a && f.b), single = c.facts.filter((f) => !f.a || !f.b);
  return (
    <Screen testID="compare" title="Compare">
      <ItemRow item={A} first /><ItemRow item={B} />
      {[...matched, ...single].length > 0 && <Section title="Details side by side">{[...matched, ...single].map((f, i) => (
        <View key={i} style={{ paddingVertical: space.m, borderTopWidth: i ? 1 : 0, borderColor: t.line, gap: 4 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><T as="label" tone="soft" style={{ flex: 1 }}>{f.label}</T>{f.a && f.b && <Tag text={f.same ? 'Same' : 'Different'} tone={f.same ? 'soft' : 'due'} />}</View>
          <View style={{ flexDirection: 'row', gap: space.m }}><Cell text={f.a?.value} /><Cell text={f.b?.value} /></View>
        </View>))}</Section>}
      {c.shared.length > 0 && <Section title="Both mention"><T>{c.shared.map((s) => s.name).join(', ')}</T></Section>}
      <Section title="Text"><T as="small" tone="soft">{c.common} {c.common === 1 ? 'sentence is' : 'sentences are'} identical.</T></Section>
      {c.onlyA.length > 0 && <Section title={`Only in “${A.title}”`}><Lines rows={c.onlyA} /></Section>}
      {c.onlyB.length > 0 && <Section title={`Only in “${B.title}”`}><Lines rows={c.onlyB} /></Section>}
    </Screen>
  );
}
function Cell({ text }: { text?: string }) { return <T as={text ? 'strong' : 'small'} tone={text ? 'ink' : 'faint'} style={{ flex: 1 }}>{text ?? 'Not found'}</T>; }
function Lines({ rows }: { rows: string[] }) {
  const t = useTheme();
  return rows.map((s, i) => <T key={i} as="small" style={{ marginTop: 8, borderLeftWidth: 2, borderColor: t.accent, paddingLeft: 10 }}>{s}</T>);
}
