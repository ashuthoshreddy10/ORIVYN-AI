import { DatabaseSync } from 'node:sqlite';
import { migrate, type Db, type Param } from '../core/db';
import { Repo } from '../core/repo';
import type { Files } from '../core/sync';

export function nodeDb(path = ':memory:'): Db {
  const d = new DatabaseSync(path);
  return {
    exec: async (sql) => { d.exec(sql); },
    run: async (sql, p: Param[] = []) => { d.prepare(sql).run(...p); },
    all: async <T>(sql: string, p: Param[] = []) => d.prepare(sql).all(...p) as T[],
  };
}
export async function newRepo(now?: () => number): Promise<Repo> { const db = nodeDb(); await migrate(db); return Repo.open(db, now); }
export function memoryFiles(): Files & { data: Map<string, Uint8Array> } {
  const data = new Map<string, Uint8Array>();
  return { data, read: async (u) => { const d = data.get(u); if (!d) throw new Error('missing'); return d; }, remove: async (u) => { data.delete(u); } };
}
export async function note(repo: Repo, title: string, body: string, created_at = Date.now()): Promise<string> {
  const { indexText } = await import('../core/pipeline');
  const id = await repo.put('item', null, { kind: 'note', title, body, status: 'ready', created_at });
  await indexText(repo, id);
  return id;
}
