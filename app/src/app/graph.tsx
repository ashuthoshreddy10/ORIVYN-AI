import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { buildGraph } from '@core/graph';
import type { EntityType } from '@core/schema';
import { useQuery } from '@/lib/hooks';
import { font, space, useTheme } from '@/lib/theme';
import { Empty, Row, Screen, Section, T } from '@/ui/kit';

const NAME: Record<EntityType, string> = { person: 'People', org: 'Organisations', place: 'Places', topic: 'Topics' };
export default function GraphScreen() {
  const t = useTheme(), router = useRouter(), size = useWindowDimensions().width - 2 * (space.l + 4), [focus, setFocus] = useState<string | undefined>();
  const g = useQuery((r) => buildGraph(r, size, focus), ['mention', 'entity', 'item'], [size, focus]);
  const list = useQuery((r) => r.db.all<{ id: string; name: string; type: EntityType; n: number }>('SELECT e.id, e.name, e.type, count(*) n FROM entity e JOIN mention m ON m.entity_id = e.id AND m.deleted = 0 WHERE e.deleted = 0 GROUP BY e.id ORDER BY n DESC, e.name LIMIT 200'), ['entity', 'mention']);
  const chosen = focus ? g?.nodes.find((n) => n.id === focus) : undefined;
  return (
    <Screen testID="graph" title="Connections">
      {g && !g.nodes.length && <Empty title="No connections yet" text="When saved items mention the same person, company or place, ORIVYN links them here." />}
      {!!g?.nodes.length && (
        <>
          <T tone="soft">{chosen ? `Around ${chosen.label}` : 'Circles are people, companies, places and topics. Squares are things you saved.'}</T>
          <View accessible accessibilityRole="image" accessibilityLabel={`Map of ${g.nodes.length} connected things. The list below has the same content.`} style={{ marginTop: space.m }}>
            <Svg width={size} height={size}>
              {g.edges.map(([a, b], i) => <Line key={i} x1={g.nodes[a]!.x} y1={g.nodes[a]!.y} x2={g.nodes[b]!.x} y2={g.nodes[b]!.y} stroke={t.line} strokeWidth={1.3} />)}
              {g.nodes.map((n) => {
                const r = n.type === 'item' ? 5 : Math.min(17, 7 + n.degree * 1.6), show = n.type !== 'item' && (n.degree > 1 || g.nodes.length < 22 || n.id === focus);
                return (
                  <G key={n.id} onPress={() => (n.type === 'item' ? router.push(`/item/${n.id}`) : n.id === focus ? router.push(`/entity/${n.id}`) : setFocus(n.id))}>
                    <Circle cx={n.x} cy={n.y} r={22} fill="transparent" />
                    {n.type === 'item' ? <Rect x={n.x - r} y={n.y - r} width={r * 2} height={r * 2} rx={2.5} fill={t.faint} /> : <Circle cx={n.x} cy={n.y} r={r} fill={n.id === focus ? t.accent : t.wash} stroke={t.accent} strokeWidth={1.6} />}
                    {show && <SvgText x={n.x} y={n.y + r + 13} fontSize={11.5} fontFamily={font.medium} fill={t.ink} textAnchor={n.x < 56 ? 'start' : n.x > size - 56 ? 'end' : 'middle'} dx={n.x < 56 ? -Math.min(n.x, r) : n.x > size - 56 ? Math.min(size - n.x, r) : 0}>{n.label.length > 18 ? `${n.label.slice(0, 17)}…` : n.label}</SvgText>}
                  </G>
                );
              })}
            </Svg>
          </View>
          {focus && <Pressable accessibilityRole="button" onPress={() => setFocus(undefined)} style={{ minHeight: 44, justifyContent: 'center' }}><T as="label" tone="accent">Show everything</T></Pressable>}
        </>
      )}
      {(Object.keys(NAME) as EntityType[]).map((type) => { const rows = list?.filter((e) => e.type === type).slice(0, 12) ?? []; return rows.length ? <Section key={type} title={NAME[type]}>{rows.map((e, i) => <Row key={e.id} first={!i} title={e.name} detail={`${e.n} ${e.n === 1 ? 'item' : 'items'}`} onPress={() => router.push(`/entity/${e.id}`)} />)}</Section> : null; })}
    </Screen>
  );
}
