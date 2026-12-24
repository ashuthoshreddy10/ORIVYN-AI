import { requireNativeModule } from 'expo-modules-core';

export interface OcrLine { text: string; confidence: number | null }
interface Native {
  /** Lines in reading order. */
  recognizeText(uri: string): Promise<OcrLine[]>;
  pdfPageCount(uri: string): Promise<number>;
  /** Renders one page (0-based) to a JPEG in the cache and returns its uri. */
  renderPdfPage(uri: string, page: number, width: number): Promise<string>;
  /** Google's on-device document scanner. Resolves with page images, or an empty list when cancelled. */
  scanDocument(maxPages: number): Promise<string[]>;
  /** Decodes any audio the phone can play to 16 kHz mono WAV in the cache. */
  toWav16k(uri: string): Promise<string>;
  memory(): { totalMb: number; availableMb: number };
  canScheduleExactAlarms(): boolean;
}
export default requireNativeModule<Native>('OrivynNative');
