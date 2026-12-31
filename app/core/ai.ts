export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }
export type Place = 'device' | 'hub' | 'external';

export interface LLMProvider {
  readonly place: Place;
  readonly label: string;
  /** Largest prompt worth sending, in characters. Small on-device models slow down sharply beyond this. */
  readonly budget: number;
  stream(messages: ChatMessage[], maxTokens: number, signal?: AbortSignal): AsyncIterable<string>;
  json(messages: ChatMessage[], schema: object, maxTokens: number): Promise<unknown>;
}
export interface EmbeddingProvider { readonly place: Place; readonly model: string; embed(texts: string[], query: boolean): Promise<string[]> }
export interface Segment { text: string; page: number | null; section: string | null; source: 'text' | 'ocr' | 'transcript' | 'table'; confidence: number | null; t0: number | null; t1: number | null }
export interface Parsed { segments: Segment[]; pages: number | null; lang: string | null }
export interface LocalFile { uri: string; name: string; mime: string }
/** OCR for images and scanned pages. */
export interface OCRProvider { recognize(file: LocalFile): Promise<Parsed> }
export interface SpeechToTextProvider { transcribe(file: LocalFile): Promise<Parsed> }
export interface DocumentParser { supports(mime: string, name: string): boolean; parse(file: LocalFile): Promise<Parsed> }

export type Mode = 'auto' | 'device';
export interface Capabilities {
  mode: Mode;
  hub: { connected: boolean; online: boolean; llm: boolean; llmPlace: 'hub' | 'external'; allowExternal: boolean };
  /** `tight`: a language model is installed, but too little memory is free to run it. `noLlm`: this phone cannot run one at all. */
  device: { llm: boolean; speech: boolean; ocr: boolean; tight?: boolean; noLlm?: boolean };
  freeMemoryMb: number;
}
export type Work = 'chat' | 'extract' | 'speech' | 'document' | 'image';
export type Route = { to: Place; why: string } | { to: 'wait'; why: string };

/** One place decides where work runs. It never picks a destination the user has not allowed. */
export function route(work: Work, c: Capabilities, deviceCanParse = true): Route {
  const hubUsable = c.mode === 'auto' && c.hub.connected && c.hub.online;
  const need = work === 'chat' || work === 'extract';
  const device = need ? c.device.llm : work === 'speech' ? c.device.speech : work === 'image' ? c.device.ocr : deviceCanParse;
  if (hubUsable) {
    if (!need) return { to: 'hub', why: 'Your hub reads files more accurately.' };
    if (c.hub.llm && c.hub.llmPlace === 'hub') return { to: 'hub', why: 'Answered by the model on your hub.' };
    if (c.hub.llm && c.hub.allowExternal && !device) return { to: 'external', why: 'Sent through your hub to the AI provider you allowed.' };
  }
  if (device) return { to: 'device', why: c.mode === 'device' ? 'You chose to keep everything on this phone.' : 'Your hub is not reachable, so this runs on the phone.' };
  if (need && c.device.tight) return { to: 'wait', why: 'Too little memory is free to run the model on this phone.' };
  if (need && c.device.noLlm && !(c.mode === 'auto' && c.hub.connected)) return { to: 'wait', why: c.mode === 'device' ? 'This phone cannot run a language model. A hub can, if you allow one in Settings.' : 'This phone cannot run a language model. Connect a hub for written answers.' };
  if (c.mode === 'device') return { to: 'wait', why: need ? 'Install a language model to run this on the phone.' : work === 'speech' ? 'Install a speech model to transcribe on the phone.' : 'This file type can only be read by a hub.' };
  return { to: 'wait', why: c.hub.connected ? 'Waiting for your hub.' : 'Connect a hub or install a model on the phone.' };
}
