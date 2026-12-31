import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { gunzipSync, gzipSync, strFromU8, strToU8, zipSync } from 'fflate';
import type { Repo } from './repo';
import { KINDS, type Kind } from './schema';
import type { Files } from './sync';

const MAGIC = utf8ToBytes('ORIVYN1\n');
/** With the account's keys for calculated ids inside. Older apps do not open it: they would add such records a second time. */
const KEYED = utf8ToBytes('ORIVYN2\n');
const KDF = { N: 2 ** 15, r: 8, p: 1, dkLen: 32 };
type Dump = { version: 1; rows: Record<string, Record<string, unknown>[]>; files: string[]; keys?: string[] };

async function dump(repo: Repo, files: Files): Promise<{ head: Dump; blobs: [string, string, Uint8Array][] }> {
  const rows: Dump['rows'] = {}, blobs: [string, string, Uint8Array][] = [];
  for (const k of KINDS) rows[k] = (await repo.db.all(`SELECT * FROM "${k}" WHERE deleted = 0`)).map((r) => ({ ...r }));
  for (const f of await repo.db.all<{ attachment_id: string; uri: string; name: string }>('SELECT f.attachment_id, f.uri, a.name FROM file f JOIN attachment a ON a.id = f.attachment_id AND a.deleted = 0')) {
    try { blobs.push([f.attachment_id, f.name ?? 'file', await files.read(f.uri)]); } catch { /* the system may have cleared a cached download; the hub still has it */ }
  }
  return { head: { version: 1, rows, files: blobs.map((b) => b[0]) }, blobs };
}

/** A readable zip: one JSON file per kind plus the original files. */
export async function exportZip(repo: Repo, files: Files): Promise<Uint8Array> {
  const { head, blobs } = await dump(repo, files), out: Record<string, Uint8Array> = {};
  for (const [k, rows] of Object.entries(head.rows)) {
    out[`${k}.json`] = strToU8(JSON.stringify(rows.map(({ clock: _c, deleted: _d, embedding: _e, ...r }) => ({ ...r, ...(typeof r.payload === 'string' ? { payload: JSON.parse(r.payload) } : {}), ...(typeof r.citations === 'string' ? { citations: JSON.parse(r.citations) } : {}), ...(typeof r.extraction === 'string' ? { extraction: JSON.parse(r.extraction) } : {}) })), null, 1));
  }
  for (const [id, name, data] of blobs) out[`files/${id}-${name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-80)}`] = data;
  return zipSync(out, { level: 6 });
}

/** Everything needed to rebuild this device, sealed with a passphrase only the user knows. */
export async function createBackup(repo: Repo, files: Files, passphrase: string): Promise<Uint8Array> {
  if (passphrase.length < 10) throw new Error('Use a passphrase of at least 10 characters.');
  const { head, blobs } = await dump(repo, files), magic = repo.keys.length ? KEYED : MAGIC, json = strToU8(JSON.stringify({ ...head, keys: repo.keys }));
  const parts: Uint8Array[] = [u32(json.length), json];
  for (const b of blobs) parts.push(u32(b[2].length), b[2]);
  const salt = randomBytes(16), nonce = randomBytes(24), key = await scryptAsync(utf8ToBytes(passphrase.normalize('NFKC')), salt, KDF);
  return concat([magic, salt, nonce, xchacha20poly1305(key, nonce, magic).encrypt(gzipSync(concat(parts), { level: 6 }))]);
}

export async function restoreBackup(repo: Repo, data: Uint8Array, passphrase: string, save: (attachmentId: string, name: string, data: Uint8Array) => Promise<string>): Promise<number> {
  const magic = [MAGIC, KEYED].find((m) => m.every((b, i) => data[i] === b));
  if (data.length < 64 || !magic) throw new Error('This is not an ORIVYN backup.');
  const key = await scryptAsync(utf8ToBytes(passphrase.normalize('NFKC')), data.slice(8, 24), KDF);
  let raw: Uint8Array;
  try { raw = gunzipSync(xchacha20poly1305(key, data.slice(24, 48), magic).decrypt(data.slice(48))); } catch { throw new Error('The passphrase is wrong, or the file is damaged.'); }
  const view = new DataView(raw.buffer, raw.byteOffset), headLen = view.getUint32(0), head = JSON.parse(strFromU8(raw.subarray(4, 4 + headLen))) as Dump;
  let at = 4 + headLen, count = 0;
  const changes = KINDS.flatMap((kind: Kind) => (head.rows[kind] ?? []).map((r) => {
    count++;
    const json = new Set(['payload', 'citations', 'extraction']), fields: Record<string, unknown> = {};
    for (const [f, v] of Object.entries(r)) fields[f] = json.has(f) && typeof v === 'string' ? JSON.parse(v) : v;
    return { kind, id: r.id as string, deleted: false, clock: JSON.parse(r.clock as string) as Record<string, string>, fields };
  }));
  const keys = [...new Set([...repo.keys, ...(head.keys ?? [])])];
  // Before the first sync with this hub the phone does not know the account's own key yet, and would seal its ids with the wrong one.
  if (repo.connected && !repo.keys.length && keys.length) throw new Error('Sync with your hub once, then restore this backup.');
  if (keys.length !== repo.keys.length) await repo.useKeys(keys);
  // Merging by clock means restoring onto a phone that already has newer edits does not roll them back.
  await repo.applyRemote(changes);
  if (keys.length > 1) await repo.useKeys(keys, true); // the names that just came
  for (const id of head.files) {
    const len = view.getUint32(at);
    const name = (head.rows.attachment ?? []).find((a) => a.id === id)?.name as string | undefined;
    if (await repo.get('attachment', id)) await repo.db.run('INSERT INTO file VALUES (?, ?) ON CONFLICT(attachment_id) DO UPDATE SET uri = excluded.uri', [id, await save(id, name ?? 'file', raw.slice(at + 4, at + 4 + len))]);
    at += 4 + len;
  }
  await repo.setKv('names', null); await repo.sweep(); // names whose note is not in the backup, or is deleted here
  if (repo.connected) await repo.connect();
  return count;
}

const u32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
