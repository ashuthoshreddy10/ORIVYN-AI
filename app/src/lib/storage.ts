/** Where private data lives on the phone: an encrypted database, its key in the system keystore, and files in app-only storage. */
import { File, Directory, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';
import { getRandomBytes } from 'expo-crypto';
import { migrate, type Db, type Param } from '@core/db';
import type { Session } from '@core/hub';
import type { Vault } from '@core/repo';
import type { Files } from '@core/sync';

const KEY = 'orivyn.db.key', SESSION = 'orivyn.session', IDS = 'orivyn.ids';
const options: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export async function openDb(): Promise<Db> {
  let key = await SecureStore.getItemAsync(KEY, options);
  if (!key) {
    key = [...getRandomBytes(32)].map((b) => b.toString(16).padStart(2, '0')).join('');
    await SecureStore.setItemAsync(KEY, key, options);
  }
  const db = await SQLite.openDatabaseAsync('orivyn.db');
  await db.execAsync(`PRAGMA key = "x'${key}'"`);
  const cipher = await db.getFirstAsync<{ cipher_version?: string }>('PRAGMA cipher_version');
  if (!cipher?.cipher_version) throw new Error('The encrypted database is not available in this build.');
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY; PRAGMA busy_timeout = 5000');
  const out: Db = {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, p: Param[] = []) => { await db.runAsync(sql, p); },
    all: <T>(sql: string, p: Param[] = []) => db.getAllAsync<T>(sql, p),
  };
  await migrate(out);
  return out;
}

export const loadSession = async (): Promise<Session | null> => { const s = await SecureStore.getItemAsync(SESSION, options); return s ? (JSON.parse(s) as Session) : null; };
export const saveSession = (s: Session | null): Promise<void> => (s ? SecureStore.setItemAsync(SESSION, JSON.stringify(s), options) : SecureStore.deleteItemAsync(SESSION, options));

/** The account's keys for calculated ids (core/ids.ts). They stay out of the database, and out of the phone's own backups. */
export const idVault: Vault = {
  load: async () => JSON.parse((await SecureStore.getItemAsync(IDS, options)) ?? '[]') as string[],
  save: (keys) => (keys.length ? SecureStore.setItemAsync(IDS, JSON.stringify(keys), options) : SecureStore.deleteItemAsync(IDS, options)),
};

const folder = (name: string) => { const d = new Directory(Paths.document, name); if (!d.exists) d.create({ intermediates: true, idempotent: true }); return d; };
export const filesDir = () => folder('files');
export const modelsDir = () => folder('models');
export const workDir = () => { const d = new Directory(Paths.cache, 'work'); if (!d.exists) d.create({ intermediates: true, idempotent: true }); return d; };

/** Stored names are relative: the absolute path of an app's folder can change after an update. */
export const localFile = (name: string): File => new File(filesDir(), name);
export const deviceFiles: Files = {
  read: async (name) => localFile(name).bytes(),
  remove: async (name) => { const f = localFile(name); if (f.exists) f.delete(); },
};
export const extensionOf = (name: string, fallback = 'bin'): string => /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toLowerCase() ?? fallback;

/** Pickers, the camera and the recorder leave a copy in the app's cache. Files outside the cache belong to the user and stay. */
export function dropCopy(uri: string): void {
  try { const f = new File(uri); if (f.uri.startsWith(Paths.cache.uri) && f.exists) f.delete(); } catch { /* the system clears the cache in time */ }
}
/** iOS copies a file that is opened with ORIVYN into an "Inbox" folder. Only such a copy may be read and then deleted. */
export function openedFile(url: string): File | null {
  if (!/^file:.*\/(Documents|tmp)\/[^/]*Inbox\/[^/]+$/.test(url)) return null;
  const f = new File(url);
  return f.exists ? f : null;
}
/** For a wipe: nothing the app ever put in its cache may stay behind. */
export function clearCache(): void { for (const x of new Directory(Paths.cache).list()) { try { x.delete(); } catch { /* in use by the system */ } } }
export function clearWork(): void { const d = new Directory(Paths.cache, 'work'); if (d.exists) d.delete(); }
export function cacheOut(name: string, data: Uint8Array | string): File {
  const f = new File(workDir(), name);
  if (f.exists) f.delete();
  f.create();
  f.writeSync(data);
  return f;
}
