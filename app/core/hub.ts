import type { ChatMessage, EmbeddingProvider, LLMProvider } from './ai';
import type { Change, OutOp } from './repo';
import { soundly } from './text';

export interface Session { url: string; email: string; access_token: string; refresh_token: string; user_id: string; device_id: string }
export interface AiStatus {
  llm: { available: boolean; model: string; location: 'hub' | 'external'; host: string | null };
  embed: { available: boolean; model: string; location: 'hub' | 'external'; host: string | null };
  speech: { available: boolean; model: string | null }; allow_external_ai: boolean;
}
export interface Account { email: string; allow_external_ai: boolean; stored_bytes: number; stored_files: number; /** Missing from hubs before 0.1.1. */ last_backup_at?: string | null; devices: { id: string; name: string; last_seen_at: string; current: boolean }[] }

interface Synced { results: { op_id: string; status: string; reason?: string }[]; changes: Change[]; cursor: number; more: boolean; server_time: number }

export class HubError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
  /** Worth trying again later without changing anything. */
  get transient(): boolean { return this.status === 0 || this.status === 429 || this.status >= 500; }
}

/** Private addresses may use plain http; anything on the public internet must use https. */
export function checkHubUrl(input: string): string {
  const raw = input.trim().replace(/\/+$/, ''), withScheme = /^https?:\/\//i.test(raw) ? raw : `${isPrivate(raw.split(/[:/]/)[0] ?? '') ? 'http' : 'https'}://${raw}`;
  const m = /^(https?):\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d{1,5})?(\/[\w./-]*)?$/i.exec(withScheme);
  if (!m) throw new HubError(0, 'bad_url', 'Enter an address like https://hub.example.com');
  if (m[1]!.toLowerCase() === 'http' && !isPrivate(m[2]!)) throw new HubError(0, 'insecure_url', 'Use an https address. Plain http is only allowed on your own network.');
  return withScheme;
}
export function isPrivate(host: string): boolean {
  const h = host.toLowerCase();
  if (h === 'localhost' || h === '[::1]' || /\.(local|lan|home\.arpa)$/.test(h)) return true;
  const ip = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)?.slice(1).map(Number); // full address only: "10.evil.com" is a public name
  if (!ip || ip.some((n) => n > 255)) return false;
  const [a, b] = ip as [number, number];
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

type Fetch = (url: string, init: Record<string, unknown>) => Promise<Response>;

export class Hub {
  private refreshing: Promise<void> | null = null;
  constructor(public session: Session, private readonly fetcher: Fetch, private readonly onSession: (s: Session | null) => Promise<void> | void) {}

  static async open(url: string, path: 'login' | 'register', email: string, password: string, device: string, fetcher: Fetch): Promise<Session> {
    const base = checkHubUrl(url);
    const r = await send(fetcher, `${base}/v1/auth/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, device_name: device }) });
    const s = await r.json() as Omit<Session, 'url' | 'email'>;
    return { url: base, email: email.toLowerCase(), access_token: s.access_token, refresh_token: s.refresh_token, user_id: s.user_id, device_id: s.device_id };
  }

  /**
   * The same hub at a new address, still signed in. Returns the session to keep. It is tried first, on a copy: at a wrong address
   * this throws and the present session stays as it was.
   */
  async moved(url: string): Promise<Session> {
    let next: Session | null = { ...this.session, url: checkHubUrl(url) };
    const probe = await send(this.fetcher, `${next.url}/healthz`, { method: 'GET' });
    if ((await probe.json().catch(() => null) as { ok?: boolean } | null)?.ok !== true) throw new HubError(0, 'not_a_hub', 'There is no hub at this address.');
    await new Hub(next, this.fetcher, (s) => { next = s; }).status();
    if (!next) throw new HubError(401, 'signed_out', 'This hub does not know your sign-in. Disconnect and sign in there instead.');
    return next;
  }

  async request(method: string, path: string, body?: unknown, extra: Record<string, unknown> = {}, retry = true): Promise<Response> {
    const token = this.session.access_token, binary = body instanceof Uint8Array;
    try {
      return await send(this.fetcher, this.session.url + path, {
        method, ...extra, body: body === undefined ? undefined : binary ? body : JSON.stringify(body, soundly),
        headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' }) },
      });
    } catch (e) {
      if (!(e instanceof HubError) || e.status !== 401 || !retry) throw e;
      if (this.session.access_token === token) await this.refresh();
      return this.request(method, path, body, extra, false);
    }
  }
  async json<T>(method: string, path: string, body?: unknown): Promise<T> { return await (await this.request(method, path, body)).json() as T; }

  /** Refresh tokens are single use, so parallel requests must share one refresh. */
  private refresh(): Promise<void> {
    this.refreshing ??= (async () => {
      try {
        const r = await send(this.fetcher, `${this.session.url}/v1/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: this.session.refresh_token }) });
        const s = await r.json() as Session;
        this.session = { ...this.session, access_token: s.access_token, refresh_token: s.refresh_token };
        await this.onSession(this.session);
      } catch (e) {
        if (e instanceof HubError && e.status === 401) await this.onSession(null);
        throw e;
      } finally { this.refreshing = null; }
    })();
    return this.refreshing;
  }

  /** `ids` says which keys this phone has for calculated ids. A hub with others answers 409, code `ids`, and takes nothing until `ids()` was asked. */
  async sync(cursor: number, ops: OutOp[], ids: string | null): Promise<Synced> {
    const body = { cursor, ops: ops.map(({ n: _n, ...o }) => o) };
    try { return await this.json<Synced>('POST', '/v2/sync', { ...body, ids }); } catch (e) {
      if (!(e instanceof HubError) || e.status !== 404) throw e;
      // A hub from before. It knows the ids that need no key, so a phone that has sealed its own would add everything a second time.
      if (ids) throw new HubError(426, 'update_hub', 'This hub is older than what is on this phone. Update the hub to go on syncing. Everything here is kept.');
      return this.json<Synced>('POST', '/v1/sync', body);
    }
  }
  /** The keys of the account. The hub learns those this phone has, which brings them back when it has lost them. */
  async ids(keys: string[]): Promise<string[]> { return (await this.json<{ keys: string[] }>('POST', '/v1/me/ids', { keys })).keys; }
  status() { return this.json<AiStatus>('GET', '/v1/ai/status'); }
  account() { return this.json<Account>('GET', '/v1/me'); }
  allowExternal(allow: boolean) { return this.json('PATCH', '/v1/me', { allow_external_ai: allow }); }
  async upload(id: string, data: Uint8Array) { await this.request('PUT', `/v1/attachments/${id}/content`, data); }
  /** Turns one spoken request into words. The hub does not keep the sound. */
  async speech(sound: Uint8Array, lang: string | null, signal?: AbortSignal): Promise<string> { return ((await (await this.request('POST', `/v1/ai/speech${lang ? `?lang=${lang}` : ''}`, sound, signal ? { signal } : {})).json()) as { text: string }).text; }
  async download(id: string): Promise<Uint8Array> { return new Uint8Array(await (await this.request('GET', `/v1/attachments/${id}/content`)).arrayBuffer()); }
  async process(itemId: string) { await this.request('POST', `/v1/items/${itemId}/process`); }
  async signOut() { await this.request('POST', '/v1/auth/logout').catch(() => undefined); }
  async changePassword(password: string, next: string) { await this.request('POST', '/v1/me/password', { password, new_password: next }); }
  async deleteAccount(password: string) { await this.request('POST', '/v1/me/delete', { password }); }
}

async function send(fetcher: Fetch, url: string, init: Record<string, unknown>): Promise<Response> {
  let r: Response;
  try { r = await fetcher(url, init); } catch (e) {
    if ((init.signal as AbortSignal | undefined)?.aborted) throw e;
    throw new HubError(0, 'offline', 'The hub could not be reached.');
  }
  if (r.ok) return r;
  let code = 'http_error', message = `The hub answered with an error (${r.status}).`;
  try { const e = (await r.json() as { error?: { code: string; message: string } }).error; if (e) { code = e.code; message = e.message; } } catch { /* not a hub response */ }
  throw new HubError(r.status, code, message);
}

export class HubLLM implements LLMProvider {
  readonly budget = 7000;
  constructor(private readonly hub: Hub, readonly place: 'hub' | 'external', readonly label: string) {}
  async *stream(messages: ChatMessage[], maxTokens: number, signal?: AbortSignal): AsyncIterable<string> {
    const r = await this.hub.request('POST', '/v1/ai/chat', { messages, max_tokens: maxTokens }, { signal });
    const reader = r.body!.getReader(), dec = new TextDecoder();
    let buf = '', done = false;
    while (!done) {
      const chunk = await reader.read();
      buf += chunk.value ? dec.decode(chunk.value, { stream: true }) : '';
      const lines = buf.split('\n');
      buf = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const e = JSON.parse(line.slice(6)) as { t?: string; done?: boolean; error?: string };
        if (e.error) throw new HubError(503, e.error, 'The language model on the hub stopped responding.');
        if (e.t) yield e.t;
        if (e.done) done = true;
      }
      if (chunk.done && !done) throw new HubError(0, 'interrupted', 'The answer was cut off.');
    }
  }
  async json(messages: ChatMessage[], schema: object, maxTokens: number): Promise<unknown> {
    return JSON.parse((await this.hub.json<{ content: string }>('POST', '/v1/ai/chat', { messages, schema, max_tokens: maxTokens })).content);
  }
}
export class HubEmbedder implements EmbeddingProvider {
  constructor(private readonly hub: Hub, readonly place: 'hub' | 'external', readonly model: string) {}
  async embed(texts: string[], query: boolean): Promise<string[]> { return (await this.hub.json<{ vectors: string[] }>('POST', '/v1/ai/embed', { texts, query })).vectors; }
}
