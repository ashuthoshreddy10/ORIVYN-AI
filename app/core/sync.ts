import { HubError, type Hub } from './hub';
import type { Repo } from './repo';

export interface Files { read(uri: string): Promise<Uint8Array>; remove(uri: string): Promise<void> }
export interface SyncReport { pushed: number; pulled: number; uploaded: number; started: number; conflicts: number; rejected: string[] }

/** The words of a refusal that will be the same next time: too large, unsupported. Anything else is thrown on, to be tried again later. */
const lasting = (e: unknown): string => { if (!(e instanceof HubError) || e.transient || e.status === 401) throw e; return e.message; };

/** Push, pull, then move files. Every step can stop anywhere and be repeated without harm. */
export class SyncEngine {
  private running: Promise<SyncReport> | null = null;
  private failures = 0;
  constructor(private readonly repo: Repo, private readonly hub: Hub, private readonly files: Files) {}

  run(): Promise<SyncReport> {
    this.running ??= this.once().then((r) => { this.failures = 0; return r; }, (e) => { this.failures++; throw e; }).finally(() => { this.running = null; });
    return this.running;
  }
  /** Exponential backoff with jitter: 2 s, 4 s, 8 s … capped at 5 minutes. */
  retryDelay(random = Math.random()): number { return Math.min(300_000, 1000 * 2 ** Math.min(this.failures, 9)) * (0.75 + random * 0.5); }

  private async exchange(report: SyncReport): Promise<void> {
    for (let asked = false; ;) {
      const cursor = Number((await this.repo.kv('cursor')) ?? 0), ops = await this.repo.outbox(100);
      const r = await this.hub.sync(cursor, ops, this.repo.mark).catch((e: unknown) => { if (asked || !(e instanceof HubError) || e.code !== 'ids') throw e; });
      if (!r) { // the ids of `ops` change with the keys, so they are read again
        await this.repo.useKeys(await this.hub.ids(this.repo.keys));
        asked = true;
        continue;
      }
      await this.repo.tx(async (t) => {
        await t.applyRemote(r.changes);
        await t.ack(ops.map((o) => o.n));
        for (const x of r.results) if (x.status === 'rejected') {
          const o = ops.find((y) => y.op_id === x.op_id);
          if (!o) continue;
          await t.refuse(o.kind, o.id, x.reason ?? 'not accepted');
          // An item that waits for the hub would wait for ever.
          const item = o.kind === 'item' ? o.id : o.kind === 'attachment' ? (await t.get('attachment', o.id))?.item_id : undefined;
          if (item && (await t.get('item', item))?.status === 'queued') await t.put('item', item, { status: 'failed', error: `The hub did not accept this: ${x.reason ?? 'no reason given'}.` });
        }
        await t.setKv('cursor', String(r.cursor));
      });
      report.pushed += ops.length;
      report.pulled += r.changes.length;
      for (const x of r.results) { if (x.status === 'conflict') report.conflicts++; if (x.status === 'rejected') report.rejected.push(x.reason ?? 'rejected'); }
      if (!r.more && !(await this.repo.pending())) return;
    }
  }

  /** Says on the item what went wrong with it. One that was read on the phone stays as it is. */
  private async refuse(itemId: string, error: string, file?: string): Promise<void> {
    await this.repo.tx(async (t) => {
      if (file) await t.setKv(`refused:attachment:${file}`, error);
      const item = await t.get('item', itemId);
      if (item) await t.put('item', itemId, item.status === 'ready' ? { error } : { status: 'failed', error });
    });
  }

  private async once(): Promise<SyncReport> {
    const report: SyncReport = { pushed: 0, pulled: 0, uploaded: 0, started: 0, conflicts: 0, rejected: [] };
    await this.exchange(report);
    // What this hub has refused is not sent again, until the person asks for it: then the item is queued.
    const waiting = await this.repo.db.all<{ id: string; item_id: string; uri: string }>(`SELECT a.id, a.item_id, f.uri FROM attachment a JOIN file f ON f.attachment_id = a.id JOIN item i ON i.id = a.item_id
      WHERE a.deleted = 0 AND a.uploaded IS NOT 1 AND (i.status = 'queued' OR NOT EXISTS (SELECT 1 FROM kv WHERE key = 'refused:attachment:' || a.id)) ORDER BY a.size`);
    for (const a of waiting) {
      const data = await this.files.read(a.uri).catch(() => null);
      if (!data) { await this.refuse(a.item_id, 'The original could not be read on this phone.', a.id); continue; }
      try { await this.hub.upload(a.id, data); report.uploaded++; } catch (e) { await this.refuse(a.item_id, lasting(e), a.id); continue; }
      await this.repo.setKv(`refused:attachment:${a.id}`, null);
    }
    if (report.uploaded) await this.exchange(report); // learn about our own uploads before asking for processing
    for (const { id } of await this.repo.list('item', "status = 'queued' AND NOT EXISTS (SELECT 1 FROM attachment a WHERE a.item_id = item.id AND a.deleted = 0 AND a.uploaded IS NOT 1)")) {
      try { await this.hub.process(id); report.started++; } catch (e) { await this.refuse(id, lasting(e)); }
    }
    if (report.started || (await this.repo.pending())) await this.exchange(report);
    return report;
  }
}
