import { requireNativeModule } from 'expo-modules-core';

export interface OcrLine { text: string; confidence: number | null }
interface Native {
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
  speak(text: string, language: string): Promise<boolean>;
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
