import { HubError, type Hub } from './hub';
import type { Repo } from './repo';

export interface Files { read(uri: string): Promise<Uint8Array>; remove(uri: string): Promise<void> }
export interface SyncReport { pushed: number; pulled: number; uploaded: number; started: number; conflicts: number; rejected: string[] }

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
    for (;;) {
      const cursor = Number((await this.repo.kv('cursor')) ?? 0), ops = await this.repo.outbox(100);
      const r = await this.hub.sync(cursor, ops);
      await this.repo.tx(async (t) => {
        await t.applyRemote(r.changes);
        await t.ack(ops.map((o) => o.n));
        await t.setKv('cursor', String(r.cursor));
      });
      report.pushed += ops.length;
      report.pulled += r.changes.length;
      for (const x of r.results) { if (x.status === 'conflict') report.conflicts++; if (x.status === 'rejected') report.rejected.push(x.reason ?? 'rejected'); }
      if (!r.more && !(await this.repo.pending())) return;
    }
  }

  private async once(): Promise<SyncReport> {
    const report: SyncReport = { pushed: 0, pulled: 0, uploaded: 0, started: 0, conflicts: 0, rejected: [] };
    await this.exchange(report);
    const waiting = await this.repo.db.all<{ id: string; item_id: string; uri: string }>(
      'SELECT a.id, a.item_id, f.uri FROM attachment a JOIN file f ON f.attachment_id = a.id WHERE a.deleted = 0 AND a.uploaded IS NOT 1 ORDER BY a.size');
    for (const a of waiting) {
      try {
        await this.hub.upload(a.id, await this.files.read(a.uri));
        report.uploaded++;
      } catch (e) {
        if (!(e instanceof HubError) || e.transient || e.status === 401) throw e;
        await this.repo.put('item', a.item_id, { status: 'failed', error: e.message }); // too large, unsupported: retrying cannot help
      }
    }
    if (report.uploaded) await this.exchange(report); // learn about our own uploads before asking for processing
    for (const { id } of await this.repo.list('item', "status = 'queued' AND NOT EXISTS (SELECT 1 FROM attachment a WHERE a.item_id = item.id AND a.deleted = 0 AND a.uploaded IS NOT 1)")) {
      await this.hub.process(id);
      report.started++;
    }
    if (report.started || (await this.repo.pending())) await this.exchange(report);
    return report;
  }
}
