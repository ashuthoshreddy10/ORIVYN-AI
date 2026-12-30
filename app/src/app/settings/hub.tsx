import * as Device from 'expo-device';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { isoDate, sayDate } from '@core/dates';
import type { Account } from '@core/hub';
import { checkHub, connectHub, disconnectHub, getHub, getRepo, kick, moveHub, saveSettings, useApp } from '@/lib/app';
import { useQuery } from '@/lib/hooks';
import { space, useTheme } from '@/lib/theme';
import { Button, Chips, confirm, Field, Notice, problem, Row, Screen, Section, success, T, Toggle } from '@/ui/kit';

const mb = (n: number) => (n < 1e6 ? `${Math.ceil(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);
export default function HubScreen() {
  const { settings, session, online, status, lastSync, pending, refused, working, syncError, signedOut } = useApp((s) => s);
  return (
    <Screen testID="hub" title="Hub and AI" keyboard>
      <Chips label="Where your data may go" value={settings.mode} onChange={(mode) => void saveSettings({ mode })} options={[{ value: 'auto', label: 'Phone and my hub' }, { value: 'device', label: 'This phone only' }]} />
      <T as="small" tone="soft" style={{ marginTop: space.s }}>{settings.mode === 'device' ? 'ORIVYN does not contact a hub. Reading, searching and answering happen on this phone, with the models you install.' : 'The hub is a server that you run. ORIVYN uses it when it is reachable and works on this phone when it is not.'}</T>
      {settings.mode === 'auto' && (session ? (
        <>
          <Section title="Your hub">
            <Row first title={session.url.replace(/^https?:\/\//, '')} detail={session.email} />
            <Row title={working ? `${working}…` : online ? 'Connected' : 'Not reachable'} detail={[lastSync ? `Last sync ${sayDate(isoDate(new Date(lastSync)), isoDate(new Date()))} at ${new Date(lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet', pending ? `${pending} waiting` : ''].filter(Boolean).join(', ')} />
            {syncError && <Notice tone="due">{syncError}</Notice>}
            <Button title="Sync now" kind="quiet" busy={!!working} onPress={async () => { await checkHub(true); kick(0); }} style={{ marginTop: space.m }} />
          </Section>
          {!online && !working && <Moved />}
          {refused > 0 && <Refused n={refused} />}
          <AiPart key={`${online}${status?.allow_external_ai}`} />
          <Button title="Disconnect this phone" kind="danger" style={{ marginTop: space.xl }} onPress={async () => { if (await confirm('Disconnect from the hub?', `Your data stays on this phone and on the hub, but they stop syncing.${pending ? ` ${pending} changes have not reached the hub yet.` : ''}`, 'Disconnect')) await disconnectHub(); }} />
        </>
      ) : <Connect again={signedOut} />)}
    </Screen>
  );
}

function Moved() {
  const [url, setUrl] = useState(''), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { await moveHub(url); } catch (e) { problem(e, 'The hub was not found there'); } finally { setBusy(false); } };
  return (
    <Section title="Has the hub a new address?">
      <T tone="soft">Home routers change addresses now and then. You stay signed in.</T>
      <Field testID="hub-new-url" label="New address" value={url} onChangeText={setUrl} placeholder="192.168.1.20:8000" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Button title="Use this address" kind="quiet" busy={busy} disabled={!url.trim()} onPress={go} style={{ marginTop: space.m }} />
    </Section>
  );
}

/** What did not get to the hub, so that nobody takes it for safe there. */
function Refused({ n }: { n: number }) {
  const router = useRouter();
  const list = useQuery(async (r) => Promise.all((await r.refused()).slice(0, 20).map(async (x) => {
    const row = await r.get(x.kind, x.id) as { title?: string; name?: string; merchant?: string; item_id?: string | null } | null, item = x.kind === 'item' ? x.id : row?.item_id;
    return { ...x, item, title: row?.title || row?.merchant || (item && (await r.get('item', item))?.title) || row?.name || 'Untitled' };
  })), ['item', 'task', 'expense', 'subscription'], [n]);
  return (
    <Section title="Not on your hub">
      <Notice tone="due" action="Try again" onAction={() => void getRepo().sendRefused().then(() => kick(0), problem)}>{`${n} ${n === 1 ? 'record is' : 'records are'} not on your hub, or not with the last change. The reasons are below. What is on this phone stays as it is.`}</Notice>
      {list?.map((x, i) => <Row key={`${x.kind}${x.id}`} first={!i} title={x.title} detail={`${x.kind}: ${x.reason}`} onPress={x.item ? () => router.push(`/item/${x.item}`) : undefined} />)}
    </Section>
  );
}

function AiPart() {
  const t = useTheme(), { status, online } = useApp((s) => s), [account, setAccount] = useState<Account | null>(null);
  useEffect(() => { if (online) void getHub()?.account().then(setAccount).catch(() => undefined); }, [online]);
  if (!status) return null;
  const place = (x: { available: boolean; model: string; location: string; host: string | null }) => (!x.available ? 'Not available' : x.location === 'hub' ? `${x.model}, on your hub` : `${x.model}, at ${x.host}`);
  const external = status.llm.location === 'external' || status.embed.location === 'external';
  const allow = async (on: boolean) => {
    if (on && !(await confirm('Allow an outside AI provider?', `Questions, and the text of your items that is needed to answer or summarise, will be sent to ${status.llm.host ?? 'the provider your hub is set up with'}.`, 'Allow', false))) return;
    await getHub()?.allowExternal(on);
    await checkHub(true);
  };
  return (
    <>
      <Section title="What the hub does">
        <Row first title="Answers and summaries" detail={place(status.llm)} />
        <Row title="Search by meaning" detail={place(status.embed)} />
        <Row title="Transcription" detail={status.speech.available ? `Whisper ${(status.speech.model ?? "").replace(/^ggml-|-q\d.*$/g, '')}, on your hub` : 'Not available'} />
        {external && <Toggle title="Allow the outside provider" detail="Your hub is set up to use an AI service that is not on the hub itself. Nothing is sent to it unless you allow it." value={status.allow_external_ai} onChange={(v) => void allow(v)} />}
      </Section>
      {account && <Section title="Devices">{account.devices.map((d, i) => <Row key={d.id} first={!i} title={d.name} detail={d.current ? 'This phone' : `Last seen ${sayDate(d.last_seen_at.slice(0, 10), isoDate(new Date()))}`} right={d.current ? undefined : <Button title="Sign out" kind="plain" onPress={async () => { if (await confirm(`Sign out “${d.name}”?`, 'It keeps its own copy but can no longer sync.', 'Sign out')) { await getHub()?.request('DELETE', `/v1/me/devices/${d.id}`); setAccount(await getHub()!.account()); } }} />} />)}
        <View style={{ borderTopWidth: 1, borderColor: t.line, paddingTop: space.s }}><T as="small" tone="soft">{`${account.stored_files} files, ${mb(account.stored_bytes)} stored on the hub, encrypted.`}</T>
          {account.last_backup_at !== undefined && <T as="small" tone={backupOld(account.last_backup_at) ? 'due' : 'soft'} style={{ marginTop: space.xs }}>{account.last_backup_at ? `Last backup of the hub: ${sayDate(isoDate(new Date(account.last_backup_at)), isoDate(new Date()))}.` : 'The hub has not been backed up yet.'}</T>}
        </View></Section>}
      {account && <Password />}
    </>
  );
}

const backupOld = (at: string | null) => !at || Date.now() - Date.parse(at) > 3 * 86_400_000;

function Password() {
  const [open, setOpen] = useState(false), [done, setDone] = useState(false), [now, setNow] = useState(''), [next, setNext] = useState(''), [again, setAgain] = useState(''), [error, setError] = useState<string | null>(null);
  const close = () => { setOpen(false); setNow(''); setNext(''); setAgain(''); setError(null); };
  const go = async () => {
    if (next !== again) { setError('The two new passwords are not the same.'); return; }
    setError(null);
    try { await getHub()!.changePassword(now, next); close(); setDone(true); success(); } catch (e) { setError(e instanceof Error ? e.message : 'The hub could not be reached.'); }
  };
  return (
    <Section title="Hub password">
      <T as="small" tone="soft">Changing it signs out every other phone. This one stays signed in.</T>
      {done && <Notice>The password was changed.</Notice>}
      {!open ? <Button title="Change password" kind="quiet" onPress={() => { setDone(false); setOpen(true); }} style={{ marginTop: space.m }} /> : (
        <>
          <Field testID="password-now" label="Present password" value={now} onChangeText={setNow} secureTextEntry autoComplete="current-password" />
          <Field testID="password-next" label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" hint="At least 10 characters." />
          <Field testID="password-again" label="New password once more" value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" error={error} />
          <View style={{ flexDirection: 'row', gap: space.m, marginTop: space.m }}>
            <Button title="Cancel" kind="quiet" onPress={close} style={{ flex: 1 }} />
            <Button title="Save" disabled={!now || next.length < 10 || !again} onPress={go} style={{ flex: 1 }} />
          </View>
        </>
      )}
    </Section>
  );
}

function Connect({ again }: { again: boolean }) {
  const [url, setUrl] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [path, setPath] = useState<'login' | 'register'>('login'), [error, setError] = useState<string | null>(null);
  const go = async () => { setError(null); try { await connectHub(url, path, email, password, Device.deviceName ?? Device.modelName ?? 'Phone'); setPassword(''); } catch (e) { setError(e instanceof Error ? e.message : 'The hub could not be reached.'); } };
  return (
    <Section title="Connect">
      {again && <Notice tone="due">The hub signed this phone out. Sign in again to go on syncing. Nothing on this phone was lost.</Notice>}
      <View style={{ marginTop: space.s }}><Chips value={path} onChange={setPath} options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'Create an account' }]} /></View>
      <Field testID="hub-url" label="Hub address" value={url} onChangeText={setUrl} placeholder="192.168.1.20:8000" autoCapitalize="none" autoCorrect={false} keyboardType="url" hint="Your own network may use a plain address. Anything on the internet needs https." />
      <Field testID="hub-email" label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
      <Field testID="hub-password" label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={path === 'login' ? 'current-password' : 'new-password'} hint={path === 'register' ? 'At least 10 characters. It is only used for this hub.' : 'Forgotten? It can be set anew on the hub\u2019s computer.'} error={error} />
      <Button title={path === 'login' ? 'Sign in' : 'Create account'} disabled={!url.trim() || !email.trim() || !password} onPress={go} style={{ marginTop: space.l }} />
      <T as="small" tone="faint" style={{ marginTop: space.m }}>Everything saved on this phone will be copied to the hub.</T>
    </Section>
  );
}
