import { useLocalSearchParams, useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { isoDate } from '@core/dates';
import { CURRENCIES } from '@core/money';
import type { Expense } from '@core/schema';
import { getRepo, useApp } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { Button, Chips, confirm, Field, IconButton, Screen, Section, success, T } from '@/ui/kit';
import { AmountField, DateField, ItemRow } from '@/ui/parts';

const TOPICS = ['groceries', 'eating out', 'home', 'transport', 'health', 'work', 'leisure', 'other'];
export default function ExpenseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>(), currency = useApp((s) => s.settings.currency), row = useQuery((r) => (id === 'new' ? Promise.resolve(null) : r.get('expense', id)), ['expense'], [id]);
  if (row === undefined) return <Screen title=""><View /></Screen>;
  if (!row && id !== 'new') return <Screen title="Not here any more"><T tone="soft">This expense was deleted.</T></Screen>;
  return <Form key={id} row={row} currency={currency} />;
}
function Form({ row, currency }: { row: Expense | null; currency: string }) {
  const router = useRouter(), [f, setF] = useState<Partial<Expense>>(row ?? { merchant: '', currency, spent_on: isoDate(new Date()), category: '', note: '' }), edit = (p: Partial<Expense>) => setF({ ...f, ...p });
  const source = useQuery((r) => (row?.item_id ? r.get('item', row.item_id) : Promise.resolve(null)), ['item'], [row?.item_id]), cur = f.currency ?? currency;
  const save = async () => { await getRepo().put('expense', row?.id ?? null, { merchant: f.merchant!.trim(), amount_minor: f.amount_minor!, currency: cur, spent_on: f.spent_on ?? null, category: f.category ?? '', note: f.note ?? '' }); success(); router.back(); };
  return (
    <Screen testID="expense" title={row ? 'Expense' : 'New expense'} keyboard footer={<Button title="Save" disabled={!f.merchant?.trim() || !f.amount_minor} onPress={save} />}
      right={row && <IconButton icon={Trash2} label="Delete expense" onPress={() => void confirm('Delete this expense?', 'It is removed for good. The receipt stays.', 'Delete').then(async (y) => { if (y) { router.back(); await getRepo().remove('expense', row.id); } })} />}>
      <AmountField key={cur === 'JPY' ? 'a' : 'b'} label="Amount" minor={f.amount_minor ?? 0} currency={cur} onChange={(v) => edit({ amount_minor: v ?? undefined })} />
      <Chips label="Currency" wrap={false} value={cur} onChange={(c) => edit({ currency: c })} options={[currency, ...CURRENCIES.filter((c) => c !== currency)].map((c) => ({ value: c, label: c }))} />
      <Field label="Paid to" value={f.merchant ?? ''} onChangeText={(merchant) => edit({ merchant })} maxLength={120} />
      <DateField past label="Paid on" value={f.spent_on ?? null} onChange={(spent_on) => edit({ spent_on })} />
      <Chips label="Topic" value={f.category ?? ''} onChange={(category) => edit({ category: category === f.category ? '' : category })} options={TOPICS.map((c) => ({ value: c, label: c.replace(/^./, (x) => x.toUpperCase()) }))} />
      <Field label="Note" value={f.note ?? ''} onChangeText={(note) => edit({ note })} multiline />
      {source && <Section title="Comes from"><ItemRow item={source} first /></Section>}
    </Screen>
  );
}
