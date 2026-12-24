import { useLocalSearchParams, useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useQuery } from '@/lib/hooks';
import { getRepo } from '@/lib/app';
import { confirm, IconButton, Mark, Row, Screen, Section, T } from '@/ui/kit';
import { ItemRow } from '@/ui/parts';

const TYPE = { person: 'Person', org: 'Organisation', place: 'Place', topic: 'Topic' };
export default function Entity() {
  const { id } = useLocalSearchParams<{ id: string }>(), router = useRouter();
  const d = useQuery(async (r) => ({
    e: await r.get('entity', id), items: await r.list('item', 'id IN (SELECT item_id FROM mention WHERE entity_id = ? AND deleted = 0)', [id], 'ORDER BY coalesce(occurred_at, created_at) DESC'),
    with: await r.db.all<{ id: string; name: string; n: number }>('SELECT e.id, e.name, count(*) n FROM mention a JOIN mention b ON b.item_id = a.item_id AND b.entity_id <> a.entity_id AND b.deleted = 0 JOIN entity e ON e.id = b.entity_id AND e.deleted = 0 WHERE a.entity_id = ? AND a.deleted = 0 GROUP BY e.id ORDER BY n DESC LIMIT 10', [id]),
  }), ['entity', 'mention', 'item'], [id]);
  if (d && !d.e) return <Screen title="Not here any more"><T tone="soft">This entry was removed.</T></Screen>;
  return (
    <Screen title={d?.e ? TYPE[d.e.type] : ''} right={<IconButton icon={Trash2} label="Remove this entry" onPress={() => void confirm(`Remove “${d?.e?.name}”?`, 'Use this when ORIVYN got it wrong. Your saved items are not changed.', 'Remove').then(async (y) => { if (y) { router.back(); await getRepo().remove('entity', id); } })} />}>
      {d?.e && (
        <>
          <T as="display">{d.e.name}</T>
          <T as="small" tone="soft" style={{ marginTop: 6 }}><Mark origin="inferred" size={10} />{'  '}Found in your items by ORIVYN</T>
          <Section title="Mentioned in">{d.items.map((i, n) => <ItemRow key={i.id} item={i} first={!n} />)}</Section>
          {d.with.length > 0 && <Section title="Often together with">{d.with.map((w, i) => <Row key={w.id} first={!i} title={w.name} detail={`${w.n} shared ${w.n === 1 ? 'item' : 'items'}`} onPress={() => router.push(`/entity/${w.id}`)} />)}</Section>}
        </>
      )}
    </Screen>
  );
}
