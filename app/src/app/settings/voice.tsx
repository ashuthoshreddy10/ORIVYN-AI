import { requestRecordingPermissionsAsync } from 'expo-audio';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AudioLines, Play } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, View } from 'react-native';
import native from '@native';
import { useApp } from '@/lib/app';
import { askForNotifications } from '@/lib/notify';
import { space } from '@/lib/theme';
import { dictationLanguages, refreshStatus, setVoice, useVoice, wayOfWords } from '@/lib/voice';
import { Button, Chips, Notice, problem, Row, Screen, Section, T, Toggle } from '@/ui/kit';
import { askToTalk, canBackground, ListeningLine } from '@/ui/voice';

const SAMPLE = { en: 'I will remind you tomorrow at nine.', hi: 'मैं कल सुबह नौ बजे याद दिलाऊँगा।', te: 'రేపు ఉదయం తొమ్మిదికి గుర్తు చేస్తాను.' };
const WAY = { live: 'The phone’s own recogniser writes down your request, on this phone.', phone: 'The transcription model on this phone writes down your request.', hub: 'The sound of your request goes to your own hub, which writes it down and does not keep it.' };
const LOCALE = { en: 'en-US', hi: 'hi-IN', te: 'te-IN' };

export default function VoiceSettings() {
  const router = useRouter(), { start } = useLocalSearchParams<{ start?: string }>(), v = useApp((s) => s.settings.voice), hub = useApp((s) => !!s.session && s.settings.mode === 'auto'), models = useApp((s) => s.models.join());
  const status = useVoice((x) => x.status), [langs, setLangs] = useState<{ installed: string[]; fetchable: string[] }>({ installed: [], fetchable: [] }), [voices, setVoices] = useState<{ name: string; region: string }[]>([]);
  const speech = v.language === 'auto' ? 'en' : v.language;

  const look = useCallback(() => { refreshStatus(); void dictationLanguages().then(setLangs).catch(() => undefined); }, []);
  useEffect(() => { look(); const sub = AppState.addEventListener('change', (x) => { if (x === 'active') look(); }); return () => sub.remove(); }, [look]);
  useEffect(() => { void native.voices(speech).then(setVoices).catch(() => setVoices([])); }, [speech]);

  const allow = async () => {
    const p = await requestRecordingPermissionsAsync();
    refreshStatus();
    if (!p.granted && !p.canAskAgain) void Linking.openSettings();
    return p.granted;
  };
  const wake = async (on: boolean) => {
    if (on && !(await allow())) return;
    await setVoice(on ? { on } : { on, background: false });
  };
  /** Said in full before the microphone is ever opened in the background. */
  const background = (on: boolean) => {
    if (!on) return void setVoice({ background: false }).catch(problem);
    Alert.alert('Listen in the background?', 'The microphone stays on while ORIVYN is closed. Each moment of sound is checked for “Hey Orivy” on this phone and then forgotten. Nothing is recorded or sent until you say the phrase.\n\nA notification shows all the time that it is on, and has a button to stop it. Listening uses battery.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Turn on', onPress: () => void (async () => { if (!(await allow())) return; await askForNotifications(); await setVoice({ on: true, background: true }); })().catch(problem) },
    ]);
  };
  // From the notification "Hey Orivy is off": the person had turned it on, and Android stopped it.
  useEffect(() => { if (start === '1') void setVoice({}).then(() => { native.voiceBackground?.(true); refreshStatus(); }).catch(problem); }, [start]);

  const way = wayOfWords(), locale = LOCALE[speech], has = (list: string[]) => list.some((x) => x.replace('_', '-').toLowerCase() === locale.toLowerCase());
  return (
    <Screen testID="voice-settings" title="Orivy Voice">
      <ListeningLine />
      <Button title="Talk now" icon={AudioLines} kind="quiet" onPress={() => void askToTalk()} style={{ marginTop: space.m }} />

      <Section title="“Hey Orivy”">
        <Toggle first title="Answer to “Hey Orivy”" detail="While ORIVYN is open. The phrase is looked for on this phone, without the internet." value={v.on} onChange={(x) => void wake(x).catch(problem)} />
        {canBackground && <Toggle title="Also in the background" detail="When ORIVYN is closed or the screen is off. A notification shows it all the time." value={v.background} onChange={background} />}
        {canBackground && v.background && (
          <>
            <Chips label="When to listen" value={v.times} onChange={(times) => void setVoice({ times })} options={[{ value: 'always', label: 'Always' }, { value: 'screen', label: 'Screen on' }, { value: 'charging', label: 'While charging' }]} />
            <Toggle title="Pause with the battery saver" value={v.saver} onChange={(saver) => void setVoice({ saver })} />
            {!status.unrestricted && <Notice tone="due" action="Open battery settings" onAction={() => void Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS')}>Some phones, Samsung’s among them, close apps to save battery. Allow ORIVYN to run without limits there, or listening may stop. If it does, a notification tells you when Android lets ORIVYN know.</Notice>}
          </>
        )}
        <Chips label="How easily it wakes" value={v.sensitivity} onChange={(sensitivity) => void setVoice({ sensitivity })} options={[{ value: 'calm', label: 'Only when sure' }, { value: 'normal', label: 'Normal' }, { value: 'keen', label: 'Easily' }]} />
      </Section>

      {canBackground && v.background && <Kept />}

      {canBackground && status.assistantOffered && (
        <Section title="The phone’s assistant">
          <T tone="soft">{status.assistant ? 'ORIVYN is the assistant of this phone. The assistant gesture opens it over any app, and listening can start by itself after a restart.' : 'You can make ORIVYN the assistant of this phone, instead of Google’s or Samsung’s. The assistant gesture then opens it over any app, and listening can start by itself after a restart. It does not read what other apps show.'}</T>
          <Button title={status.assistant ? 'Choose another assistant' : 'Choose in Android’s settings'} kind="quiet" onPress={() => { native.openAssistantSettings?.(); }} style={{ marginTop: space.m }} />
          {!status.assistant && <T as="small" tone="faint" style={{ marginTop: space.s }}>Under “Digital assistant app”. Only you can change it, and you can change it back there at any time.</T>}
        </Section>
      )}
      {!canBackground && <Section title="From anywhere"><T tone="soft">iPhone does not let an app wait for its own phrase in the background. Say “Hey Siri, talk to ORIVYN” instead, or put it on the Action Button: Settings, Action Button, Shortcut, then ORIVYN.</T></Section>}

      <Section title="Understanding you">
        <Chips label="You speak" value={v.language} onChange={(language) => void setVoice({ language })} options={[{ value: 'en', label: 'English' }, { value: 'hi', label: 'हिन्दी' }, { value: 'te', label: 'తెలుగు' }, { value: 'auto', label: 'A mix' }]} />
        <T tone="soft" style={{ marginTop: space.m }}>{way ? WAY[way] : 'Nothing can write down your words yet. Choose one of these:'}</T>
        {way === 'phone' && (v.language === 'hi' || v.language === 'te') && <T tone="bad" testID="voice-weak-model" style={{ marginTop: space.s }}>{`This model hardly understands ${v.language === 'hi' ? 'Hindi' : 'Telugu'}. Use the phone’s own recogniser or your hub.`}</T>}
        {canBackground && v.language !== 'auto' && !has(langs.installed) && has(langs.fetchable) && <Row title="Get the phone’s own recogniser" detail="Android downloads this language. Fastest, and shows the words live." onPress={() => { native.fetchDictation?.(locale); Alert.alert('Android is getting it', 'It is used as soon as it is there.'); }} />}
        {!models.includes('speech') && <Row title="Install a transcription model" detail="From 32 MB. Works without the internet." onPress={() => router.push('/settings/models')} />}
        {hub && <Toggle title="Let my hub write it down" detail="Better for Hindi and Telugu. The sound of each request, never the waiting before it, is sent to your own hub and not kept." value={v.viaHub} onChange={(viaHub) => void setVoice({ viaHub })} />}
        <Chips label="Wait for me when I pause" value={v.pause} onChange={(pause) => void setVoice({ pause })} options={[{ value: 600, label: 'Short' }, { value: 900, label: 'Normal' }, { value: 1500, label: 'Long' }]} />
        <Chips label="Keep listening after an answer" value={v.followUp} onChange={(followUp) => void setVoice({ followUp })} options={[{ value: 0, label: 'No' }, { value: 6, label: '6 s' }, { value: 12, label: '12 s' }]} />
      </Section>

      <Section title="Answers">
        <Toggle first title="Speak answers" value={v.speak} onChange={(speak) => void setVoice({ speak })} />
        <Toggle title="Sound when it starts to listen" value={v.chime} onChange={(chime) => void setVoice({ chime })} />
        <Chips label="Speed" value={v.rate} onChange={(rate) => void setVoice({ rate })} options={[{ value: 0.8, label: 'Slow' }, { value: 1, label: 'Normal' }, { value: 1.25, label: 'Fast' }]} />
        {voices.length > 1 && <Chips label="Voice" wrap={false} value={v.names[speech] ?? ''} onChange={(name) => void setVoice({ names: { ...v.names, [speech]: name || undefined } })} options={[{ value: '', label: 'Like the phone' }, ...voices.slice(0, 12).map((x, i) => ({ value: x.name, label: `${x.region} ${i + 1}` }))]} />}
        <Button title="Hear it" icon={Play} kind="plain" onPress={async () => { await native.speak(SAMPLE[speech], speech, v.names[speech] ?? null, v.rate); }} style={{ alignSelf: 'flex-start', marginTop: space.s }} />
      </Section>

      <Section title="What happens to the sound">
        <View style={{ gap: space.s }}>
          <T tone="soft">Orivy asks before it adds or changes anything. Deleting, calling, sending and sharing always need a tap on the screen. Payments are never made. Talk that is not a request is neither answered nor kept.</T>
          <T tone="soft">Waiting for the phrase: checked on this phone, piece by piece, and overwritten at once. It is never stored or sent.</T>
          <T tone="soft">Your request: kept in memory until it was written down, then erased. The words of a question are saved under Assistant, like typed ones.</T>
          <T tone="soft">On a locked phone ORIVYN takes down reminders, tasks, notes, expenses and timers, but reads nothing out and changes nothing that exists.</T>
          <T tone="soft">To stop: the switch above, “Stop listening” in the notification, or say “Hey Orivy, stop listening”.</T>
        </View>
      </Section>
    </Screen>
  );
}

const span = (ms: number) => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} days ${Math.floor((m % 1440) / 60)} h`; };
const BY: Record<string, string> = { call: 'a call', 'microphone taken': 'another app had the microphone', restarted: 'Android had restarted it', failed: 'the microphone did not answer', recording: 'the recorder' };
/** Whether it really listened, on this phone. Only the phone's own numbers. */
function Kept() {
  const status = useVoice((x) => x.status), r = native.voiceRecord?.();
  void status; // read again whenever that changes
  if (!r?.since) return null;
  const at = (x: number) => new Date(x).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <Section title="How it went" action="Start again" onAction={() => { native.clearVoiceRecord?.(); refreshStatus(); }}>
      <View testID="voice-record" style={{ gap: space.s }}>
        <T tone="soft">{`Since ${at(r.since)}: listened for ${span(r.listenedMs)}, heard “Hey Orivy” ${r.wakes === 1 ? 'once' : `${r.wakes} times`}.`}</T>
        {r.interrupted.length > 0 && <T tone="soft">{`Interrupted: ${r.interrupted.map((x) => `${BY[x.why] ?? x.why} (${x.times})`).join(', ')}. It came back by itself ${r.recovered === 1 ? 'once' : `${r.recovered} times`}.`}</T>}
        {r.asleepMs > 60_000 && <T tone="soft">{`The phone had put it to sleep for ${span(r.asleepMs)}.`}</T>}
        {r.ends > 0 && <T tone="due">{`ORIVYN was ended ${r.ends === 1 ? 'once' : `${r.ends} times`} while it should have listened. Last on ${at(r.lastEnd)}: ${r.lastEndWhy ?? 'the phone ended it'}.`}</T>}
      </View>
    </Section>
  );
}
