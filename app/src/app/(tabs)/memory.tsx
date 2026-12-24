import { useRouter } from 'expo-router';
import { Network, Search } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { SectionList, View } from 'react-native';
import { addDays, fromIso, isoDate } from '@core/dates';
import type { Item, ItemKind } from '@core/schema';
import { useQuery } from '@/lib/hooks';
import { space, useTheme } from '@/lib/theme';
import { Chips, Empty, IconButton, Screen, T } from '@/ui/kit';
import { cap, CATEGORY, ItemRow, KIND } from '@/ui/parts';

type Filter = 'all' | ItemKind;
export default function Memory() {
  const router = useRouter(), t = useTheme(), [kind, setKind] = useState<Filter>('all'), [category, setCategory] = useState('all'), [limit, setLimit] = useState(60);
  const items = useQuery((r) => r.list('item', "(?1 = 'all' OR kind = ?1) AND (?2 = 'all' OR category = ?2)", [kind, category], `ORDER BY coalesce(occurred_at, created_at) DESC LIMIT ${limit}`), ['item'], [kind, category, limit]);
  const used = useQuery((r) => r.db.all<{ category: string }>("SELECT DISTINCT category FROM item WHERE deleted = 0 AND category <> ''"), ['item']);
  const sections = useMemo(() => group(items ?? []), [items]);
  const categories = CATEGORY.filter((c) => used?.some((u) => u.category === c));
  return (
    <Screen testID="memory" title="Memory" large back={false} scroll={false} right={<><IconButton icon={Network} label="Connections between people, places and items" onPress={() => router.push('/graph')} /><IconButton icon={Search} label="Search" onPress={() => router.push('/search')} /></>}>
      <SectionList
        sections={sections} keyExtractor={(i) => i.id} stickySectionHeadersEnabled={false} contentContainerStyle={{ paddingHorizontal: space.l + 4, paddingBottom: space.xxl }} onEndReachedThreshold={0.6} onEndReached={() => { if (items && items.length >= limit) setLimit(limit + 60); }}
        ListHeaderComponent={
          <View style={{ gap: space.s, marginHorizontal: -space.l - 4 }}>
            <View style={{ paddingLeft: space.l + 4 }}><Chips wrap={false} value={kind} onChange={setKind} options={[{ value: 'all' as Filter, label: 'Everything' }, ...(Object.keys(KIND) as ItemKind[]).map((k) => ({ value: k as Filter, label: `${KIND[k].name}s` }))]} /></View>
            {categories.length > 1 && <View style={{ paddingLeft: space.l + 4 }}><Chips wrap={false} value={category} onChange={setCategory} options={[{ value: 'all', label: 'Any topic' }, ...categories.map((c) => ({ value: c, label: cap(c) }))]} /></View>}
          </View>}
        renderSectionHeader={({ section }) => <T as="label" tone="faint" accessibilityRole="header" style={{ marginTop: space.xl, marginBottom: 2 }}>{section.title}</T>}
        renderItem={({ item, index }) => <ItemRow item={item} first={!index} detail={[cap(item.category || KIND[item.kind]?.name || ''), item.summary].filter(Boolean).join('. ')} />}
        ListEmptyComponent={items ? kind === 'all' && category === 'all' ? <Empty title="Nothing saved yet" text="Notes, papers, recordings and links you save appear here in the order they happened." action="Save something" onAction={() => router.push('/capture')} /> : <Empty title="Nothing here" text="No saved items match these filters." /> : undefined}
        style={{ backgroundColor: t.paper }} />
    </Screen>
  );
}

function group(items: Item[]): { title: string; data: Item[] }[] {
  const today = isoDate(new Date()), out: { title: string; data: Item[] }[] = [];
  for (const i of items) {
    const d = isoDate(new Date(i.occurred_at ?? i.created_at));
    const title = d === today ? 'Today' : d === addDays(today, -1) ? 'Yesterday' : d > addDays(today, -7) && d < today ? fromIso(d).toLocaleDateString(undefined, { weekday: 'long' }) : fromIso(d).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const last = out[out.length - 1];
    if (last?.title === title) last.data.push(i); else out.push({ title, data: [i] });
  }
  return out;
}
