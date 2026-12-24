import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { CURRENCIES, EXPENSE_TOPICS } from '@core/money';
import { TASK_TOPICS, type Period, type Suggestion } from '@core/schema';
import { acceptSuggestion, defaultReminder } from '@core/tasks';
import { getRepo, useApp } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { askForNotifications } from '@/lib/notify';
import { Button, Chips, Field, Screen, success, T } from '@/ui/kit';
import { AmountField, cap, DateField, TimeField } from '@/ui/parts';

export default function EditSuggestion() {
  const { id } = useLocalSearchParams<{ id: string }>(), s = useQuery((r) => r.get('suggestion', id), ['suggestion'], [id]);
  if (s === undefined) return <Screen title=""><View /></Screen>;
  if (!s || s.state !== 'pending') return <Screen title="Already handled"><T tone="soft">This suggestion was already added or dismissed.</T></Screen>;
  return <Form s={s} />;
}
function Form({ s }: { s: Suggestion }) {
  const router = useRouter(), fallback = useApp((x) => x.settings.currency), [p, setP] = useState<Record<string, unknown>>(() => ({ ...s.payload, ...(s.type !== 'task' && !s.payload.currency ? { currency: fallback } : {}) })), edit = (x: Record<string, unknown>) => setP({ ...p, ...x });
  const name = (s.type === 'task' ? p.title : s.type === 'expense' ? p.merchant : p.name) as string, currency = (p.currency as string | null) ?? fallback;
  const add = async () => {
    const at = s.type === 'task' ? defaultReminder(p.due_date as string | null, p.due_time as string | null, new Date()) : null;
    if (at) await askForNotifications();
    await acceptSuggestion(getRepo(), s, p, at);
    success(); router.back();
  };
  return (
    <Screen title={{ task: 'New task', expense: 'New expense', subscription: 'New subscription' }[s.type]} keyboard footer={<Button title="Add" disabled={!name?.trim() || (s.type !== 'task' && !p.amount_minor)} onPress={add} />}>
      <Field label={{ task: 'What needs doing', expense: 'Paid to', subscription: 'Name' }[s.type]} value={name} onChangeText={(v) => edit({ [s.type === 'task' ? 'title' : s.type === 'expense' ? 'merchant' : 'name']: v })} />
      {s.type === 'task' ? (
        <><DateField label="Due" value={p.due_date as string | null} onChange={(due_date) => edit({ due_date })} />{!!p.due_date && <TimeField label="Time" value={p.due_time as string | null} onChange={(due_time) => edit({ due_time })} />}
          <Chips label="Topic" value={(p.category as string) ?? ''} onChange={(category) => edit({ category: category === p.category ? '' : category })} options={TASK_TOPICS.map((c) => ({ value: c, label: cap(c) }))} /></>
      ) : (
        <>
          <AmountField label="Amount" minor={p.amount_minor as number} currency={currency} onChange={(amount_minor) => edit({ amount_minor })} />
          <Chips label="Currency" wrap={false} value={currency} onChange={(c) => edit({ currency: c })} options={[currency, ...CURRENCIES.filter((c) => c !== currency)].map((c) => ({ value: c, label: c }))} />
          {s.type === 'expense' ? (
            <><DateField past label="Paid on" value={p.spent_on as string | null} onChange={(spent_on) => edit({ spent_on })} />
              <Chips label="Topic" value={(p.category as string) ?? ''} onChange={(category) => edit({ category: category === p.category ? '' : category })} options={EXPENSE_TOPICS.map((c) => ({ value: c, label: cap(c) }))} /></>
          ) : (
            <><Chips label="Renews" value={p.period as Period} onChange={(period) => edit({ period })} options={[{ value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }]} /><DateField label="Next renewal" value={p.next_renewal as string | null} onChange={(next_renewal) => edit({ next_renewal })} /></>
          )}
        </>
      )}
    </Screen>
  );
}
