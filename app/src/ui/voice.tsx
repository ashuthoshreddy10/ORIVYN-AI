/** What Orivy Voice shows. Every word and movement here comes from the state the session is really in. */
import { requestRecordingPermissionsAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { AudioLines, Check, Hand, Mic, MicOff, Volume2, X } from 'lucide-react-native';
import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Linking, Platform, Pressable, ScrollView, View, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { specOf, type ActionName } from '@core/voice/actions';
import { isActive, type VoiceState } from '@core/voice/states';
import { trouble } from '@/lib/app';
import { radius, space, useTheme } from '@/lib/theme';
import { clearReply, enough, interrupt, refreshStatus, setVoice, stopTalking, talk, tellVoice, useVoice, wayOfWords } from '@/lib/voice';
import { Rich } from './conversation';
import { Button, confirm, IconButton, problem, T } from './kit';

const TITLE: Record<VoiceState, string> = {
  DISABLED: '', IDLE: '', ARMED: '', STOPPED: '', WAKE_WORD_DETECTED: 'Yes?', ACTIVATION_FEEDBACK: 'Yes?', LISTENING: 'I am listening', TRANSCRIBING: 'Writing it down', UNDERSTANDING: 'Thinking', PLANNING_ACTION: 'Thinking',
  AWAITING_CONFIRMATION: 'Shall I?', EXECUTING: 'Doing it', RESPONDING: 'Answering', FOLLOW_UP: 'Anything else?', INTERRUPTED: 'Paused', ERROR: 'That did not work',
};
const WHY: Record<string, string> = { call: 'A call has the microphone.', restarted: 'Android had stopped it. Open ORIVYN once to go on.', 'microphone taken': 'Another app has the microphone, or it is switched off in quick settings.', recording: 'The recorder has the microphone.', microphone: 'The microphone did not answer.', transcription: 'The words could not be written down. Check Orivy Voice in Settings.', understanding: 'Please try again.', action: 'Nothing was changed. Please try again.' };
/** What the button says that agrees. A deletion is named, so that nobody taps it away. */
const AGREE: Partial<Record<ActionName, string>> = { delete_task: 'Delete', delete_expense: 'Delete', dial: 'Open dialler', write_message: 'Open message', share_item: 'Choose who' };
/** Said instead of the label: two tasks may share their words. */
const NTH = ['the first', 'the second', 'the third', 'the fourth'];
const HEARS = new Set<VoiceState>(['LISTENING', 'FOLLOW_UP', 'AWAITING_CONFIRMATION']);
const WORKS = new Set<VoiceState>(['TRANSCRIBING', 'UNDERSTANDING', 'PLANNING_ACTION', 'EXECUTING']);

/** Starts a conversation by hand. Asks for the microphone the first time. */
export async function askToTalk(): Promise<void> {
  try {
    const p = await requestRecordingPermissionsAsync();
    refreshStatus();
    if (!p.granted) { if (!p.canAskAgain && (await confirm('The microphone is off', 'Allow the microphone for ORIVYN in the system settings to talk to it.', 'Open settings', false))) void Linking.openSettings(); return; }
    await talk();
  } catch (e) { trouble('voice', e); problem(e, 'Voice could not start'); }
}

/** Slides up over any screen for as long as a conversation runs. An answer to read stays until it is closed; "done" goes by itself, so that the panel does not lie over the tabs. */
export function VoicePanel() {
  const t = useTheme(), inset = useSafeAreaInsets(), router = useRouter(), view = useVoice((v) => v.view);
  const active = isActive(view.state), open = active || !!view.reply?.show || view.state === 'ERROR' || (view.state === 'INTERRUPTED' && view.cut);
  const failed = !active && (view.state === 'ERROR' || !!view.reply?.failed);
  const passing = !active && !!view.reply?.show && !failed && !view.reply.citations?.length && view.reply.show.length < 160;
  useEffect(() => {
    if (!passing) return;
    let gone = false;
    const timer = setTimeout(() => { void AccessibilityInfo.isScreenReaderEnabled().then((reads) => { if (!reads && !gone) clearReply(); }); }, 6000);
    return () => { gone = true; clearTimeout(timer); };
  }, [passing, view.reply]);
  // Felt as well as seen: the sound may be off, and the phone in a hand and not before the eyes.
  useEffect(() => { if (active) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); }, [active]);
  if (!open) return null;
  const { state, reply } = view, asks = state === 'AWAITING_CONFIRMATION', cut = state === 'INTERRUPTED' && view.cut;
  const deletes = view.acts.some((a) => a.startsWith('delete_')), agree = view.acts.length === 1 ? AGREE[view.acts[0]!] ?? 'Yes' : 'Yes';
  const close = () => { stopTalking(); clearReply(); };
  return (
    <Rise style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: t.raised, borderTopLeftRadius: radius.l, borderTopRightRadius: radius.l, borderTopWidth: 1, borderColor: t.line, paddingBottom: inset.bottom + space.m, paddingTop: space.s, elevation: 12, boxShadow: '0 -4px 24px rgba(0,0,0,0.14)' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingLeft: space.l + 4, paddingRight: space.s }}>
        {active && <Badge state={state} />}
        <T testID="voice-state" as="title" accessibilityLiveRegion="polite" style={{ flex: 1 }}>{failed ? TITLE.ERROR : cut ? TITLE.INTERRUPTED : !active ? 'Orivy' : view.hears && state === 'LISTENING' ? 'I hear you' : TITLE[state]}</T>
        <IconButton icon={X} label={active ? 'Stop' : 'Close'} onPress={close} />
      </View>
      <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ paddingHorizontal: space.l + 4, gap: space.m, paddingBottom: space.s }}>
        {active && <MicLine state={state} />}
        {cut && <T testID="voice-cut">{WHY[view.why] ?? 'The microphone is not free.'} The conversation was cut off. Whatever waited for your yes was not done.</T>}
        {!view.heard && state === 'LISTENING' && <T tone="faint">{wayOfWords() === 'live' ? 'Your words appear here as you speak.' : 'Your words appear here when you have finished.'}</T>}
        {!!view.heard && <T testID="voice-heard" tone="soft">“{view.heard}”</T>}
        {asks ? <T testID="voice-question" as="lead" accessibilityLiveRegion="assertive">{view.question}</T>
          : state === 'ERROR' && !reply?.show ? <T testID="voice-error" tone="bad">{WHY[view.why] ?? 'Please try again.'}</T>
            : !!reply?.show && !WORKS.has(state) && state !== 'LISTENING' && <View testID="voice-reply" accessibilityLiveRegion="polite"><Rich text={reply.show} citations={(reply.citations ?? []).filter((c) => c.kind !== 'suggestion')} /></View>}
        {asks && view.options.length > 0 && <View style={{ gap: space.s }}>{view.options.map((o, i) => <Button key={i} testID={`voice-option-${i + 1}`} title={`${i + 1}. ${o}`} kind="quiet" onPress={() => tellVoice(NTH[i]!)} />)}<Button title="None of them" kind="plain" onPress={() => tellVoice('no')} /></View>}
        {asks && !view.options.length && <>
          <T tone="soft">{`Say yes or no, or tap.${view.acts.length > 0 && view.acts.every((a) => specOf(a).undo) ? ' It can be undone afterwards.' : ''}`}</T>
          <View style={{ flexDirection: 'row', gap: space.s }}><Button testID="voice-yes" title={agree} icon={deletes ? undefined : Check} kind={deletes ? 'danger' : 'primary'} onPress={() => tellVoice('yes')} style={{ flex: 1 }} /><Button testID="voice-no" title="No" kind="quiet" onPress={() => tellVoice('no')} style={{ flex: 1 }} /></View>
        </>}
      </ScrollView>
      {active && <Wave state={state} />}
      {(view.hears || state === 'RESPONDING') && (
        <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l + 4, paddingTop: space.s }}>
          {view.hears ? <Button testID="voice-enough" title="That was all" icon={Check} kind="quiet" onPress={enough} style={{ flex: 1 }} /> : <Button testID="voice-interrupt" title="Interrupt" icon={Hand} kind="quiet" onPress={interrupt} style={{ flex: 1 }} />}
        </View>
      )}
      {!active && (
        <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l + 4, paddingTop: space.s }}>
          <Button title="Talk" icon={Mic} onPress={() => void askToTalk()} style={{ flex: 1 }} />
          {(state === 'ERROR' || (reply?.failed && view.why === 'transcription')) && <Button title="Voice settings" kind="quiet" onPress={() => { close(); router.push('/settings/voice'); }} style={{ flex: 1 }} />}
          {reply?.undo && <Button title="Undo" kind="quiet" onPress={() => { void undo(); }} style={{ flex: 1 }} />}
        </View>
      )}
    </Rise>
  );
}
/**
 * Comes up by a few points. It is in sight from the first moment and does not wait for the movement: the panel shows that the microphone
 * listens, and layout animations were seen not to start, which left it invisible.
 */
function Rise({ style, children }: { style: ViewStyle; children: ReactNode }) {
  const still = useReducedMotion(), y = useSharedValue(still ? 0 : 28);
  useEffect(() => { y.value = withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) }); }, [y]);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return <Animated.View testID="voice" style={[style, move]}>{children}</Animated.View>;
}
async function undo(): Promise<void> { await talk(); tellVoice('undo'); }

/** What the microphone does, as the phone reports it. The colour and the icon never say "listening" when it is closed. */
function MicLine({ state }: { state: VoiceState }) {
  const s = useVoice((v) => v.status), text = !s.open ? 'Microphone off' : s.deaf ? 'The microphone gives no sound' : HEARS.has(state) ? 'Microphone on: what you say is written down' : s.waiting ? 'Microphone on, only for “Hey Orivy”' : 'Microphone on';
  return <T testID="voice-mic" as="small" tone={s.open && !s.deaf && HEARS.has(state) ? 'accent' : 'soft'}>{text}</T>;
}
/** One sign for each thing it can be doing. The ring grows with the real level, and breathes while an open microphone hears nothing yet. */
function Badge({ state }: { state: VoiceState }) {
  const t = useTheme(), still = useReducedMotion(), level = useVoice((v) => v.level), speaks = useVoice((v) => v.speaking), open = useVoice((v) => v.status.open && !v.status.deaf), hears = open && HEARS.has(state) && !speaks;
  const breath = useSharedValue(0), size = useSharedValue(0);
  useEffect(() => { breath.value = hears && !still ? withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, true) : withTiming(0, { duration: 120 }); }, [hears, still, breath]);
  useEffect(() => { size.value = withTiming(hears ? level : 0, { duration: 90 }); }, [hears, level, size]);
  const ring = useAnimatedStyle(() => ({ opacity: 0.35 + breath.value * 0.4, transform: [{ scale: 1 + breath.value * 0.12 + size.value * 0.35 }] }));
  const Icon = speaks ? Volume2 : hears ? Mic : MicOff;
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
      {hears && <Animated.View style={[{ position: 'absolute', width: 36, height: 36, borderRadius: 18, backgroundColor: t.wash }, ring]} />}
      {WORKS.has(state) ? <ActivityIndicator color={t.accent} /> : <Icon size={20} color={hears || speaks ? t.accent : t.faint} />}
    </View>
  );
}

/** Bars that follow the real level of the microphone while it listens and of the phone's voice while that speaks, and one slow pulse while it works. */
function Wave({ state }: { state: VoiceState }) {
  const level = useVoice((v) => v.level), speaks = useVoice((v) => v.speaking), hears = HEARS.has(state) || speaks, works = WORKS.has(state);
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: space.s }}>
      {SHAPE.map((w, i) => <Bar key={i} size={hears ? 5 + level * w * 40 : 5} pulse={works} at={i} quiet={!speaks} />)}
    </View>
  );
}
const SHAPE = [0.35, 0.6, 0.85, 1, 0.75, 1, 0.8, 0.55, 0.3];
function Bar({ size, pulse, at, quiet }: { size: number; pulse: boolean; at: number; /** The phone itself does not speak: the bars are the person's voice. */ quiet: boolean }) {
  const t = useTheme(), still = useReducedMotion(), h = useSharedValue(5), o = useSharedValue(1);
  useEffect(() => { h.value = withTiming(size, { duration: 90 }); }, [size, h]);
  useEffect(() => { o.value = pulse && !still ? withRepeat(withTiming(0.25, { duration: 500 + at * 45, easing: Easing.inOut(Easing.quad) }), -1, true) : withTiming(1, { duration: 120 }); }, [pulse, still, at, o]);
  const style = useAnimatedStyle(() => ({ height: h.value, opacity: o.value }));
  return <Animated.View style={[{ width: 5, borderRadius: 3, backgroundColor: quiet ? t.accent : t.ink }, style]} />;
}

/** One line that says whether the microphone waits for the phrase. */
export function ListeningLine({ onPress, canStop }: { onPress?: () => void; canStop?: boolean }) {
  const t = useTheme(), s = useVoice((v) => v.status), view = useVoice((v) => v.view), text = (isActive(view.state) && TITLE[view.state]) || statusText(s, isActive(view.state)), on = (s.waiting && !s.deaf) || isActive(view.state), Icon = on ? AudioLines : MicOff;
  return (
    <Pressable testID="voice-status" disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : 'text'} accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m + 2, borderRadius: radius.m, backgroundColor: on ? t.wash : t.sunk }}>
      <Icon size={20} color={on ? t.accent : t.faint} />
      <T as="strong" tone={on ? 'accent' : 'soft'} style={{ flex: 1 }}>{text}</T>
      {canStop && <IconButton testID="voice-off" icon={MicOff} label="Stop listening for “Hey Orivy”" onPress={() => void setVoice({ on: false, background: false }).catch(problem)} />}
    </Pressable>
  );
}
type Status = Parameters<Parameters<typeof useVoice>[0]>[0]['status'];
export function statusText(s: Status, talking: boolean): string {
  if (talking) return 'In a conversation';
  if (s.waiting && s.deaf) return 'The microphone gives no sound. Is it switched off in quick settings?';
  if (s.waiting) return s.service ? 'Listening for “Hey Orivy”, also in the background' : 'Listening for “Hey Orivy” while ORIVYN is open';
  if (!s.microphone) return 'Not listening. The microphone is not allowed.';
  const why: Record<string, string> = { charging: 'Not listening until the phone charges', screen: 'Not listening until the screen is on', 'battery saver': 'Paused by the battery saver', call: 'Paused during the call', recording: 'Paused while ORIVYN records', 'microphone taken': 'Paused. Another app has the microphone, or it is switched off in quick settings', restarted: 'Paused. Android had stopped it. It goes on now that ORIVYN is open', failed: 'Not listening. The microphone did not answer. It is tried again by itself' };
  return (s.paused && why[s.paused]) || 'Not listening';
}
export const canBackground = Platform.OS === 'android';
