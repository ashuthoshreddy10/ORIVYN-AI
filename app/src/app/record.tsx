import { AudioQuality, IOSOutputFormat, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState, type RecordingOptions } from 'expo-audio';
import { useRouter } from 'expo-router';
import { Mic, Pause, Square, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { routeFor } from '@/lib/app';
import { saveFiles } from '@/lib/capture';
import { useLeaveGuard } from '@/lib/hooks';
import { takeQuickRecord } from '@/lib/quick';
import { holdVoice } from '@/lib/voice';
import { font, space, useTheme } from '@/lib/theme';
import { Button, confirm, IconButton, Notice, problem, Screen, success, T } from '@/ui/kit';
import { clock } from '@/ui/parts';

/** Speech needs no more than 16 kHz mono; an hour is about 22 MB. */
const SPEECH: RecordingOptions = {
  extension: '.m4a', sampleRate: 16000, numberOfChannels: 1, bitRate: 48000, isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' }, ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.HIGH }, web: {},
};
const BARS = 36;

export default function Record() {
  const t = useTheme(), router = useRouter(), recorder = useAudioRecorder(SPEECH), state = useAudioRecorderState(recorder, 120);
  const [phase, setPhase] = useState<'idle' | 'recording' | 'paused' | 'saving' | 'denied'>('idle'), [levels, setLevels] = useState<number[]>([]);
  const active = phase === 'recording' || phase === 'paused';
  const [seen, setSeen] = useState(0);
  if (phase === 'recording' && state.durationMillis !== seen) { setSeen(state.durationMillis); setLevels((l) => [...l.slice(1 - BARS), Math.min(1, Math.max(0.04, ((state.metering ?? -60) + 55) / 50))]); }

  const begin = async () => {
    const p = await requestRecordingPermissionsAsync();
    if (!p.granted) return setPhase('denied');
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, allowsBackgroundRecording: true, shouldPlayInBackground: true });
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e) {
      console.warn('recorder', e);
      throw new Error('The microphone did not answer. Another app may be using it. Please try again.');
    }
    setPhase('recording');
  };
  // "Hey Orivy" lets go of the microphone while this screen is open, and says so in its notification.
  useEffect(() => { holdVoice(true); return () => holdVoice(false); }, []);
  // Opened from the widget or the tile: that tap was the request to record.
  const quick = useRef(begin);
  useEffect(() => { if (takeQuickRecord()) void quick.current().catch((e) => problem(e, 'The recording could not start')); }, []);
  const leave = useLeaveGuard(active || phase === 'saving', () => { if (phase !== 'saving') askDiscard(); });
  const finish = async (keep: boolean) => {
    const ms = Math.round(recorder.currentTime * 1000) || state.durationMillis;
    setPhase('saving');
    try {
      await recorder.stop();
      // Background recording stays allowed until the screen closes: on Android the recorder lets go of its service only while
      // it is, and with a service left behind the next recording does not start.
      await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: true, shouldPlayInBackground: false });
      if (!keep || !recorder.uri) return leave(() => router.back());
      const now = new Date(), title = `Recording, ${now.toLocaleDateString([], { day: 'numeric', month: 'long' })} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      const id = await saveFiles('voice', [{ uri: recorder.uri, name: `${title.replace(/[^\w ,-]/g, '.')}.m4a`, mime: 'audio/mp4', durationMs: ms }], title);
      success();
      leave(() => router.replace(`/item/${id}`));
    } catch (e) { problem(e, 'The recording could not be saved'); setPhase('idle'); }
  };
  function askDiscard() { void confirm('Discard this recording?', 'It has not been saved yet.', 'Discard').then((y) => { if (y) void finish(false); }); }
  const r = routeFor('speech');
  return (
    <Screen testID="record" title="" scroll={false}>
      <View style={{ flex: 1, paddingHorizontal: space.l + 4, justifyContent: 'space-between', paddingBottom: space.xxl }}>
        <View style={{ gap: space.s }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 26 }}>
            {phase === 'recording' && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: t.bad }} />}
            <T as="title" accessibilityLiveRegion="polite">{{ idle: 'Ready to record', recording: 'Recording', paused: 'Paused', saving: 'Saving', denied: 'The microphone is off' }[phase]}</T>
          </View>
          <T tone="soft">{phase === 'denied' ? 'Allow the microphone for ORIVYN in the system settings to record.' : r.to === 'wait' ? `The recording is kept on this phone. ${r.why}` : r.to === 'device' ? 'It will be transcribed on this phone.' : 'It will be transcribed on your hub.'}</T>
          {phase === 'idle' && <Notice>Tell people when you record them. In many places you need their consent.</Notice>}
        </View>
        <View style={{ alignItems: 'center', gap: space.xl }}>
          <T testID="record-time" accessibilityLabel={`Recorded ${clock(state.durationMillis)}`} style={{ fontFamily: font.regular, fontSize: 60, lineHeight: 70, letterSpacing: -2, fontVariant: ['tabular-nums'] }}>{clock(active || phase === 'saving' ? state.durationMillis : 0)}</T>
          {/* One drawing, not a view per bar: views would be laid out, and reported to screen readers, eight times a second. */}
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Svg width={BARS * 8} height={76}>
              <Path d={Array.from({ length: BARS }, (_, i) => levels[levels.length - BARS + i] ?? 0.04).map((v, i) => `M${i * 8 + 4} ${38 - v * 34}V${38 + v * 34 + 0.1}`).join('')} stroke={phase === 'recording' ? t.accent : t.line} strokeWidth={4} strokeLinecap="round" />
            </Svg>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xl }}>
          {phase === 'denied' ? <Button title="Open system settings" onPress={() => Linking.openSettings()} /> : !active ? (
            <Round label="Start recording" color={t.bad} onPress={() => void begin().catch((e) => problem(e, 'The recording could not start'))} disabled={phase === 'saving'}><Mic size={32} color={t.dark ? '#1A0D0B' : '#FFFFFF'} /></Round>
          ) : (
            <>
              <IconButton icon={Trash2} label="Discard" tone="soft" onPress={askDiscard} />
              <Round label="Stop and save" color={t.accent} onPress={() => void finish(true)}><Square size={26} color={t.onAccent} fill={t.onAccent} /></Round>
              <IconButton icon={phase === 'paused' ? Mic : Pause} label={phase === 'paused' ? 'Continue' : 'Pause'} tone="soft" onPress={() => { if (phase === 'paused') { recorder.record(); setPhase('recording'); } else { recorder.pause(); setPhase('paused'); } }} />
            </>
          )}
        </View>
      </View>
    </Screen>
  );
}
function Round({ label, color, onPress, disabled, children }: { label: string; color: string; onPress: () => void; disabled?: boolean; children: React.ReactNode }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ width: 84, height: 84, borderRadius: 42, backgroundColor: color, alignItems: 'center', justifyContent: 'center', opacity: pressed || disabled ? 0.7 : 1 })}>{children}</Pressable>;
}
