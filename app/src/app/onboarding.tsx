import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { CURRENCIES } from '@core/money';
import { saveSettings, useApp } from '@/lib/app';
import { askForNotifications } from '@/lib/notify';
import { space, useTheme } from '@/lib/theme';
import { Button, Chips, Field, Mark, Notice, ORIGIN_TEXT, Screen, T, type Origin } from '@/ui/kit';

const guess = () => { try { const c = new Intl.NumberFormat().resolvedOptions().locale.split('-').at(-1); return ({ US: 'USD', GB: 'GBP', IN: 'INR', CA: 'CAD', AU: 'AUD', JP: 'JPY', CH: 'CHF', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR' } as Record<string, string>)[c ?? ''] ?? 'USD'; } catch { return 'USD'; } };

export default function Onboarding() {
  const t = useTheme(), [step, setStep] = useState(0), router = useRouter(), session = useApp((s) => s.session);
  const [name, setName] = useState(''), [currency, setCurrency] = useState(guess), [allowed, setAllowed] = useState<boolean | null>(null);
  const finish = async () => { await saveSettings({ name: name.trim(), currency, onboarded: true }); router.replace('/'); };
  const next = () => setStep(step + 1);
  const pages = [
    <View key="a" style={{ gap: space.l }}>
      <T as="display">Your life.{'\n'}Intelligently connected.</T>
      <T as="lead" tone="soft">Save notes, papers, recordings and links. ORIVYN reads them, finds the dates and promises inside, and brings them back when they matter.</T>
      <Field label="What should ORIVYN call you? (optional)" value={name} onChangeText={setName} autoComplete="given-name" maxLength={40} returnKeyType="done" />
      <Chips label="Your usual currency" wrap={false} options={CURRENCIES.map((c) => ({ value: c, label: c }))} value={currency} onChange={setCurrency} />
    </View>,
    <View key="b" style={{ gap: space.l }}>
      <T as="display">It stays with you</T>
      <T tone="soft">Everything is kept in an encrypted database on this phone. Nothing is sent anywhere unless you connect a hub, which is a small server that you run yourself.</T>
      <T tone="soft">You always see where a piece of information comes from:</T>
      {(['saved', 'inferred', 'confirmed', 'unverified'] as Origin[]).map((o) => <View key={o} style={{ flexDirection: 'row', gap: space.m, alignItems: 'center' }}><Mark origin={o} size={14} /><T as="strong">{ORIGIN_TEXT[o]}</T></View>)}
      <T tone="soft">Tasks and expenses that ORIVYN finds are suggestions. They only count once you accept them.</T>
    </View>,
    <View key="c" style={{ gap: space.l }}>
      <T as="display">Permissions, when needed</T>
      <T tone="soft">Reminders need permission to notify you. The microphone and camera are only asked for when you first record or scan, and recording is always visible on screen.</T>
      {allowed === null ? <Button title="Allow reminders" onPress={async () => setAllowed(await askForNotifications())} /> : <Notice tone={allowed ? 'accent' : 'due'}>{allowed ? 'Reminders are on.' : 'Reminders are off. You can turn them on later in Settings.'}</Notice>}
    </View>,
    <View key="d" style={{ gap: space.l }}>
      <T as="display">Connect your hub</T>
      <T tone="soft">A hub reads files more accurately, answers better and keeps several devices in step. ORIVYN also works without one, and you can connect later in Settings.</T>
      {session ? <Notice>{`Connected as ${session.email}.`}</Notice> : <Button title="Connect a hub" kind="quiet" onPress={async () => { await saveSettings({ name: name.trim(), currency, onboarded: true }); router.replace('/'); router.push('/settings/hub'); }} />}
    </View>,
  ];
  return (
    <Screen testID="onboarding" back={step > 0} onBack={() => setStep(step - 1)} title="" keyboard footer={
      <View style={{ gap: space.m }}>
        <View accessible accessibilityLabel={`Step ${step + 1} of ${pages.length}`} style={{ flexDirection: 'row', gap: 6, alignSelf: 'center' }}>{pages.map((_, i) => <View key={i} style={{ width: i === step ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === step ? t.accent : t.line }} />)}</View>
        <Button title={step < pages.length - 1 ? 'Continue' : 'Start using ORIVYN'} onPress={step < pages.length - 1 ? next : finish} />
      </View>}>
      <View style={{ paddingTop: space.xl }}>{pages[step]}</View>
    </Screen>
  );
}
