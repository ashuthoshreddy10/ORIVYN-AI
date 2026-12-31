/** The languages ORIVYN reads. Told apart by their script, which needs no model and does not guess. */
export type Language = 'en' | 'hi' | 'te';
const SCRIPT: [Exclude<Language, 'en'>, RegExp][] = [['te', /[\u0C00-\u0C7F]/g], ['hi', /[\u0900-\u097F]/g]];

/** The language most of the letters belong to. */
export function languageOf(text: string): Language {
  const latin = text.match(/[a-z]/gi)?.length ?? 0;
  const [best, n] = SCRIPT.map(([l, r]) => [l, text.match(r)?.length ?? 0] as const).sort((a, b) => b[1] - a[1])[0]!;
  return n > latin ? best : 'en';
}
export const isIndic = (text: string): boolean => /[\u0900-\u097F\u0C00-\u0C7F]/.test(text);

/** What a voice should say: no source numbers, no marks. */
export const forSpeech = (text: string): string => text.replace(/\s*\[\d+\]/g, '').replace(/\*\*/g, '').replace(/^\s*[-*•]\s+/gm, '').replace(/([^.!?:।\n])\n/g, '$1.\n').trim();
