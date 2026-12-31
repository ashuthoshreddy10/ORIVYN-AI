/** The running app: one place that owns the database, the hub connection and the background work. Screens only read its state. */
import { fetch as streamingFetch } from 'expo/fetch';
import * as Network from 'expo-network';
import { AppState } from 'react-native';
import { useSyncExternalStore } from 'react';
import { route, type Capabilities, type EmbeddingProvider, type LLMProvider, type Mode, type Route, type Work } from '@core/ai';
import { fileType, phoneReads } from '@core/documents';
import { recordProblem, recordTime } from '@core/diagnostics';
import { repairCurrencies } from '@core/money';
import { Hub, HubEmbedder, HubError, HubLLM, type AiStatus, type Session } from '@core/hub';
import { TO_EMBED, embedPending, enrich, repairPassages, reviewPending, storeParsed } from '@core/pipeline';
import { Repo } from '@core/repo';
import { SyncEngine } from '@core/sync';
import native from '@native';
import { deviceEmbedder, deviceLLM, deviceParser, deviceSpeech, releaseModels } from './device-ai';
import { installedModels, runsLlama } from './models';
import { refreshNotifications } from './notify';
import { refreshWidget } from './quick';
import { clearCache, deviceFiles, idVault, loadSession, localFile, openDb, saveSession } from './storage';

/** Orivy Voice. Everything that opens the microphone by itself is off until the person turns it on. */
export interface VoiceSettings {
  /** Answers to "Hey Orivy". */ on: boolean; /** Android: also while ORIVYN is not on the screen. */ background: boolean; sensitivity: 'calm' | 'normal' | 'keen'; times: 'always' | 'charging' | 'screen'; /** Pauses with the battery saver. */ saver: boolean;
  /** Seconds it keeps listening after an answer. */ followUp: number; /** Milliseconds of silence that end a request. */ pause: number; speak: boolean; rate: number; names: Partial<Record<'en' | 'hi' | 'te', string>>; chime: boolean;
  language: 'auto' | 'en' | 'hi' | 'te'; /** Sound of a request may go to the person's own hub. */ viaHub: boolean;
}
const VOICE: VoiceSettings = { on: false, background: false, sensitivity: 'normal', times: 'always', saver: true, followUp: 6, pause: 900, speak: true, rate: 1, names: {}, chime: true, language: 'en', viaHub: false };

export interface Settings {
  name: string; mode: Mode; theme: 'system' | 'light' | 'dark'; onboarded: boolean; lock: boolean; currency: string; hour: number; morning: boolean; /** Show events of the phone's calendar. */ calendar: boolean; /** Sunday evening, a look back. */ weekly: boolean;
  voice: VoiceSettings;
  sections: Record<'capture' | 'review' | 'today' | 'helpful' | 'waiting' | 'upcoming' | 'renewals' | 'recent', boolean>;
}
const DEFAULTS: Settings = { name: '', mode: 'auto', theme: 'system', onboarded: false, lock: false, currency: 'USD', hour: 8, morning: false, calendar: false, weekly: false, voice: VOICE, sections: { capture: true, helpful: true, waiting: true, review: true, today: true, upcoming: true, renewals: true, recent: true } };

export interface State {
  phase: 'starting' | 'ready' | 'broken'; error: string | null; settings: Settings; session: Pick<Session, 'url' | 'email' | 'device_id'> | null;
  online: boolean; working: string | null; lastSync: number | null; syncError: string | null; signedOut: boolean; status: AiStatus | null; models: string[]; pending: number; /** Records the hub did not accept. */ refused: number;
}
let state: State = { phase: 'starting', error: null, settings: DEFAULTS, session: null, online: false, working: null, lastSync: null, syncError: null, signedOut: false, status: null, models: [], pending: 0, refused: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const getState = () => state;
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useApp<T>(pick: (s: State) => T): T { return useSyncExternalStore(subscribe, () => pick(state)); }

let repo: Repo;
let hub: Hub | null = null;
let engine: SyncEngine | null = null;
/** The hub's search model, also remembered for when the hub is out of reach. */
let hubEmbed: string | null = null;
let starting: Promise<void> | null = null;
export const getRepo = (): Repo => repo;
export const getHub = (): Hub | null => hub;
/** Notes a failure in the list under Settings, How it is running. Stays on this phone and holds no content (core/diagnostics.ts). */
export function trouble(where: string, e: unknown): void { if (state.phase === 'ready') void recordProblem(repo, where, e).catch(() => undefined); }
/** Runs something and remembers how long it took, if it worked. */
export async function timed<T>(what: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now(), r = await fn();
  void recordTime(repo, what, performance.now() - t0).catch(() => undefined);
  return r;
}

const fetcher = streamingFetch as unknown as ConstructorParameters<typeof Hub>[1];
const attach = (s: Session) => {
  hub = new Hub(s, fetcher, async (next) => {
    await saveSession(next);
    if (!next) { hub = null; engine = null; set({ session: null, signedOut: true, status: null, online: false }); }
  });
  engine = new SyncEngine(repo, hub, deviceFiles);
  set({ session: { url: s.url, email: s.email, device_id: s.device_id }, signedOut: false });
};

/** Safe to call from the UI and from a background task; the work happens once. */
export function start(): Promise<void> {
  starting ??= (async () => {
    const t0 = performance.now();
    try {
      repo = await Repo.open(await openDb(), Date.now, idVault);
      const saved = JSON.parse((await repo.kv('settings')) ?? '{}') as Partial<Settings>;
      set({ settings: { ...DEFAULTS, ...saved, voice: { ...VOICE, ...saved.voice }, sections: { ...DEFAULTS.sections, ...saved.sections } }, lastSync: Number(await repo.kv('last_sync')) || null, models: installedModels() });
      hubEmbed = await repo.kv('hub_embed') ?? null;
      const session = await loadSession();
      if (session && repo.connected) attach(session);
      repo.subscribe(() => kick(900));
      set({ phase: 'ready' });
      void repo.sweep().then(() => repairCurrencies(repo)).then(() => repairPassages(repo)).catch((e: unknown) => trouble('repair', e));
      void recordTime(repo, 'Open the database', performance.now() - t0).catch(() => undefined);
    } catch (e) {
      starting = null;
      set({ phase: 'broken', error: e instanceof Error ? e.message : 'The database could not be opened.' });
      throw e;
    }
  })();
  return starting;
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const settings = { ...state.settings, ...patch };
  set({ settings });
  await repo.setKv('settings', JSON.stringify(settings));
  kick(0);
}
export const refreshModels = () => { set({ models: installedModels() }); kick(0); };

export const capabilities = (): Capabilities => ({
  mode: state.settings.mode,
  hub: { connected: !!hub, online: state.online, llm: !!state.status?.llm.available, llmPlace: state.status?.llm.location ?? 'hub', allowExternal: !!state.status?.allow_external_ai },
  device: { llm: state.models.includes('chat') && enoughMemory(1000), speech: state.models.some((m) => m.startsWith('speech')), ocr: true, tight: state.models.includes('chat') && !enoughMemory(1000), noLlm: !runsLlama },
  freeMemoryMb: native.memory().availableMb,
});
const enoughMemory = (mb: number) => native.memory().availableMb >= mb;
export const routeFor = (w: Work, parseable = true): Route => route(w, capabilities(), parseable);

export function chatModel(): LLMProvider | null {
  const r = routeFor('chat');
  if (r.to === 'device') return deviceLLM;
  if (r.to === 'wait' || !hub || !state.status) return null;
  return new HubLLM(hub, r.to, r.to === 'external' ? `${state.status.llm.model} at ${state.status.llm.host ?? 'an outside provider'}` : `${state.status.llm.model} on your hub`);
}
export function embedder(): EmbeddingProvider | null {
  const s = state.status;
  if (state.settings.mode === 'auto' && hub && state.online && s?.embed.available && (s.embed.location === 'hub' || s.allow_external_ai)) return new HubEmbedder(hub, s.embed.location, s.embed.model);
  // The hub's model may be another one. Taking turns would mean computing everything again each time, so away from the hub search goes by words.
  if (hub && state.settings.mode === 'auto' && hubEmbed !== deviceEmbedder.model) return null;
  return state.models.includes('embed') ? deviceEmbedder : null;
}

// --- hub ----------------------------------------------------------------------------------------------------------------

export async function connectHub(url: string, path: 'login' | 'register', email: string, password: string, device: string): Promise<void> {
  const session = await Hub.open(url, path, email.trim(), password, device, fetcher);
  await saveSession(session);
  await repo.connect();
  attach(session);
  set({ online: true });
  await checkHub(true);
  kick(0);
}
/** The hub got another address, as home routers do now and then. */
export async function moveHub(url: string): Promise<void> {
  if (!hub) return;
  const session = await hub.moved(url);
  await saveSession(session);
  attach(session);
  await checkHub(true);
  kick(0);
}
export async function disconnectHub(): Promise<void> {
  await hub?.signOut();
  await forgetHub();
}
async function forgetHub(): Promise<void> {
  hub = null; engine = null;
  await saveSession(null);
  await repo.disconnect();
  set({ session: null, status: null, online: false, signedOut: false, lastSync: null, syncError: null, refused: 0 });
}
export async function deleteHubAccount(password: string): Promise<void> {
  if (!hub) return;
  await hub.deleteAccount(password);
  await forgetHub();
}
let checked = 0;
export async function checkHub(force = false): Promise<void> {
  if (!hub || state.settings.mode !== 'auto' || (!force && Date.now() - checked < 60_000)) return;
  try {
    const status = await hub.status();
    set({ status, online: true }); checked = Date.now();
    if (status.embed.model !== hubEmbed) { hubEmbed = status.embed.model; await repo.setKv('hub_embed', hubEmbed); }
  } catch (e) { if (e instanceof HubError && e.transient) set({ online: false }); else throw e; }
}

// --- work ---------------------------------------------------------------------------------------------------------------

let timer: ReturnType<typeof setTimeout> | null = null, due = Infinity, running: Promise<void> | null = null;
/** Ask for a round of work soon. Calls are merged. */
export function kick(delay = 300): void {
  const at = Date.now() + delay;
  if (timer && at >= due) return;
  if (timer) clearTimeout(timer);
  due = at;
  timer = setTimeout(() => { timer = null; due = Infinity; void work().catch(() => undefined); }, delay);
}

export function work(): Promise<void> {
  running ??= round().finally(() => { running = null; });
  return running;
}

async function round(): Promise<void> {
  if (state.phase !== 'ready') return;
  let next: number | null = null;
  try {
    if (hub && engine && state.settings.mode === 'auto') {
      try {
        if (!state.online) checked = 0;
        const before = await repo.pending();
        if (before) set({ working: 'Syncing' });
        if (before) await timed('Sync', () => engine!.run()); else await engine.run();
        const now = Date.now();
        await repo.setKv('last_sync', String(now));
        set({ online: true, lastSync: now, syncError: null });
        await checkHub();
      } catch (e) {
        if (!(e instanceof HubError)) throw e;
        set({ online: e.status !== 0 && state.online, syncError: e.message });
        if (e.transient) next = engine?.retryDelay() ?? null;
      }
    }
    await readLocally();
    await reviewPending(repo);
    const vectors = embedder();
    let stuck: unknown = null; // a passage that cannot be indexed must not keep the model from reading the notes
    if (vectors && (await repo.count('chunk', TO_EMBED, [vectors.model]))) {
      set({ working: 'Indexing' });
      try { while ((await embedPending(repo, vectors, 32)) === 32); } catch (e) { stuck = e; }
    }
    const extract = routeFor('extract');
    if (extract.to !== 'wait' && (extract.to !== 'device' || AppState.currentState === 'active')) {
      const llm = chatModel();
      if (llm && (await repo.count('item', "status = 'ready' AND engine IS NULL AND extraction IS NULL"))) { set({ working: 'Looking for tasks and dates' }); if (await enrich(repo, llm, 1)) next = 0; }
    }
    // The hub is still reading something: look again shortly, but only while someone is watching.
    if (hub && state.online && AppState.currentState === 'active' && (await repo.count('item', "status IN ('queued', 'processing') OR engine = 'pending'"))) next = Math.min(next ?? Infinity, 2500);
    if (stuck) throw stuck;
  } catch (e) {
    if (!(e instanceof HubError) && !/stopped|interrupted/.test(String(e))) { trouble('background work', e); next = Math.max(next ?? 0, 30_000); }
  } finally {
    await tidy();
    set({ working: null, pending: await repo.pending(), refused: (await repo.refused()).length });
    if (next !== null) kick(next);
  }
}

/** Files that will not reach a hub right now, but that this phone can read. */
async function readLocally(): Promise<void> {
  const queued = await repo.list('item', "status = 'queued'", [], 'ORDER BY created_at DESC LIMIT 20');
  for (const item of queued) {
    const [att] = await repo.list('attachment', 'item_id = ?', [item.id], 'ORDER BY ord');
    const [file] = att ? await repo.db.all<{ uri: string }>('SELECT uri FROM file WHERE attachment_id = ?', [att.id]) : [];
    if (!att || !file) continue;
    const type = fileType(att.name, att.mime), r = routeFor(type === 'audio' ? 'speech' : type === 'image' ? 'image' : 'document', phoneReads(type));
    if (r.to !== 'device') continue;
    set({ working: type === 'audio' ? 'Transcribing' : 'Reading' });
    const t0 = performance.now();
    try {
      const files = await repo.list('attachment', 'item_id = ?', [item.id], 'ORDER BY ord'), all = [];
      for (const [i, a] of files.entries()) {
        const [f] = await repo.db.all<{ uri: string }>('SELECT uri FROM file WHERE attachment_id = ?', [a.id]);
        if (!f) continue;
        const local = { uri: localFile(f.uri).uri, name: a.name, mime: a.mime };
        const p = type === 'audio' ? await deviceSpeech.transcribe(local) : await deviceParser.parse(local);
        if (files.length > 1) p.segments.forEach((s) => { s.page = (s.page ?? 1) + i; });
        if (p.pages && !a.pages) await repo.put('attachment', a.id, { pages: p.pages });
        all.push(p);
      }
      await storeParsed(repo, item, { segments: all.flatMap((p) => p.segments), pages: null, lang: all[0]?.lang ?? null }, null);
      void recordTime(repo, type === 'audio' ? 'Transcribe on this phone' : 'Read a file on this phone', performance.now() - t0).catch(() => undefined);
    } catch (e) {
      trouble(`reading ${type}`, e);
      await repo.put('item', item.id, { status: 'failed', error: e instanceof Error && e.message.length < 160 ? e.message : 'This file could not be read on the phone.' });
    }
  }
}

async function tidy(): Promise<void> {
  for (const { key, value } of await repo.db.all<{ key: string; value: string }>("SELECT key, value FROM kv WHERE key LIKE 'trash:%'")) {
    await deviceFiles.remove(value).catch(() => undefined);
    await repo.setKv(key, null);
  }
  await refreshNotifications(repo, state.settings).catch(() => undefined);
  await refreshWidget(repo, state.settings).catch(() => undefined);
}

/** Read an item again, for example after installing a model or connecting a hub. */
export async function readAgain(itemId: string): Promise<void> {
  await repo.put('item', itemId, { status: 'queued', error: null, engine: null });
  kick(0);
}

/** Makes sure the original is on this phone and returns its uri. */
export async function originalUri(attachmentId: string): Promise<string> {
  const [f] = await repo.db.all<{ uri: string }>('SELECT uri FROM file WHERE attachment_id = ?', [attachmentId]);
  if (f && localFile(f.uri).exists) return localFile(f.uri).uri;
  const att = await repo.get('attachment', attachmentId);
  if (!att || !hub) throw new Error('The original is not on this phone.');
  const { extensionOf } = await import('./storage');
  const name = `${attachmentId}.${extensionOf(att.name)}`, file = localFile(name);
  if (!file.exists) file.create();
  await file.write(await hub.download(attachmentId));
  if (!(await repo.get('attachment', attachmentId))) { file.delete(); throw new Error('This item was deleted.'); } // while it was on its way
  await repo.db.run('INSERT INTO file VALUES (?, ?) ON CONFLICT(attachment_id) DO UPDATE SET uri = excluded.uri', [attachmentId, name]);
  return file.uri;
}

/** Erase everything on this phone. The hub, if any, is handled separately and explicitly. */
export async function erasePhone(): Promise<void> {
  // The microphone first, before anything is waited for: it is off even if something below fails. In this order, or the app would arm it again.
  const off = saveSettings({ voice: VOICE }).catch((e: unknown) => trouble('erase', e));
  native.voiceBackground?.(false);
  native.earDisarm();
  await off;
  if (timer) { clearTimeout(timer); timer = null; due = Infinity; }
  await running?.catch(() => undefined);
  await hub?.signOut();
  hub = null; engine = null;
  await saveSession(null);
  for (const uri of await repo.wipe()) await deviceFiles.remove(uri).catch(() => undefined);
  clearCache();
  await refreshNotifications(repo, DEFAULTS).catch(() => undefined);
  await refreshWidget(repo, DEFAULTS).catch(() => undefined);
  set({ session: null, status: null, online: false, signedOut: false, settings: DEFAULTS, lastSync: null, syncError: null, pending: 0, refused: 0 });
}

/** Foreground lifecycle. Returns a function that stops listening. */
export function watchLifecycle(): () => void {
  const a = AppState.addEventListener('change', (s) => { if (s === 'active') { checked = 0; kick(0); } else if (s === 'background') void releaseModels(); });
  const n = Network.addNetworkStateListener((s) => { if (s.isInternetReachable !== false && s.isConnected) kick(500); });
  const every = setInterval(() => { if (AppState.currentState === 'active' && hub) kick(0); }, 45_000);
  kick(0);
  return () => { a.remove(); n.remove(); clearInterval(every); };
}
