import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { fileType, htmlToText, isHeic } from '@core/documents';
import { uuid } from '@core/ids';
import { indexText } from '@core/pipeline';
import type { ItemKind } from '@core/schema';
import native from '@native';
import { getRepo, kick, routeFor } from './app';
import { say } from './say';
import { dropCopy, extensionOf, localFile } from './storage';

export interface Incoming { uri: string; name: string; mime: string; durationMs?: number }
export const MAX_FILE = 50 * 1024 * 1024;

/** Null: the note was deleted meanwhile, and the text is kept as a draft. */
export async function saveNote(title: string, body: string, id: string | null = null): Promise<string | null> {
  return read(await getRepo().writeNote(id, title.trim() || body.trim().split('\n')[0]!.slice(0, 80), body));
}
export const restoreDraft = async (id: string): Promise<string | null> => read(await getRepo().restoreDraft(id));
async function read(note: string | null): Promise<string | null> {
  if (note) await indexText(getRepo(), note);
  kick(0);
  return note;
}

/** One item made of one or more files, for example the pages of a scan. The files are copied before anything else happens. */
export async function saveFiles(kind: ItemKind, given: Incoming[], title?: string): Promise<string> {
  const files: Incoming[] = [];
  for (const f of given) files.push(native.toJpeg && isHeic(f.name, f.mime) ? { ...f, uri: await native.toJpeg(f.uri), name: f.name.replace(/\.hei[cf]$/i, '.jpg'), mime: 'image/jpeg' } : f);
  const repo = getRepo(), ready: { id: string; name: string; size: number; sha: string; src: Incoming }[] = [];
  for (const f of files) {
    const src = new File(f.uri);
    if (src.size === 0) throw new Error(`${f.name} is empty.`);
    if (src.size > MAX_FILE) throw new Error(`${f.name} is larger than 50 MB.`);
    const id = uuid(), name = `${id}.${extensionOf(f.name, fileType(f.name, f.mime) === 'image' ? 'jpg' : 'bin')}`, to = localFile(name);
    await src.copy(to);
    ready.push({ id, name, size: to.size, sha: (await to.digest('SHA-256')).toLowerCase(), src: f });
  }
  // The same file again: open what is already there instead of keeping, reading and suggesting everything twice.
  const [twin] = ready.length === 1 ? await repo.db.all<{ item_id: string }>('SELECT a.item_id FROM attachment a JOIN item i ON i.id = a.item_id AND i.deleted = 0 WHERE a.sha256 = ? AND a.deleted = 0 AND (SELECT count(*) FROM attachment b WHERE b.item_id = a.item_id AND b.deleted = 0) = 1 LIMIT 1', [ready[0]!.sha]) : [];
  if (twin) {
    localFile(ready[0]!.name).delete();
    for (const f of [...files, ...given]) dropCopy(f.uri);
    say('You already saved this file. Here it is.');
    return twin.item_id;
  }
  const item = uuid();
  await repo.tx(async (t) => {
    await t.put('item', item, { kind, title: title ?? files[0]!.name.replace(/\.\w{1,5}$/, ''), body: '', summary: '', category: '', status: 'queued' });
    for (const [ord, r] of ready.entries()) {
      await t.put('attachment', r.id, { item_id: item, name: r.src.name, mime: r.src.mime, size: r.size, sha256: r.sha, ord, duration_ms: r.src.durationMs ?? null, pages: null });
      await t.db.run('INSERT INTO file VALUES (?, ?)', [r.id, r.name]);
    }
  });
  for (const f of [...files, ...given]) dropCopy(f.uri);
  kick(0);
  return item;
}
export const saveIncoming = (f: Incoming): Promise<string> => { const t = fileType(f.name, f.mime); return saveFiles(t === 'image' ? 'photo' : t === 'audio' ? 'voice' : 'document', [f]); };

/** Saves the address right away, then the readable text of the page when it can be fetched. */
export async function saveLink(url: string, comment = ''): Promise<string> {
  const link = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const host = /^https?:\/\/([^/?#]+)/i.exec(link)?.[1];
  if (!host?.includes('.')) throw new Error('This does not look like a web address.');
  const repo = getRepo();
  const id = await repo.put('item', null, { kind: 'link', title: host, body: comment, summary: '', category: '', source_url: link, status: 'ready' });
  await indexText(repo, id);
  void readLink(id, link, comment, host).catch(() => undefined);
  return id;
}
async function readLink(id: string, link: string, comment: string, host: string): Promise<void> {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 15_000);
  try {
    const r = await fetch(link, { signal: stop.signal, credentials: 'omit' });
    if (!r.ok || !/html|text\/plain/.test(r.headers.get('content-type') ?? '')) return;
    const raw = (await r.text()).slice(0, 2_000_000), page = htmlToText(raw), repo = getRepo();
    if (!(await repo.get('item', id))) return;
    await repo.put('item', id, { title: page.title.slice(0, 160) || host, body: [comment, page.text.slice(0, 60_000)].filter(Boolean).join('\n\n') });
    await indexText(repo, id);
  } finally { clearTimeout(t); }
}

/** What will happen to a file of this type, in words, before the user commits to it. */
export const destination = (type: 'speech' | 'image' | 'document') => routeFor(type);
