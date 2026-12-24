import { useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { Plus, Share2 } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { addMonths, fromIso, isoDate, sayDate } from '@core/dates';
import { byCategory, byMonth, expensesCsv, formatMoney, monthlyMinor, nextRenewal, totals } from '@core/money';
import { useNow, useQuery } from '@/lib/hooks';
import { cacheOut } from '@/lib/storage';
import { space, useTheme } from '@/lib/theme';
import { Button, Chips, Empty, IconButton, problem, Row, Screen, Section, T } from '@/ui/kit';

const month = (m: string, long = false) => fromIso(`${m}-01`).toLocaleDateString(undefined, long ? { month: 'long', year: 'numeric' } : { month: 'short' });
export default function Money() {
  const router = useRouter(), today = isoDate(useNow()), [m, setM] = useState(today.slice(0, 7)), [chosen, setCurrency] = useState<string | null>(null);
  const expenses = useQuery((r) => r.list('expense', '1=1', [], 'ORDER BY spent_on DESC, created_at DESC'), ['expense']), subs = useQuery((r) => r.list('subscription', '1=1', [], 'ORDER BY active DESC, name COLLATE NOCASE'), ['subscription']);
  if (!expenses || !subs) return <Screen title="Money"><View /></Screen>;
  const currencies = totals(expenses).map(([c]) => c), currency = chosen && currencies.includes(chosen) ? chosen : currencies[0];
  const now = today.slice(0, 7), months = Array.from({ length: 6 }, (_, i) => addMonths(`${now}-01`, i - 5).slice(0, 7));
  const inMonth = expenses.filter((e) => e.spent_on?.startsWith(m) && e.currency === currency), sum = inMonth.reduce((n, e) => n + e.amount_minor, 0), undated = expenses.filter((e) => !e.spent_on);
  const active = subs.filter((s) => s.active), monthly = totals(active.map((s) => ({ amount_minor: monthlyMinor(s), currency: s.currency })));
  const share = async () => { try { await Sharing.shareAsync(cacheOut('orivyn-expenses.csv', expensesCsv(expenses)).uri, { mimeType: 'text/csv', dialogTitle: 'Expenses' }); } catch (e) { problem(e); } };
  return (
    <Screen testID="money" title="Money" right={<>{expenses.length > 0 && <IconButton icon={Share2} label="Export expenses as CSV" onPress={() => void share()} />}<IconButton icon={Plus} label="Add an expense" onPress={() => router.push('/expense/new')} /></>}>
      {currencies.length > 1 && <Chips value={currency!} onChange={setCurrency} options={currencies.map((c) => ({ value: c, label: c }))} />}
      {currency ? (
        <>
          <T as="small" tone="soft" style={{ marginTop: space.m }}>{month(m, true)}</T>
          <T as="display" testID="month-total">{formatMoney(sum, currency)}</T>
          <Trend data={byMonth(expenses, currency, now, 6)} months={months} selected={m} onSelect={setM} currency={currency} />
          {inMonth.length > 0 && <Section title="By topic">{byCategory(inMonth, currency).map(([c, v]) => <Share key={c} name={c || 'No topic'} value={v} total={sum} currency={currency} />)}</Section>}
          <Section title="Expenses">
            {inMonth.map((e, i) => <Row key={e.id} first={!i} title={e.merchant || 'Unnamed'} detail={[sayDate(e.spent_on!, today), e.category].filter(Boolean).join(', ')} right={<T as="strong">{formatMoney(e.amount_minor, e.currency)}</T>} onPress={() => router.push(`/expense/${e.id}`)} />)}
            {!inMonth.length && <T tone="soft">Nothing recorded for this month.</T>}
          </Section>
          {undated.length > 0 && <Section title="Without a date">{undated.map((e, i) => <Row key={e.id} first={!i} title={e.merchant || 'Unnamed'} right={<T as="strong">{formatMoney(e.amount_minor, e.currency)}</T>} onPress={() => router.push(`/expense/${e.id}`)} />)}</Section>}
        </>
      ) : <Empty title="No expenses recorded" text="Scan a receipt and ORIVYN suggests the amount, shop and date. You can also type one in." action="Scan a receipt" onAction={() => router.push('/scan')} />}
      <Section title="Subscriptions" action="Add" onAction={() => router.push('/subscription/new')}>
        {monthly.length > 0 && <T as="small" tone="soft">{`About ${monthly.map(([c, v]) => formatMoney(v, c)).join(' + ')} a month`}</T>}
        {subs.map((s, i) => { const r = s.active ? nextRenewal(s, today) : null; return <Row key={s.id} first={!i} tone={s.active ? 'ink' : 'faint'} title={s.name} detail={s.active ? (r ? `Renews ${sayDate(r, today)}` : `Every ${s.period.replace('ly', '')}`) : 'Ended'} right={<T as="strong" tone={s.active ? 'ink' : 'faint'}>{formatMoney(s.amount_minor, s.currency)}</T>} onPress={() => router.push(`/subscription/${s.id}`)} />; })}
        {!subs.length && <T tone="soft">Track what renews and get told before it does.</T>}
      </Section>
      <T as="small" tone="faint" style={{ marginTop: space.xl }}>These are only the amounts you recorded. ORIVYN never connects to a bank.</T>
      <Button title="Add an expense" kind="quiet" onPress={() => router.push('/expense/new')} style={{ marginTop: space.l }} />
    </Screen>
  );
}
function Trend({ data, months, selected, onSelect, currency }: { data: { month: string; total: number }[]; months: string[]; selected: string; onSelect: (m: string) => void; currency: string }) {
  const t = useTheme(), top = Math.max(1, ...data.map((d) => d.total));
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: space.s, marginTop: space.l }}>
      {months.map((m) => {
        const v = data.find((d) => d.month === m)?.total ?? 0, on = m === selected;
        return (
          <View key={m} style={{ flex: 1 }} accessible accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${month(m, true)}: ${formatMoney(v, currency)}`} onTouchEnd={() => onSelect(m)}>
            <View style={{ height: 96, justifyContent: 'flex-end' }}><View style={{ height: v ? Math.max(4, (v / top) * 96) : 2, borderTopLeftRadius: 5, borderTopRightRadius: 5, backgroundColor: v ? (on ? t.accent : t.dark ? '#2C5049' : '#A9CCC2') : t.line }} /></View>
            <T as="label" tone={on ? 'ink' : 'faint'} style={{ textAlign: 'center', marginTop: 6 }}>{month(m)}</T>
          </View>
        );
      })}
    </View>
  );
}
function Share({ name, value, total, currency }: { name: string; value: number; total: number; currency: string }) {
  const t = useTheme();
  return (
    <View style={{ marginTop: space.m, gap: 6 }}>
      <View style={{ flexDirection: 'row' }}><T as="small" style={{ flex: 1 }}>{name.replace(/^./, (c) => c.toUpperCase())}</T><T as="small" tone="soft">{formatMoney(value, currency)}</T></View>
      <View style={{ height: 5, borderRadius: 3, backgroundColor: t.sunk }}><View style={{ height: 5, borderRadius: 3, backgroundColor: t.accent, width: `${Math.max(2, (value / total) * 100)}%` }} /></View>
    </View>
  );
}
