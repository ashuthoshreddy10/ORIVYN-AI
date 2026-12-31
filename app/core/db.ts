import { KINDS, SCHEMA } from './schema';

export type Param = string | number | null;
/** The small part of SQLite the core needs. expo-sqlite (SQLCipher) backs it on devices, node:sqlite in tests. */
export interface Db {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: Param[]): Promise<void>;
  all<T = Record<string, unknown>>(sql: string, params?: Param[]): Promise<T[]>;
}

const SQL_TYPE = { text: 'TEXT', int: 'INTEGER', real: 'REAL', bool: 'INTEGER', json: 'TEXT' } as const;

const V1 = [
  ...KINDS.map((k) => `CREATE TABLE "${k}" (id TEXT PRIMARY KEY, deleted INTEGER NOT NULL DEFAULT 0, clock TEXT NOT NULL DEFAULT '{}', ${
    Object.entries(SCHEMA[k]).map(([f, t]) => `"${f}" ${SQL_TYPE[t]}`).join(', ')}) WITHOUT ROWID`),
  ...(['attachment', 'chunk', 'suggestion', 'fact', 'mention', 'task', 'expense', 'subscription'] as const).map((k) => `CREATE INDEX ix_${k}_item ON "${k}"(item_id)`),
  'CREATE INDEX ix_mention_entity ON mention(entity_id)',
  'CREATE INDEX ix_message_conv ON message(conversation_id, created_at)',
  'CREATE INDEX ix_item_created ON item(deleted, created_at)',
  'CREATE INDEX ix_task_due ON task(deleted, done_at, due_date)',
  `CREATE TABLE outbox (n INTEGER PRIMARY KEY AUTOINCREMENT, op_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, clock TEXT NOT NULL,
     fields TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, base_body TEXT)`,
  'CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID',
  'CREATE TABLE file (attachment_id TEXT PRIMARY KEY, uri TEXT NOT NULL) WITHOUT ROWID',
  'CREATE TABLE opened (item_id TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID',
  `CREATE VIRTUAL TABLE search USING fts5(title, body, tokenize="porter unicode61 remove_diacritics 2")`,
  'CREATE TABLE search_ref (ref TEXT PRIMARY KEY, n INTEGER NOT NULL UNIQUE, kind TEXT NOT NULL, item_id TEXT) WITHOUT ROWID',
];

/** Append-only. Each entry runs once, inside a transaction. */
const MIGRATIONS: string[][] = [V1, [
  // Vowel signs of Indian scripts belong to their word. The first index split words at them.
  `CREATE VIRTUAL TABLE search2 USING fts5(title, body, tokenize="porter unicode61 remove_diacritics 2 categories 'L* M* N* Co'")`,
  ...['title', 'body'].map((c) => `UPDATE search SET ${c} = replace(replace(${c}, char(2364), ''), char(2305), char(2306)) WHERE instr(${c}, char(2364)) OR instr(${c}, char(2305))`),
  'INSERT INTO search2(rowid, title, body) SELECT rowid, title, body FROM search',
  'DROP TABLE search',
  'ALTER TABLE search2 RENAME TO search',
], [
  // Without this, the words of a deleted text stay in the index until it is next merged, though no search finds them.
  "INSERT INTO search(search, rank) VALUES('secure-delete', 1)",
  "INSERT INTO search(search) VALUES('optimize')",
]];

export async function migrate(db: Db): Promise<void> {
  const [row] = await db.all<{ user_version: number }>('PRAGMA user_version');
  for (let v = row?.user_version ?? 0; v < MIGRATIONS.length; v++) {
    await db.exec('BEGIN');
    try {
      for (const sql of MIGRATIONS[v]!) await db.exec(sql);
      await db.exec(`PRAGMA user_version = ${v + 1}`);
      await db.exec('COMMIT');
    } catch (e) {
      await db.exec('ROLLBACK');
      throw e;
    }
  }
}
