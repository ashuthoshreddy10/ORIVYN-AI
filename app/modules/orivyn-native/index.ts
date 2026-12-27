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
  /** Android only: false on phones that run a 32-bit system, such as the Galaxy A13, even when their processor could do more. */
  is64Bit?(): boolean;
}
export default requireNativeModule<Native>('OrivynNative');
