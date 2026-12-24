import { useLocalSearchParams, useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { CURRENCIES } from '@core/money';
import type { Period, Subscription } from '@core/schema';
import { getRepo, useApp } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { askForNotifications } from '@/lib/notify';
import { Button, Chips, confirm, Field, IconButton, Screen, Section, success, T, Toggle } from '@/ui/kit';
import { AmountField, DateField, ItemRow } from '@/ui/parts';

export default function SubscriptionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), currency = useApp((s) => s.settings.currency), row = useQuery((r) => (id === 'new' ? Promise.resolve(null) : r.get('subscription', id)), ['subscription'], [id]);
  if (row === undefined) return <Screen title=""><View /></Screen>;
  if (!row && id !== 'new') return <Screen title="Not here any more"><T tone="soft">This subscription was deleted.</T></Screen>;
  return <Form key={id} row={row} currency={currency} />;
}
function Form({ row, currency }: { row: Subscription | null; currency: string }) {
  const router = useRouter(), [f, setF] = useState<Partial<Subscription>>(row ?? { name: '', currency, period: 'monthly', next_renewal: null, remind_days: 2, active: true }), edit = (p: Partial<Subscription>) => setF({ ...f, ...p });
  const source = useQuery((r) => (row?.item_id ? r.get('item', row.item_id) : Promise.resolve(null)), ['item'], [row?.item_id]), cur = f.currency ?? currency;
  const save = async () => {
    if (f.remind_days !== null && f.next_renewal) await askForNotifications();
    await getRepo().put('subscription', row?.id ?? null, { name: f.name!.trim(), amount_minor: f.amount_minor!, currency: cur, period: f.period!, next_renewal: f.next_renewal ?? null, remind_days: f.remind_days ?? null, active: f.active !== false });
    success(); router.back();
  };
  return (
    <Screen title={row ? 'Subscription' : 'New subscription'} keyboard footer={<Button title="Save" disabled={!f.name?.trim() || !f.amount_minor} onPress={save} />}
      right={row && <IconButton icon={Trash2} label="Delete subscription" onPress={() => void confirm('Delete this subscription?', 'ORIVYN stops tracking it. This does not cancel it with the provider.', 'Delete').then(async (y) => { if (y) { router.back(); await getRepo().remove('subscription', row.id); } })} />}>
      <Field label="Name" value={f.name ?? ''} onChangeText={(name) => edit({ name })} maxLength={80} />
      <AmountField label="Amount" minor={f.amount_minor ?? 0} currency={cur} onChange={(v) => edit({ amount_minor: v ?? undefined })} />
      <Chips label="Currency" wrap={false} value={cur} onChange={(c) => edit({ currency: c })} options={[currency, ...CURRENCIES.filter((c) => c !== currency)].map((c) => ({ value: c, label: c }))} />
      <Chips label="Renews" value={f.period!} onChange={(period: Period) => edit({ period })} options={[{ value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }, { value: 'yearly', label: 'Yearly' }]} />
      <DateField label="Next renewal" value={f.next_renewal ?? null} onChange={(next_renewal) => edit({ next_renewal })} />
      {f.next_renewal && <Chips label="Tell me" value={f.remind_days ?? -1} onChange={(v) => edit({ remind_days: v < 0 ? null : v })} options={[{ value: -1, label: 'Never' }, { value: 0, label: 'On the day' }, { value: 2, label: '2 days before' }, { value: 7, label: 'A week before' }]} />}
      {row && <Toggle title="Still active" value={f.active !== false} onChange={(active) => edit({ active })} />}
      {source && <Section title="Comes from"><ItemRow item={source} first /></Section>}
    </Screen>
  );
}
