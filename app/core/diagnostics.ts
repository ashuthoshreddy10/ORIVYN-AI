/**
 * What went wrong and how long things take, kept on this phone only. Never the content: texts, names, amounts and addresses are taken
 * out before anything is written, because the person may want to send this to someone who helps them.
 */
import type { Repo } from './repo';

export interface Problem { at: number; where: string; type: string; note: string; times: number }
export type Timing = { n: number; total: number; max: number; last: number };
const KEEP = 30;

/** Keeps the technical part of a message. Anything quoted, any number, path, address or long token could be the person's own. */
export function redact(message: string): string {
  return message.split('\n')[0]!
    .replace(/[“"«][^”"»]*[”"»]|(?<![\p{L}])['‘`][^'’`]*['’`]/gu, '…')
    .replace(/\b[a-z][a-z+.-]*:\/\/\S+/gi, '…').replace(/\S+@\S+/g, '…').replace(/(?:[A-Za-z]:)?[\\/][\w.\\/%-]+/g, '…')
    .replace(/\S*\d\S*/g, '#').replace(/\S{28,}/g, '…').replace(/\s+/g, ' ').trim().slice(0, 140);
}

const read = async <T>(repo: Repo, key: string, empty: T): Promise<T> => { try { return JSON.parse((await repo.kv(key)) ?? '') as T; } catch { return empty; } };
export const problems = (repo: Repo): Promise<Problem[]> => read<Problem[]>(repo, 'problems', []);
export const timings = (repo: Repo): Promise<Record<string, Timing>> => read<Record<string, Timing>>(repo, 'timings', {});

export async function recordProblem(repo: Repo, where: string, e: unknown, now = Date.now()): Promise<void> {
  const type = e instanceof Error ? e.name : typeof e, note = redact(e instanceof Error ? e.message : '');
  await repo.tx(async (t) => {
    const list = await problems(t), last = list[0];
    if (last && last.where === where && last.type === type && last.note === note) { last.times++; last.at = now; } else list.unshift({ at: now, where, type, note, times: 1 });
    await t.setKv('problems', JSON.stringify(list.slice(0, KEEP)));
  });
}
export async function recordTime(repo: Repo, what: string, ms: number): Promise<void> {
  await repo.tx(async (t) => {
    const all = await timings(t), was = all[what] ?? { n: 0, total: 0, max: 0, last: 0 }, v = Math.round(ms);
    all[what] = { n: was.n + 1, total: was.total + v, max: Math.max(was.max, v), last: v };
    await t.setKv('timings', JSON.stringify(all));
  });
}
export const clearDiagnostics = async (repo: Repo): Promise<void> => { await repo.setKv('problems', null); await repo.setKv('timings', null); };

/** The text the person can read, and then share or not. */
export async function report(repo: Repo, about: Record<string, string | number>): Promise<string> {
  const list = await problems(repo), times = Object.entries(await timings(repo));
  return ['ORIVYN report', ...Object.entries(about).map(([k, v]) => `${k}: ${v}`), '',
    'Times (average, longest, count)', ...(times.length ? times.map(([k, t]) => `${k}: ${Math.round(t.total / t.n)} ms, ${t.max} ms, ${t.n}`) : ['none yet']), '',
    'Problems', ...(list.length ? list.map((p) => `${new Date(p.at).toISOString().slice(0, 16)} ${p.where}: ${p.type}${p.note ? `, ${p.note}` : ''}${p.times > 1 ? ` (${p.times} times)` : ''}`) : ['none'])].join('\n');
}
