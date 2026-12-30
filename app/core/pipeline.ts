/** From a capture to searchable, reviewable knowledge. */
import type { EmbeddingProvider, LLMProvider, Parsed, Segment } from './ai';
import contract from './contract.json';
import { isoDate } from './dates';
import { groundExtraction, mergeDrafts, rulesExtract, saveDraft } from './extract';
import type { Repo } from './repo';
import type { Chunk, Item } from './schema';

const SIZE = 900;
const plain = (text: string, page: number | null = null): Segment => ({ text, page, section: null, source: 'text', confidence: null, t0: null, t1: null });

/** Same rules as `chunk` in hub/orivyn/worker.py. */
/** Small speech models may leave out all punctuation. Pauses then mark the sentences, which finding tasks depends on. */
export function punctuate(segments: Segment[]): Segment[] {
  const speech = segments.filter((s) => s.source === 'transcript');
  if (speech.length < 2 || speech.some((s) => /[.!?…。।]["')]?$/.test(s.text.trim()))) return segments;
  return segments.map((s, i) => (s.source === 'transcript' && /[\p{L}\p{N}]$/u.test(s.text.trim()) && /^\s*[\p{Lu}\p{N}]/u.test(segments[i + 1]?.text ?? 'X') ? { ...s, text: `${s.text.trim()}.` } : s));
}

export function chunkSegments(segments: Segment[]): Segment[] {
  const out: (Segment & { c: (number | null)[] })[] = [];
  for (const s of segments) {
    const pieces: string[] = [];
    let rest = s.text.trim();
    while (rest.length > SIZE * 1.4) {
      const head = rest.slice(0, SIZE);
      let at = Math.max(head.lastIndexOf('. '), head.lastIndexOf('\n'), head.lastIndexOf('? '), head.lastIndexOf('! '), head.lastIndexOf('। ')) + 1;
      if (at <= SIZE / 2) at = head.lastIndexOf(' ') > SIZE / 2 ? head.lastIndexOf(' ') : rest.codePointAt(SIZE - 1)! > 0xffff ? SIZE - 1 : SIZE; // never through an emoji
      pieces.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) pieces.push(rest);
    for (const p of pieces) {
      const last = out[out.length - 1];
      if (last && last.text.length + p.length < SIZE && last.page === s.page && last.section === s.section && last.source === s.source) {
        last.text += (s.source === 'transcript' ? ' ' : '\n') + p;
        last.t1 = s.t1;
        last.c.push(s.confidence);
      } else out.push({ ...s, text: p, c: [s.confidence] });
    }
  }
  return out.map(({ c, ...s }) => { const known = c.filter((x): x is number => x !== null); return { ...s, confidence: known.length ? Math.min(...known) : null }; });
}

export async function storeParsed(repo: Repo, item: Item, parsed: Parsed, engine: string | null): Promise<void> {
  const chunks = chunkSegments(punctuate(parsed.segments));
  await repo.tx(async (t) => {
    // One passage for each place. The one that is there is kept, whichever device made it; what is left over goes.
    const old = await t.list('chunk', 'item_id = ?', [item.id], 'ORDER BY ord, id'), kept = chunks.map((_, ord) => old.find((o) => o.ord === ord));
    for (const c of old) if (!kept.includes(c)) await t.remove('chunk', c.id);
    for (const [ord, c] of chunks.entries()) {
      const before = kept[ord];
      if (before?.text === c.text && before.page === c.page) continue;
      await t.put('chunk', before?.id ?? (await t.freshId('chunk', item.id, ord)), { ...c, ord, item_id: item.id, embedding: null, embed_model: null });
    }
    await t.put('item', item.id, { status: 'ready', error: chunks.length ? null : item.kind === 'voice' ? 'No speech was heard in this recording.' : 'No readable text was found.', lang: parsed.lang, extraction: null, reviewed: false, engine });
  });
  await review(repo, item.id);
}

const passages = (body: string): Segment[] => body.split(/\n{2,}/).filter((p) => p.trim()).map((p) => plain(p));
/** Notes and links: text is already here, so they are searchable the moment they are saved. */
export async function indexText(repo: Repo, itemId: string): Promise<void> {
  const item = await repo.get('item', itemId);
  if (item) await storeParsed(repo, item, { segments: passages(item.body), pages: null, lang: null }, null);
}

/** Until 30 December 2026 a note that had been shortened and then grew again lost the passages it had once had. Its text is all there. */
export async function repairPassages(repo: Repo): Promise<number> {
  let n = 0;
  const short = await repo.db.all<{ id: string }>("SELECT id FROM item WHERE deleted = 0 AND kind IN ('note', 'link') AND status = 'ready' AND length(body) > (SELECT coalesce(sum(length(c.text)), 0) FROM chunk c WHERE c.item_id = item.id AND c.deleted = 0)");
  for (const { id } of short) {
    const body = (await repo.get('item', id))?.body ?? '';
    if ((await repo.count('chunk', 'item_id = ?', [id])) < chunkSegments(passages(body)).length) { await indexText(repo, id); n++; }
  }
  return n;
}

export const itemText = async (repo: Repo, itemId: string): Promise<string> =>
  (await repo.list('chunk', 'item_id = ?', [itemId], 'ORDER BY ord')).map((c: Chunk) => c.text).join('\n');

/** Ground whatever has been extracted so far and store the result for the user to review. */
export async function review(repo: Repo, itemId: string): Promise<void> {
  const item = await repo.get('item', itemId);
  if (!item) return;
  const text = await itemText(repo, itemId), day = isoDate(new Date(item.occurred_at ?? item.created_at));
  const rules = rulesExtract(text, day), draft = item.extraction ? mergeDrafts(rules, groundExtraction(item.extraction, text, day)) : rules;
  const [row] = await repo.db.all<{ clock: string }>('SELECT clock FROM item WHERE id = ?', [itemId]);
  const clocks = JSON.parse(row!.clock) as Record<string, string>;
  await saveDraft(repo, item, draft, clocks.reviewed ?? clocks.created_at!);
  const defaultTitle = !item.title || (item.kind !== 'note' && item.kind !== 'link' && clocks.title === clocks.created_at);
  await repo.put('item', itemId, {
    reviewed: true,
    ...(defaultTitle && draft.title ? { title: draft.title } : {}),
    ...(draft.summary && draft.summary !== item.summary ? { summary: draft.summary } : {}),
    ...(draft.category && !item.category ? { category: draft.category } : {}),
  });
}

/** Rows a hub finished while we were away. */
export async function reviewPending(repo: Repo): Promise<number> {
  const items = await repo.list('item', "status = 'ready' AND reviewed = 0", [], 'LIMIT 50');
  for (const i of items) await review(repo, i.id);
  return items.length;
}

export function extractionPrompt(text: string, capturedAt: number) {
  const d = new Date(capturedAt), max = contract.max_chars;
  const body = text.length <= max ? text : `${text.slice(0, (max * 3) / 4)}\n[…]\n${text.slice(-max / 4)}`;
  return [{ role: 'system' as const, content: contract.system },
    { role: 'user' as const, content: `Capture date: ${isoDate(d)} (${d.toLocaleDateString('en-US', { weekday: 'long' })})\n\n<text>\n${body}\n</text>` }];
}

/** How often a model failed on a note or a passage since the app started. Those wait behind the others, so that one of them cannot stop the rest. */
const failed = new Map<string, number>();
const tries = (x: { id: string }) => failed.get(x.id) ?? 0;
const fairly = (a: { id: string }, b: { id: string }) => tries(a) - tries(b);

/** Second pass with a language model for items only the rules have read. Newest first; stops at the first failure. */
export async function enrich(repo: Repo, llm: LLMProvider, max = 5): Promise<number> {
  const waiting = (await repo.db.all<{ id: string }>("SELECT id FROM item WHERE deleted = 0 AND status = 'ready' AND engine IS NULL AND extraction IS NULL ORDER BY created_at DESC")).sort(fairly);
  let n = 0;
  for (const { id } of waiting.slice(0, max)) {
    const i = await repo.get('item', id);
    if (!i) continue;
    const text = await itemText(repo, i.id);
    if (text.length < 25) { await repo.put('item', i.id, { engine: 'rules' }); continue; }
    let out: unknown;
    try { out = await llm.json(extractionPrompt(text.slice(0, llm.budget), i.occurred_at ?? i.created_at), contract.schema, 1200); } catch (e) {
      failed.set(i.id, tries(i) + 1);
      if (!(e instanceof SyntaxError)) throw e; // the model is away or busy: later
    }
    if (text !== (await itemText(repo, i.id))) continue; // edited meanwhile; the next pass picks it up
    // An answer that cannot be read, mostly one that was cut off, would be the same again. The rules have read the note, and an edit is a new chance.
    if (out === undefined) { await repo.put('item', i.id, { engine: 'rules' }); continue; }
    await repo.put('item', i.id, { extraction: out, engine: llm.place, reviewed: false });
    await review(repo, i.id);
    n++;
  }
  return n;
}

/** A title gives a passage its subject, which measurably helps finding it (docs/AI_EVALUATION.md). File names do not. Same rule in hub/orivyn/worker.py. */
export const embedText = (title: string, text: string): string => (title && !/\.\w{2,5}$/.test(title) && !text.startsWith(title) ? `${title}\n${text}` : text);

/** Passages without numbers for search by meaning, or with those of a model that is no longer in use. */
export const TO_EMBED = 'embedding IS NULL OR embed_model IS NOT ?';
export async function embedPending(repo: Repo, e: EmbeddingProvider, max = 64): Promise<number> {
  const waiting = (await repo.db.all<{ id: string }>(`SELECT id FROM chunk WHERE deleted = 0 AND (${TO_EMBED}) ORDER BY created_at DESC`, [e.model])).sort(fairly).slice(0, max);
  const all = new Map((await repo.list('chunk', `id IN (${waiting.map(() => '?').join(',')})`, waiting.map((c) => c.id))).map((c) => [c.id, c])), rows = waiting.flatMap((c) => all.get(c.id) ?? []);
  const titles = new Map((rows.length ? await repo.list('item', `id IN (${[...new Set(rows.map((c) => c.item_id))].map(() => '?').join(',')})`, [...new Set(rows.map((c) => c.item_id))]) : []).map((i) => [i.id, i.title]));
  for (let i = 0; i < rows.length;) {
    // One that failed before goes alone. In company it would take the others down with it.
    const batch = rows.slice(i, i + (tries(rows[i]!) ? 1 : 16)).filter((c, j) => !j || !tries(c));
    let vectors: string[];
    try { vectors = await e.embed(batch.map((c) => embedText(titles.get(c.item_id) ?? '', c.text)), false); } catch (x) { for (const c of batch) failed.set(c.id, tries(c) + 1); throw x; }
    await repo.tx(async (t) => { for (const [j, c] of batch.entries()) if ((await t.get('chunk', c.id))?.text === c.text) await t.put('chunk', c.id, { embedding: vectors[j]!, embed_model: e.model }); });
    i += batch.length;
  }
  return rows.length;
}
