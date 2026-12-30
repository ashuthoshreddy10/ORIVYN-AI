/** Orivy Voice in the running app: connects the session (core/voice) to the microphone, the voice and the screens. */
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { converse, startConversation } from '@core/assistant';
import type { Language } from '@core/language';
import type { ActionName } from '@core/voice/actions';
import { Brain, type Outside } from '@core/voice/brain';
import { NoEngine, START, VoiceSession, type EarEvent, type Ears, type Interruption, type View } from '@core/voice/session';
import { isActive } from '@core/voice/states';
import native from '@native';
import { chatModel, embedder, getHub, getRepo, getState, originalUri, saveSettings, start, timed, trouble, type VoiceSettings } from './app';
import { readEvents } from './calendar';
import { hearOnPhone } from './device-ai';
import { modelPath } from './models';
import { askRecord } from './quick';

/** How sure the engine must be. Measured in docs/ORIVY_VOICE_TEST_RESULTS.md. */
export const THRESHOLD = { calm: 0.7, normal: 0.5, keen: 0.3 } as const;
/** What the button says that agrees. A deletion is named, so that nobody taps it away. */
const AGREE: Partial<Record<ActionName, string>> = { delete_task: 'Delete', delete_expense: 'Delete', dial: 'Open dialler', write_message: 'Open message', share_item: 'Choose who' };
export const agreeing = (v: View): string => (v.acts.length === 1 ? AGREE[v.acts[0]!] ?? 'Yes' : 'Yes');
const TAG: Record<Language, string> = { en: 'en-US', hi: 'hi-IN', te: 'te-IN' };
export interface Live { view: View; level: number; /** The phone's voice is heard at this moment. */ speaking: boolean; /** What the phone reports, not what was asked for. */ status: ReturnType<typeof native.voiceStatus> }
let live: Live = { view: START, level: 0, speaking: false, status: native.voiceStatus() };
const listeners = new Set<() => void>();
const set = (x: Partial<Live>) => { live = { ...live, ...x }; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useVoice<T>(pick: (v: Live) => T): T { return useSyncExternalStore(subscribe, () => pick(live)); }
export const refreshStatus = (): void => set({ status: native.voiceStatus() });

const mine = (): VoiceSettings => getState().settings.voice;
const visible = () => AppState.currentState === 'active';
let appLocked = false;
/** The app's own lock. While it is closed, voice treats everything as on a locked phone. */
export const setAppLocked = (x: boolean): void => { appLocked = x; if (!x) runWaiting(); };

// --- things that need a screen ------------------------------------------------------------------------------------------

let waiting: { run: () => unknown; at: number } | null = null;
let go: ((route: string) => void) | null = null;
export const setOpener = (f: ((route: string) => void) | null): void => { go = f; runWaiting(); };
function runWaiting(): void {
  if (!waiting || !visible() || appLocked || !go) return;
  const w = waiting;
  waiting = null;
  if (Date.now() - w.at < 120_000) void Promise.resolve(w.run()).catch((e: unknown) => trouble('voice, open', e));
}
/** Does something that needs ORIVYN on the screen. False when it waits in a notification instead. */
async function onScreen(what: string, run: () => unknown): Promise<boolean> {
  if (visible() && !appLocked && go) { await run(); return true; }
  waiting = { run, at: Date.now() };
  // Android lets the phone's assistant open a screen from the background, and nobody else.
  if (native.voiceStatus().assistant && native.bringForward?.('resume')) return true;
  await Notifications.scheduleNotificationAsync({ content: { title: what, body: 'Tap to open it in ORIVYN.', data: { resume: true } }, trigger: null });
  return false;
}

const outside: Outside = {
  open: (route) => onScreen('Ready to open', () => go!(route)),
  record: () => onScreen('Ready to record', () => { askRecord(); go!('/record'); }),
  async timer(minutes) {
    const seconds = Math.round(minutes * 60);
    if ((visible() || live.status.assistant) && native.setTimer?.(seconds, 'ORIVYN')) return;
    if (!(await Notifications.getPermissionsAsync()).granted) throw new Error('Notifications are off, so a timer could not reach you.');
    await Notifications.scheduleNotificationAsync({ content: { title: 'Time is up', body: `Your timer of ${minutes >= 1 ? `${Math.round(minutes)} min` : `${seconds} s`} has ended.`, sound: true }, trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds, channelId: 'reminders' } });
  },
  // The dialler and the messages app open with the text filled in. Calling and sending stay a tap by the person.
  dial: (phone) => onScreen('Ready to call', () => Linking.openURL(`tel:${encodeURIComponent(phone)}`)),
  message: (body) => onScreen('Your message is ready', () => Linking.openURL(Platform.OS === 'ios' ? `sms:&body=${encodeURIComponent(body)}` : `sms:?body=${encodeURIComponent(body)}`)),
  async share(id) {
    const [att] = await getRepo().list('attachment', 'item_id = ?', [id], 'ORDER BY ord LIMIT 1');
    if (!att) return onScreen('Ready to share', () => go!(`/item/${id}`));
    const uri = await originalUri(att.id);
    return onScreen('Ready to share', () => Sharing.shareAsync(uri, { mimeType: att.mime }));
  },
  async stopListening() { await setVoice({ on: false, background: false }); },
};

// --- words --------------------------------------------------------------------------------------------------------------

let dictation: string[] = [];
/** Languages that Android can write down on this phone, live. */
export async function dictationLanguages(): Promise<{ installed: string[]; fetchable: string[] }> {
  const found = await native.dictationLanguages();
  dictation = found.installed;
  return found;
}
const tag = () => TAG[mine().language === 'auto' ? 'en' : mine().language as Language];
const dictates = () => mine().language !== 'auto' && dictation.some((x) => x.toLowerCase().replace('_', '-') === tag().toLowerCase());
/** How a spoken request becomes words at this moment, for the settings screen. The same order is used below. */
export function wayOfWords(): 'live' | 'phone' | 'hub' | null {
  if (dictates()) return 'live';
  if (mine().viaHub && hubHears()) return 'hub';
  return modelPath('speech') ? 'phone' : null;
}
const hubHears = () => !!getHub() && getState().settings.mode === 'auto' && getState().online && !!getState().status?.speech.available;

async function transcript(signal: AbortSignal): Promise<string> {
  const lang = mine().language === 'auto' ? null : mine().language as Language;
  const live = dictates() ? await timed('Voice: words, live', () => native.earWords()) : null;
  if (live) return live; // nothing, although somebody spoke: the next way may do better
  const sound = await native.earSound();
  try {
    if (sound.byteLength < 6400) return '';
    if (mine().viaHub && hubHears()) {
      try { return await timed('Voice: words, on the hub', () => getHub()!.speech(sound, lang, signal)); } catch (e) { if (signal.aborted) return ''; trouble('voice, hub', e); }
    }
    if (!modelPath('speech') && live !== null) return '';
    if (!modelPath('speech')) throw new NoEngine('Speech recognition is not set up.');
    return await timed('Voice: words, on this phone', () => hearOnPhone(sound, lang));
  } finally { sound.fill(0); }
}

const ears: Ears = {
  async arm() {
    const s = native.voiceStatus();
    if (!s.microphone) return false;
    if (Platform.OS === 'android' && mine().background) { if (!s.service && !(visible() && native.voiceBackground?.(true))) return false; } else if (!visible()) { native.earDisarm(); return false; }
    return native.earArm();
  },
  async disarm() { native.earDisarm(); },
  capture: (wait) => native.earCapture(wait, dictates()),
  transcript,
  drop: () => native.earDrop(),
  async chime(kind) { native.chime(kind === 'start'); },
};

// --- one session for the app --------------------------------------------------------------------------------------------

let conversation: { id: string; at: number } | null = null;
let session: VoiceSession | null = null;
function theSession(): VoiceSession {
  if (session) return session;
  const brain = new Brain({
    repo: getRepo(), outside, llm: chatModel, embedder, trouble,
    events: () => (getState().settings.calendar ? readEvents : undefined),
    async standing() {
      const s = getState().settings;
      return { locked: native.voiceStatus().locked || (s.lock && (appLocked || !visible())), askFirst: s.voice.askFirst, currency: s.currency, name: s.name };
    },
    async ask(question, signal) {
      const repo = getRepo();
      // Follow-up questions belong to one conversation, which can be read again under Assistant.
      if (!conversation || Date.now() - conversation.at > 5 * 60_000 || !(await repo.get('conversation', conversation.id))) conversation = { id: await startConversation(repo, question), at: 0 };
      conversation.at = Date.now();
      return (await timed('Voice: answer', () => converse(question, conversation!.id, { repo, llm: chatModel(), embedder: embedder(), events: getState().settings.calendar ? readEvents : undefined, signal }))).answer;
    },
  });
  session = new VoiceSession(brain, ears, {
    say: (text, lang) => native.speak(text, lang, mine().names[lang] ?? null, mine().rate),
    hush: () => native.stopSpeaking(),
  }, () => ({ wake: mine().on, speak: mine().speak, followUpMs: mine().followUp * 1000 }), (view) => {
    // Words that come in live change the view many times a second; the phone is asked about its microphone only when the state changes.
    set({ view, ...(view.state === live.view.state ? {} : { status: native.voiceStatus() }), ...(isActive(view.state) ? {} : { level: 0 }) });
    // The phone's own panel calls whatever is left at the end "Done", which a failure is not.
    native.voiceShow(!isActive(view.state) && view.reply?.failed ? 'ERROR' : view.state, view.heard, view.reply?.show ?? '', view.question, agreeing(view), view.options, view.ask);
  }, trouble);
  return session;
}
const configure = () => { const v = mine(); native.voiceConfigure({ threshold: THRESHOLD[v.sensitivity], endSilence: v.pause, times: v.times, saver: v.saver, chime: v.chime, language: tag() }); };

let ready: Promise<VoiceSession> | null = null;
/** Safe to call from the app and from the background task that the wake phrase starts. */
export function startVoice(): Promise<VoiceSession> {
  ready ??= (async () => {
    await start();
    configure();
    const s = theSession();
    if (Platform.OS === 'android') await dictationLanguages().catch(() => undefined);
    // The notification's button may have turned it off while the app was asleep.
    if (Platform.OS === 'android' && mine().background && !native.voiceStatus().background) await saveSettings({ voice: { ...mine(), background: false, on: false } });
    const early = native.voiceTake(); // what woke the app
    if (early.length) { await s.enable(); early.forEach(handle); } else await s.enable();
    return s;
  })().catch((e: unknown) => { ready = null; throw e; });
  return ready;
}

type NativeEvent = { type: string; id?: number; option?: number; score?: number; text?: string; why?: string; level?: number; on?: boolean };
function handle(e: NativeEvent): void {
  const s = theSession();
  if (e.type === 'level') return set({ level: e.level ?? 0 });
  if (e.type === 'speaking') return set({ speaking: !!e.on, level: e.level ?? 0 });
  if (e.type === 'quick') return; // see lib/quick.ts
  if (e.type === 'cancel') return void s.stop();
  if (e.type === 'answer') return void s.tell(e.text ?? '');
  if (e.type === 'approve') return void s.approve(e.id ?? 0, e.option);
  if (e.type === 'status') { refreshStatus(); return void s.refresh(); }
  if (e.type === 'closed') void saveSettings({ voice: { ...mine(), on: false, background: false } });
  void s.on({ ...e, why: e.why as Interruption } as EarEvent).catch((x: unknown) => trouble('voice', x));
  if (e.type !== 'partial' && e.type !== 'speechStart') refreshStatus();
}
native.addListener('orivy', (e: NativeEvent) => { void startVoice().then(() => handle(e), () => undefined); });
AppState.addEventListener('change', (x) => {
  if (!session) return;
  refreshStatus();
  if (x === 'active') { runWaiting(); revive(); void session.refresh(); }
  // Also as the phone's assistant: its panel opens over other apps, when ORIVYN has long been left.
  else if (x === 'background' && !live.status.service) void session.stop().then(() => session!.refresh());
});

/** Android gives the microphone to a service only when it was started from the screen. One that Android had to start again by itself hears nothing until then. */
function revive(): void {
  const s = native.voiceStatus();
  if (Platform.OS !== 'android' || !mine().on || !mine().background || !s.background || !s.microphone || (s.service && !s.silenced && s.paused !== 'restarted' && s.paused !== 'failed')) return;
  native.voiceBackground?.(true); refreshStatus();
}

/** Resolves when no conversation is running, so that Android may put the app back to sleep. */
export async function untilQuiet(): Promise<void> {
  await startVoice();
  const calm = () => !isActive(live.view.state);
  // The event that started this may still be on its way.
  await new Promise((r) => setTimeout(r, 1500));
  if (!calm()) await new Promise<void>((done) => { const off = subscribe(() => { if (calm()) { off(); done(); } }); });
}

export async function talk(): Promise<void> { conversation = null; await (await startVoice()).begin('touch'); }
/** A request that is words already, from Siri or a shortcut. It goes the same way, with the same questions, as one after the wake phrase. */
export async function request(text: string): Promise<void> { await talk(); void session?.tell(text, false); }
/** The button that agrees to question `id` and to no other, or a name under "Which one?". */
export const approve = (id: number, option = 0): void => void session?.approve(id, option);
/** "That was all": does not wait for silence, which may not come where a television runs. */
export const enough = (): void => native.earEnough();
/** Cuts the answer short and listens again. */
export const interrupt = (): void => void session?.begin('touch');
export const stopTalking = (): void => void session?.stop();
export const tellVoice = (text: string): void => void session?.tell(text);
export const clearReply = (): void => set({ view: { ...live.view, reply: null, heard: '' } });

export async function setVoice(patch: Partial<VoiceSettings>): Promise<void> {
  await saveSettings({ voice: { ...mine(), ...patch } });
  configure();
  if (patch.background !== undefined || patch.on !== undefined) native.voiceBackground?.(mine().on && mine().background);
  await (await startVoice()).refresh();
  refreshStatus();
}
/** The recorder of the app needs the microphone for itself. */
export const holdVoice = (on: boolean): void => { if (on) native.earHold('recording'); else native.earRelease('recording'); refreshStatus(); };
