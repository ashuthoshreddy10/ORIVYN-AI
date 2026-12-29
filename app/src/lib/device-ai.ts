/** Models and readers that run on the phone itself. Nothing in this file uses the network. */
import { File } from 'expo-file-system';
import { initLlama, type LlamaContext } from 'llama.rn';
import { initWhisper } from 'whisper.rn/index';
import type { ChatMessage, DocumentParser, EmbeddingProvider, LLMProvider, LocalFile, OCRProvider, Parsed, Segment, SpeechToTextProvider } from '@core/ai';
import { fileType, parseTextFile, phoneReads } from '@core/documents';
import { encodeVector } from '@core/vector';
import { HINT } from '@core/voice/hint';
import native from '@native';
import { modelPath } from './models';

const path = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''));
const IDLE_MS = 90_000;

/** Loads a model on first use and frees its memory when it has not been used for a while. */
class Slot<T> {
  private value: Promise<T> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly load: () => Promise<T>, private readonly free: (v: T) => Promise<unknown>) {}
  /** Uses are strictly one after another: a llama.cpp context can only do one thing at a time. */
  use<R>(fn: (v: T) => Promise<R>): Promise<R> {
    const run = this.queue.then(async () => {
      if (this.timer) clearTimeout(this.timer);
      this.value ??= this.load();
      let v: T;
      try { v = await this.value; } catch (e) { this.value = null; throw e; }
      try { return await fn(v); } finally { this.timer = setTimeout(() => void this.release(), IDLE_MS); }
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
  release(): Promise<void> {
    const run = this.queue.then(async () => { const v = this.value; this.value = null; if (v) await this.free(await v).catch(() => undefined); });
    this.queue = run.catch(() => undefined);
    return run;
  }
}
const model = (role: 'embed' | 'chat') => { const m = modelPath(role); if (!m) throw new Error('This model is not installed.'); return path(m.uri); };
const chat = new Slot<LlamaContext>(() => initLlama({ model: model('chat'), n_ctx: 4096, n_batch: 512, n_threads: 4, n_gpu_layers: 0, use_mmap: true }), (c) => c.release());
const embedder = new Slot<LlamaContext>(() => initLlama({ model: model('embed'), embedding: true, pooling_type: 'cls', n_ctx: 512, n_batch: 512, n_ubatch: 512, n_threads: 4, n_gpu_layers: 0, use_mmap: true }), (c) => c.release());
export const releaseModels = () => Promise.all([chat.release(), embedder.release()]);

let background: LlamaContext | null = null; // extraction that a question may interrupt

export const deviceLLM: LLMProvider = {
  place: 'device', label: 'On this phone', budget: 3600,
  async *stream(messages: ChatMessage[], maxTokens: number, signal?: AbortSignal) {
    void background?.stopCompletion();
    const queue: string[] = [];
    let wake: (() => void) | null = null, done = false, failure: unknown = null;
    const poke = () => { wake?.(); wake = null; };
    const work = chat.use(async (c) => {
      const stop = () => void c.stopCompletion();
      signal?.addEventListener('abort', stop);
      try {
        if (!signal?.aborted) await c.completion({ messages, n_predict: maxTokens, temperature: 0, enable_thinking: false, jinja: true } as Parameters<LlamaContext['completion']>[0], (t) => { if (t.token) { queue.push(t.token); poke(); } });
      } finally { signal?.removeEventListener('abort', stop); }
    }).catch((e: unknown) => { failure = e; }).finally(() => { done = true; poke(); });
    for (;;) {
      while (queue.length) yield queue.shift()!;
      if (done) break;
      await new Promise<void>((r) => { wake = r; if (queue.length || done) poke(); });
    }
    await work;
    if (failure) throw failure;
    if (signal?.aborted) throw new Error('stopped');
  },
  json: (messages, schema, maxTokens) => chat.use(async (c) => {
    background = c;
    try {
      const r = await c.completion({ messages, n_predict: maxTokens, temperature: 0, enable_thinking: false, jinja: true, response_format: { type: 'json_schema', json_schema: { strict: true, schema } } } as Parameters<LlamaContext['completion']>[0]);
      if (r.interrupted) throw new Error('interrupted');
      return JSON.parse(r.text) as unknown;
    } finally { background = null; }
  }),
};

// Must match hub/orivyn/ai.py: same model, same query prefix, same packing. Otherwise vectors could not be compared.
const QUERY = 'Represent this sentence for searching relevant passages: ';
export const deviceEmbedder: EmbeddingProvider = {
  place: 'device', model: 'bge-small-en-v1.5',
  embed: (texts, query) => embedder.use(async (c) => {
    const out: string[] = [];
    for (const t of texts) {
      let text = (query ? QUERY : '') + t.slice(0, 1500);
      const { tokens } = await c.tokenize(text);
      if (tokens.length > 500) text = text.slice(0, Math.floor((text.length * 490) / tokens.length));
      out.push(encodeVector((await c.embedding(text)).embedding));
    }
    return out;
  }),
};

export const deviceSpeech: SpeechToTextProvider = {
  async transcribe(file) {
    const m = modelPath('speech');
    if (!m) throw new Error('This model is not installed.');
    const wav = await native.toWav16k(file.uri);
    const ctx = await initWhisper({ filePath: path(m.uri), useGpu: false });
    try {
      const r = await ctx.transcribe(path(wav), { language: 'auto', maxThreads: 4 }).promise;
      const segments = r.segments.map((s): Segment => ({ text: s.text.trim(), page: null, section: null, source: 'transcript', confidence: null, t0: s.t0 * 10, t1: s.t1 * 10 }))
        .filter((s) => /\p{L}/u.test(s.text) && !/^\s*[[(].*[\])]\s*$/.test(s.text)); // "[BLANK_AUDIO]", "(music)"
      return { segments, pages: null, lang: r.language || null };
    } finally {
      await ctx.release().catch(() => undefined);
      const f = new File(wav); if (f.exists) f.delete();
    }
  },
};

const hearing = new Slot(() => { const m = modelPath('speech'); if (!m) throw new Error('This model is not installed.'); return initWhisper({ filePath: path(m.uri), useGpu: false }); }, (c) => c.release());
/** One spoken request, 16-bit sound at 16 kHz. The model stays loaded for a moment, so that a follow-up is quick. */
export const hearOnPhone = (sound: Uint8Array, lang: string | null): Promise<string> => hearing.use(async (c) => {
  // Whisper needs a second of sound to work with.
  const padded = new Uint8Array(Math.max(sound.byteLength, 38_400));
  padded.set(sound);
  const r = await c.transcribeData(padded.buffer, { language: lang ?? 'auto', maxThreads: 4, prompt: HINT[lang ?? ''] }).promise;
  padded.fill(0);
  return r.segments.map((s) => s.text.trim()).filter((s) => /\p{L}|\d/u.test(s) && !/^\s*[[(].*[\])]\s*$/.test(s)).join(' ');
});

const lines = async (uri: string, page: number | null): Promise<Segment[]> => {
  const found = await native.recognizeText(uri);
  const out: Segment[] = [];
  for (const l of found) { // neighbouring lines form one passage
    const last = out[out.length - 1];
    if (last && last.text.length < 500) { last.text += `\n${l.text}`; last.confidence = Math.min(last.confidence ?? 1, l.confidence ?? 1); } else out.push({ text: l.text, page, section: null, source: 'ocr', confidence: l.confidence, t0: null, t1: null });
  }
  return out;
};
export const deviceOcr: OCRProvider = { recognize: async (f) => ({ segments: await lines(f.uri, null), pages: 1, lang: null }) };

const MAX_PAGES = 40;
export const deviceParser: DocumentParser = {
  supports: (mime, name) => phoneReads(fileType(name, mime)),
  async parse(f: LocalFile): Promise<Parsed> {
    const type = fileType(f.name, f.mime);
    if (type === 'image') return deviceOcr.recognize(f);
    if (type !== 'pdf') return parseTextFile(type, await new File(f.uri).bytes());
    const pages = await native.pdfPageCount(f.uri), segments: Segment[] = [];
    for (let p = 0; p < Math.min(pages, MAX_PAGES); p++) {
      const image = await native.renderPdfPage(f.uri, p, 1600);
      try { segments.push(...await lines(image, p + 1)); } finally { new File(image).delete(); }
    }
    return { segments, pages, lang: null };
  },
};
