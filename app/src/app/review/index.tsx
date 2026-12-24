import { urgentFirst } from '@core/tasks';
import { useQuery } from '@/lib/hooks';
import { Empty, Screen, T } from '@/ui/kit';
import { SuggestionCard } from '@/ui/parts';

export default function Review() {
  const rows = useQuery(async (r) => urgentFirst(await r.list('suggestion', "state = 'pending'", [], 'ORDER BY created_at DESC LIMIT 200')), ['suggestion']);
  return (
    <Screen testID="review" title="To review">
      <T tone="soft">ORIVYN found these in things you saved. Nothing counts until you add it.</T>
      {rows?.map((s) => <SuggestionCard key={s.id} s={s} />)}
      {rows && !rows.length && <Empty title="All reviewed" text="New suggestions show up here when you save something with a date, a promise or a price in it." />}
    </Screen>
  );
}
