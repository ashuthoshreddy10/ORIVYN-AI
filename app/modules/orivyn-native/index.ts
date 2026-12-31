import { requireNativeModule } from 'expo-modules-core';

export interface OcrLine { text: string; confidence: number | null }
export interface VoiceStatus {
  microphone: boolean; /** Wanted by the person, as the phone remembers it. */ background: boolean; /** The service with its notification runs. */ service: boolean; /** Waits for the phrase at this moment. */ waiting: boolean; /** The microphone is open. */ open: boolean; /** It is open, and gives nothing but perfect silence. */ deaf?: boolean;
  /** Another app has it, or Android gives this app only silence. */ silenced?: boolean; /** Why it does not listen now: "charging", "screen", "battery saver", "call", "recording", "microphone taken", "restarted", "failed". */ paused: string | null;
  assistant: boolean; assistantOffered: boolean; locked: boolean; dictation: boolean; unrestricted: boolean;
}
/** What became of the listening: numbers and dates only. Times in ms, 0 for never. */
export interface VoiceRecord { since: number; listenedMs: number; /** Android had put the phone to sleep. */ asleepMs: number; wakes: number; recovered: number; interrupted: { why: string; times: number }[]; ends: number; lastEnd: number; lastEndWhy: string | null }
interface VoiceNative {
  voiceStatus(): VoiceStatus;
  voiceTake(): { type: string; score?: number; why?: string }[];
  voiceConfigure(c: { threshold: number; endSilence: number; times: string; saver: boolean; chime: boolean; language: string }): void;
  /** Android only: the listening service. */
  voiceBackground?(on: boolean): boolean;
  /** Android only. */
  voiceRecord?(): VoiceRecord;
  clearVoiceRecord?(): void;
  /** The request is complete, although it has not become quiet. */
  earEnough(): void;
  earArm(): boolean;
  earDisarm(): void;
  earCapture(waitMs: number, live: boolean): Promise<void>;
  /** What the phone's own recogniser wrote down, null when it could not. */
  earWords(): Promise<string | null>;
  /** The utterance as 16-bit sound at 16 kHz, from memory. */
  earSound(): Promise<Uint8Array>;
  earDrop(): Promise<void>;
  earHold(why: string): void;
  earRelease(why: string): void;
  chime(start: boolean): void;
  /** `yes`: the word on the button that agrees. `options`: names to choose from instead. `ask`: the number of the question, which its buttons send back. */
  voiceShow(state: string, heard: string, say: string, question: string, yes: string, options: string[], ask: number): void;
  dictationLanguages(): Promise<{ installed: string[]; fetchable: string[] }>;
  fetchDictation?(language: string): void;
  openAssistantSettings?(): boolean;
  setTimer?(seconds: number, label: string): boolean;
  bringForward?(action: string): boolean;
  voices(language: string): Promise<{ name: string; region: string }[]>;
}
interface Native extends VoiceNative {
  addListener(name: 'orivy', to: (e: { type: string; id?: number; option?: number; score?: number; text?: string; why?: string; level?: number; on?: boolean }) => void): { remove(): void };
  /** Lines in reading order. */
  recognizeText(uri: string): Promise<OcrLine[]>;
  pdfPageCount(uri: string): Promise<number>;
  /** Renders one page (0-based) to a JPEG in the cache and returns its uri. */
  renderPdfPage(uri: string, page: number, width: number): Promise<string>;
  /** The system's own document scanner (Google's or Apple's). Resolves with page images, or an empty list when cancelled. Apple's ignores the limit. */
  scanDocument(maxPages: number): Promise<string[]>;
  /** Decodes any audio the phone can play to 16 kHz mono WAV in the cache. */
  toWav16k(uri: string): Promise<string>;
  /** iOS only: a JPEG copy, in the cache, of a photo in a format the hub cannot read. */
  toJpeg?(uri: string): Promise<string>;
  memory(): { totalMb: number; availableMb: number };
  canScheduleExactAlarms(): boolean;
  /** Android only: what was tapped on the widget or the quick settings tile ("record", "note", "home", "task/…"). Handed over once, and only for two minutes. */
  takeQuickAction?(): string | null;
  /** Android only: what the home screen widget shows. Kept only while a widget is placed. */
  setWidget?(json: string | null): boolean;
  hasWidget?(): boolean;
  offerWidget?(): boolean;
  offerRecordTile?(): Promise<boolean>;
  /** Reads aloud with a voice installed on the phone, never one that needs a server. Resolves true at the end, false when stopped. */
  speak(text: string, language: string, voice: string | null, rate: number): Promise<boolean>;
  stopSpeaking(): void;
  /** Reads events between two times. Android: asks for reading only, unlike expo-calendar. All-day events start and end at midnight UTC there. */
  calendarEvents(from: number, to: number): Promise<{ title: string; start: number; end: number; allDay: boolean; place: string }[]>;
  /** iOS only. */
  calendarAllowed?(): boolean;
  requestCalendar?(): Promise<boolean>;
  /** Android only: false on phones that run a 32-bit system, such as the Galaxy A13, even when their processor could do more. */
  is64Bit?(): boolean;
}
export default requireNativeModule<Native>('OrivynNative');
