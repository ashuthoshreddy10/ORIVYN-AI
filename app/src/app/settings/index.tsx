import Constants from 'expo-constants';
import * as LocalAuthentication from 'expo-local-authentication';
import { useRouter } from 'expo-router';
import { Activity, Bell, ChevronRight, Cpu, Database, LayoutGrid, Mic, Server, SunMedium } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, AppState, Linking } from 'react-native';
import { CURRENCIES } from '@core/money';
import { saveSettings, useApp } from '@/lib/app';
import { askForNotifications, notificationsAllowed } from '@/lib/notify';
import { space, useTheme } from '@/lib/theme';
import { Chips, Field, Notice, Row, Screen, Section, T, Toggle } from '@/ui/kit';
import native from '@native';

export default function Settings() {
  const router = useRouter(), t = useTheme(), { settings: s, session, online, models } = useApp((x) => x), [name, setName] = useState(s.name), [allowed, setAllowed] = useState(true), [exact, setExact] = useState(true);
  useEffect(() => {
    const look = () => { void notificationsAllowed().then(setAllowed); setExact(native.canScheduleExactAlarms()); };
    look();
    const sub = AppState.addEventListener('change', (x) => { if (x === 'active') look(); });
    return () => sub.remove();
  }, []);
  const more = <ChevronRight size={19} color={t.faint} />;
  const lock = async (on: boolean) => {
    if (on) {
      if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return Alert.alert('Set a screen lock first', 'ORIVYN uses the screen lock of this phone. Set one in the system settings, then turn this on.');
      if (!(await LocalAuthentication.authenticateAsync({ promptMessage: 'Turn on the lock' })).success) return;
    }
    await saveSettings({ lock: on });
  };
  return (
    <Screen testID="settings" title="Settings" keyboard>
      <Row first title="Hub and AI" detail={s.mode === 'device' ? 'Everything stays on this phone' : session ? `${session.email}, ${online ? 'connected' : 'not reachable'}` : 'Not connected'} left={<Server size={21} color={t.accent} />} right={more} onPress={() => router.push('/settings/hub')} />
      <Row title="Models on this phone" detail={models.length ? `${models.length} installed` : 'None installed'} left={<Cpu size={21} color={t.accent} />} right={more} onPress={() => router.push('/settings/models')} />
      <Row title="Your data" detail="Export, back up, restore, delete" left={<Database size={21} color={t.accent} />} right={more} onPress={() => router.push('/settings/data')} />
      <Row title="Home and briefing" detail={s.morning ? `Every morning at ${s.hour}:00` : 'Choose what Home shows'} left={<SunMedium size={21} color={t.accent} />} right={more} onPress={() => router.push('/settings/briefing')} />
      {!!native.offerWidget && <Row title="Widget and quick recording" detail="Today and Record without opening the app" left={<LayoutGrid size={21} color={t.accent} />} right={more} onPress={() => router.push('/settings/quick')} />}
      <Row title="Orivy Voice" detail={s.voice.on ? (s.voice.background ? 'Listens for “Hey Orivy”' : 'Listens while ORIVYN is open') : 'Talk to ORIVYN, hands-free if you like'} left={<Mic size={21} color={t.accent} />} right={more} onPress={() => router.push('/settings/voice')} />
      <Row title="Reminders" detail="What will be sent, and when" left={<Bell size={21} color={t.accent} />} right={more} onPress={() => router.push('/reminders')} />
      <Row title="How it is running" detail="Speed and problems on this phone" left={<Activity size={21} color={t.accent} />} right={more} onPress={() => router.push('/settings/health')} />
      {!allowed && <Notice tone="due" action="Turn on reminders" onAction={() => void askForNotifications().then((ok) => { setAllowed(ok); if (!ok) void Linking.openSettings(); })}>Notifications are off, so reminders will not reach you.</Notice>}
      {allowed && !exact && <Notice tone="due" action="Allow exact alarms" onAction={() => void Linking.sendIntent('android.settings.REQUEST_SCHEDULE_EXACT_ALARM')}>Android may deliver reminders up to an hour late until you allow exact alarms.</Notice>}
      <Section title="You">
        <Field label="Name" value={name} onChangeText={setName} onBlur={() => void saveSettings({ name: name.trim() })} maxLength={40} />
        <Chips label="Usual currency" wrap={false} value={s.currency} onChange={(currency) => void saveSettings({ currency })} options={[s.currency, ...CURRENCIES.filter((c) => c !== s.currency)].map((c) => ({ value: c, label: c }))} />
      </Section>
      <Section title="App">
        <Chips label="Appearance" value={s.theme} onChange={(theme) => void saveSettings({ theme })} options={[{ value: 'system', label: 'Like the phone' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
        <Toggle title="Lock ORIVYN" detail="Ask for your fingerprint, face or screen lock after a minute away." value={s.lock} onChange={(v) => void lock(v)} />
      </Section>
      <T as="small" tone="faint" style={{ marginTop: space.xl }}>ORIVYN {Constants.expoConfig?.version}. Open source licences are listed in THIRD_PARTY_NOTICES.md in the source code.</T>
    </Screen>
  );
}
