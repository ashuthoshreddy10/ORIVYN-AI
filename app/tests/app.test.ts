/** What the running app does by itself. The phone's own parts are stand-ins, the app and the database are real. Not in the type check: it needs the names of the app and of Node at once. */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { indexText } from '../core/pipeline';
import type { Repo } from '../core/repo';

const phone = vi.hoisted(() => ({ service: false, background: false, armed: false, cacheCleared: null as null | { service: boolean; armed: boolean }, files: new Map<string, Uint8Array>(), embed: async (_: string[]): Promise<string[]> => { throw new Error('too long'); } }));
vi.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } }));
vi.mock('expo/fetch', () => ({ fetch: async () => { throw new TypeError('offline'); } }));
vi.mock('expo-network', () => ({ addNetworkStateListener: () => ({ remove() {} }) }));
vi.mock('@native', () => ({ default: { // as OrivynNativeModule.kt and ListenService do it
  memory: () => ({ availableMb: 4000 }),
  voiceBackground: (on: boolean) => { phone.background = on; phone.service = on; phone.armed = on; return true; },
  earArm: () => { phone.armed = true; return true; },
  earDisarm: () => { if (!phone.service) phone.armed = false; },
  earDrop: async () => undefined,
} }));
vi.mock('../src/lib/device-ai', () => ({ deviceEmbedder: { model: 'm', embed: (t: string[]) => phone.embed(t) }, deviceLLM: { place: 'device', budget: 3600, json: async () => ({ title: null }) }, deviceParser: {}, deviceSpeech: {}, releaseModels: async () => undefined }));
vi.mock('../src/lib/models', () => ({ installedModels: () => ['embed', 'chat'], runsLlama: true }));
vi.mock('../src/lib/notify', () => ({ refreshNotifications: async () => undefined }));
vi.mock('../src/lib/quick', () => ({ refreshWidget: async () => undefined }));
vi.mock('../src/lib/storage', async () => {
  const { nodeDb } = await import('./helpers'), { migrate } = await import('../core/db');
  return {
    idVault: { load: async () => [], save: async () => undefined },
    openDb: async () => { const db = nodeDb(); await migrate(db); return db; }, loadSession: async () => null, saveSession: async () => undefined, localFile: (uri: string) => ({ uri, exists: true }),
    deviceFiles: { read: async (u: string) => phone.files.get(u)!, remove: async (u: string) => { phone.files.delete(u); } },
    clearCache: () => { phone.cacheCleared = { service: phone.service, armed: phone.armed }; },
  };
});

let app: typeof import('../src/lib/app'), repo: Repo;
beforeAll(async () => { app = await import('../src/lib/app'); await app.start(); repo = app.getRepo(); });
afterAll(() => vi.useRealTimers());
it('reads a note with the model although a passage cannot be indexed', async () => {
  const id = await repo.put('item', null, { kind: 'note', title: 'Garden', body: 'A note about the garden and the roof.', status: 'ready' });
  await indexText(repo, id);
  await app.work();
  expect([(await repo.get('item', id))!.engine, await repo.count('chunk', 'embedding IS NULL')]).toEqual(['device', 1]);
});

it('counts what the hub did not accept, for the line on the home screen, until it is deleted', async () => {
  const id = await repo.put('task', null, { title: 'T' });
  await repo.refuse('task', id, 'title has an invalid value');
  await app.work(); expect(app.getState().refused).toBe(1);
  await repo.remove('task', id);
  await app.work(); expect(app.getState().refused).toBe(0);
});

// --- "Delete everything on this phone": the microphone first

const listen = async (background: boolean) => {
  await app.saveSettings({ voice: { ...app.getState().settings.voice, on: true, background } });
  if (background) phone.service = phone.background = phone.armed = true; else phone.armed = true;
  await repo.put('item', null, { kind: 'note', title: 'Private', body: 'words' });
};

it.each([['in the background', true], ['only while the app is open', false]])('listening %s ends before anything is removed', async (_, background) => {
  await listen(background);
  await app.erasePhone();
  expect(phone.cacheCleared).toEqual({ service: false, armed: false });
  expect(phone).toMatchObject({ service: false, background: false, armed: false }); // `background` is what Android would start again from
  expect(app.getState().settings.voice).toMatchObject({ on: false, background: false });
  expect(await repo.count('item')).toBe(0);
});

it('ends although the rest cannot be erased', async () => {
  await listen(true);
  const wipe = vi.spyOn(Object.getPrototypeOf(repo) as Repo, 'wipe').mockRejectedValueOnce(new Error('disk full'));
  await expect(app.erasePhone()).rejects.toThrow('disk full');
  wipe.mockRestore();
  expect(phone).toMatchObject({ service: false, background: false, armed: false });
  expect(app.getState().settings.voice).toMatchObject({ on: false, background: false }); // nothing in the app turns it on again
});
