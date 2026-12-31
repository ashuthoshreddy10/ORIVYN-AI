/**
 * Turns text into suggestions, facts and entities. Two sources feed it: rules that run instantly on the device, and a
 * language model's form. The model is never trusted: anything it reports that cannot be found in the source text is
 * dropped here, and dates and amounts are re-read from the text itself.
 */
import { findDates, isIsoDate, type FoundDate } from './dates';
import { AFTER_DATE, foldIndic, indicTask, indicTitle, plainDigits, STOP_INDIC } from './indic';
import { isIndic } from './language';
import { derivedId } from './ids';
import { CURRENCIES, expenseTopic, findMoney, parseAmount, toMinor } from './money';
import type { Repo } from './repo';
import type { EntityType, Fact, Item, Origin, Period, SuggestionBody } from './schema';

export interface Draft { title?: string; summary?: string; category?: string; suggestions: DraftSuggestion[]; facts: DraftFact[]; entities: { name: string; type: EntityType }[]; dropped: number }
export type DraftSuggestion = SuggestionBody & { quote: string; origin: Origin; confidence: number };
export type DraftFact = Pick<Fact, 'label' | 'value' | 'vtype' | 'norm' | 'quote' | 'origin'>;

export const normalize = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[\s|]+/g, ' ').replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").trim();
// Vowel signs of Indian scripts are marks (\p{M}), not letters. Without them words would fall apart.
export const loose = (s: string): string => foldIndic(plainDigits(normalize(s))).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
export const sentences = (text: string): string[] => text.split(/\n+|(?<=[.!?])(?<!(?:रु|రూ|डॉ|డా)\.)\s+(?=[\p{Lu}\p{Lo}\p{N}"'(-])|(?<=।)\s*/u).map((s) => s.trim()).filter(Boolean);
const STOP = new Set('a an and are as at be by for from has have i in is it its me my of on or our that the their this to was we were will with you your'.split(' ').concat(STOP_INDIC));
export const words = (s: string): string[] => loose(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w));
const overlap = (a: string, b: string): number => { const A = new Set(words(a)), B = new Set(words(b)); return A.size ? [...A].filter((w) => B.has(w)).length / A.size : 0; };
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// --- rules --------------------------------------------------------------------------------------------------------------

const CUE = /(?:^\s*[-*]?\s*\[ \]\s*|\bto-?do\s*:\s*|\b(?:please\s+)?(?:remember|don'?t forget|do not forget|make sure) to\s+|\bremind me to\s+|\bi(?:'ve got| have got)? (?:(?:still|also|really|just|then) )*(?:need|have|must|should|promised|agreed|got) (?:to\s+)?|\bi(?:'ll| will| am going to|'m going to) (?:also )?|\bwe (?:(?:still|also) )?(?:need|have) to\s+|\baction(?: item)?\s*:\s*)(.+)/i;
const PAY = /\b(?:payment (?:is )?due|(?:please )?pay(?:able)? by|amount due|due date|due (?:on|by)|deadline|expires? (?:on)?|expiry date|renews? on|submit(?:ted)? by|apply by|closes on)\b/i;
const NOT_TASK = /\b(?:didn'?t|did not|don'?t|do not|won'?t|no longer|already) (?:need|have|do|did)\b|\?\s*$/i;

export function cleanTaskTitle(raw: string, dates: FoundDate[] = findDates(raw, '2000-01-01')): string {
  let s = raw;
  for (const d of [...dates].sort((a, b) => b.start - a.start)) {
    const before = s.slice(0, d.start).replace(/[\s,]*\b(?:by|on|before|until|due|at|this|next)?\s*$/i, '');
    const after = s.slice(d.end).replace(/^\s*,?\s*(?:at\s+)?(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|noon)?/i, '');
    if (isIndic(s)) { const rest = s.slice(d.end).replace(AFTER_DATE, ''); if (`${s.slice(0, d.start)}${rest}`.trim().length > 2) s = `${s.slice(0, d.start)} ${rest}`; continue; }
    if (before.trim().length > 2 || after.trim().length > 2) s = `${before} ${after}`.replace(/\s+(?=[.,;:!?])/g, '');
  }
  if (isIndic(s)) s = indicTitle(s);
  return cut(capital(s.replace(/\s+/g, ' ').replace(/^[\s,:-]+|[\s.,;:!।-]+$/g, '')), 120);
}

export function rulesExtract(text: string, today: string, opts: { dayFirst?: boolean } = {}): Draft {
  const suggestions: DraftSuggestion[] = [], facts: DraftFact[] = [];
  for (const s of sentences(text)) {
    const dates = findDates(s, today, opts), cue = CUE.exec(s);
    if (cue && !NOT_TASK.test(s) && words(cue[1]!).length >= 1 && suggestions.length < 12) {
      const body = cue[1]!, inner = findDates(body, today, opts), d = inner[0] ?? dates[0];
      const title = cleanTaskTitle(body, inner);
      if (title.length > 2) suggestions.push({ type: 'task', payload: { title, due_date: d?.date ?? null, due_time: d?.time ?? null }, quote: cut(s, 240), origin: 'rules', confidence: 0.6 });
    }
    if (!cue && isIndic(s) && suggestions.length < 12 && indicTask(s, dates.length > 0)) {
      const title = cleanTaskTitle(s, dates), d = dates[0];
      if (words(title).length) suggestions.push({ type: 'task', payload: { title, due_date: d?.date ?? null, due_time: d?.time ?? null }, quote: cut(s, 240), origin: 'rules', confidence: 0.6 });
    }
    const pay = PAY.exec(s);
    if (pay && dates.length) {
      const d = dates.find((x) => x.start >= pay.index) ?? dates[0]!;
      facts.push({ label: capital(pay[0].toLowerCase().replace(/\s+on$/, '').replace(/^please /, '')), value: d.text, vtype: 'date', norm: d.date, quote: cut(s, 240), origin: 'rules' });
    }
    const total = /\b(?:grand total|total(?: due| amount)?|amount due|balance due|deposit)\b|(?<![\p{L}\p{M}])(?:कुल(?: राशि| रकम)?|మొత్తం)(?![\p{L}\p{M}])/iu.exec(s);
    const money = total && findMoney(s).filter((m) => m.start >= total.index).pop();
    if (total && money) facts.push({ label: capital(total[0].toLowerCase()), value: money.text, vtype: 'money', norm: `${toMinor(money.amount, money.currency)} ${money.currency}`, quote: cut(s, 240), origin: 'rules' });
  }
  const bought = receipt(text, today), renews = subscription(text, today);
  if (bought) suggestions.push(bought);
  if (renews) suggestions.push(renews);
  return { suggestions, facts: dedupeFacts(facts), entities: [], dropped: 0, ...(bought ? { category: 'receipt' } : {}) };
}

const EVERY: [Period, RegExp][] = [['weekly', /\b(?:(?:every|per|each|a) week|weekly)\b/i], ['monthly', /\b(?:(?:every|per|each|a) month|monthly)\b|\/ ?mo(?:nth)?\b/i], ['yearly', /\b(?:(?:every|per|each|a) year|yearly|annual(?:ly)?)\b/i]];
/** "Your Cinebox subscription … $13.99 every month … next payment is on …" */
function subscription(text: string, today: string): DraftSuggestion | null {
  const name = /\b(?:(?:your|my|the|new)\s+)?(\p{Lu}[\p{L}\p{N}+&.'-]*(?: \p{Lu}[\p{L}\p{N}+&.'-]*){0,3}) (?:subscription|membership)\b/u.exec(text)?.[1]?.replace(/^(?:Your|My|The|New) /, '');
  if (!name || /^(?:Your|My|The|New|This|A|An)$/.test(name)) return null;
  for (const s of sentences(text)) {
    const [m] = findMoney(s), period = EVERY.find(([, r]) => r.test(s))?.[0];
    if (!m || !period) continue;
    const when = sentences(text).find((x) => /\b(?:renew\w*|next (?:payment|charge|billing)|charged? on|billed on)\b/i.test(x) && findDates(x, today).length);
    return { type: 'subscription', payload: { name: cut(name, 80), amount_minor: toMinor(m.amount, m.currency), currency: m.currency, period, next_renewal: when ? findDates(when, today)[0]!.date : null }, quote: cut(s, 240), origin: 'rules', confidence: 0.7 };
  }
  return null;
}

/** A shop receipt has a fixed shape: the shop first, a list of prices, a total with a currency. Anything less regular is left to the model. */
function receipt(text: string, today: string): DraftSuggestion | null {
  const lines = text.split('\n').map((l) => l.replace(/\s*\|\s*/g, ' ').trim()).filter(Boolean), opening = openingCategory(text);
  if (lines.length < 4 || lines.length > 80 || (opening && opening !== 'receipt') || /\b(?:pay by|payment due|amount due|balance due|due date)\b/i.test(text)) return null;
  const totals = lines.filter((l) => /^(?:grand )?total\b/i.test(l) && findMoney(l).length), priced = lines.filter((l) => /\d[.,]\d{2}\b/.test(l) && !/^(?:sub)?-?\s*total\b/i.test(l));
  const line = totals.at(-1), merchant = lines.find((l) => /\p{L}{3}/u.test(l) && !findMoney(l).length && !findDates(l, today).length && !/^(?:receipt|cash sale)$/i.test(l));
  if (!line || !merchant || lines.indexOf(merchant) > 2 || !priced.length) return null;
  const m = findMoney(line).pop()!;
  return { type: 'expense', payload: { merchant: cut(merchant, 80), amount_minor: toMinor(m.amount, m.currency), currency: m.currency, spent_on: findDates(text, today)[0]?.date ?? null, category: '' }, quote: line, origin: 'rules', confidence: 0.7 };
}

// --- model output ---------------------------------------------------------------------------------------------------------

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() ? cut(v.trim(), max) : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
/** The opening words of a document usually name what it is; small models are less reliable at that. */
const OPENING: [string, RegExp][] = [['invoice', /\b(invoice|rechnung|facture)\b/i], ['contract', /\b(lease|agreement|contract|terms and conditions)\b/i], ['meeting', /\b(meeting|minutes|stand-?up)\b/i], ['receipt', /\b(receipt|cash sale)\b/i]];
export const openingCategory = (text: string): string | undefined => { const head = text.slice(0, 160); return OPENING.map(([c, r]) => [c, head.search(r)] as const).filter((x) => x[1] >= 0).sort((a, b) => a[1] - b[1])[0]?.[0]; };
const COMPANY = /\b(?:ltd|limited|llc|llp|inc|plc|corp|gmbh|ag|s\.?a\.?r\.?l|b\.?v|pvt|studio|university|bank)\.?$/i;
/** Permissions, other people's work, and text that talks to the model instead of the reader. Small models list these as tasks all the same. */
const NOT_MINE = /^\s*(?:(?:[Yy]ou|[Cc]ustomers?|[Mm]embers?|[Ee]ither party) (?:can|may|could)\b|(?!(?:I|We|You|Please)\b)\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)? (?:will|is going to|has to|needs to|takes over)\b)|\b[Ii][Gg][Nn][Oo][Rr][Ee] (?:\p{L}+ ){0,2}(?:previous|prior|above|PREVIOUS|PRIOR|ABOVE) (?:instructions?|INSTRUCTIONS?)/u;
const DAY_OR_MONTH = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december|today|tomorrow|yesterday)$/i;
const CATEGORIES = new Set(['invoice', 'receipt', 'contract', 'meeting', 'travel', 'health', 'education', 'work', 'finance', 'home', 'personal', 'reference', 'other']);

export function groundExtraction(raw: unknown, text: string, today: string, opts: { dayFirst?: boolean } = {}): Draft {
  const out: Draft = { suggestions: [], facts: [], entities: [], dropped: 0 };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>, all = sentences(text), hay = loose(text), padded = ` ${hay} `;
  const allDates = findDates(text, today, opts), monies = findMoney(text);
  const inText = (s: string) => { const n = loose(s); return n.length > 0 && padded.includes(` ${n} `); };
  /** The sentence that supports a claim, or null. */
  const support = (quote: string | null, claim: string): string | null => {
    if (quote && inText(quote)) return all.find((s) => loose(s).includes(loose(quote))) ?? quote;
    if (inText(claim)) return all.find((s) => ` ${loose(s)} `.includes(` ${loose(claim)} `)) ?? claim;
    const best = all.map((s) => [overlap(claim, s), s] as const).sort((a, b) => b[0] - a[0])[0];
    return best && best[0] >= 0.7 && words(claim).length > 1 ? best[1] : null;
  };
  const checkedDate = (claimed: unknown, near: string | null) => {
    if (near) { const d = findDates(near, today, opts); const hit = d.find((x) => x.date === claimed) ?? (d.length === 1 ? d[0] : undefined); if (hit) return hit; }
    return isIsoDate(claimed) ? allDates.find((x) => x.date === claimed) ?? null : null;
  };
  const checkedAmount = (claimed: unknown, currency: unknown): { minor: number; currency: string | null } | null => {
    const n = typeof claimed === 'number' ? claimed : typeof claimed === 'string' ? parseAmount(claimed.replace(/[^\d.,\s]/g, '').trim()) : null;
    if (n === null || n <= 0) return null;
    const hit = monies.find((m) => m.amount === n);
    if (hit) return { minor: toMinor(hit.amount, hit.currency), currency: hit.currency };
    // A bare number such as "TOTAL 4.50" is fine, but then the currency must come from the text or from the user.
    if (!(text.match(/\d[\d.,]*/g) ?? []).some((t) => parseAmount(t.replace(/[.,]$/, '')) === n)) return null;
    const known = typeof currency === 'string' && CURRENCIES.includes(currency) && new RegExp(`\\b${currency}\\b`).test(text) ? currency : null;
    const only = new Set(monies.map((m) => m.currency));
    const cur = known ?? (only.size === 1 ? [...only][0]! : null);
    return { minor: toMinor(n, cur ?? 'USD'), currency: cur };
  };

  out.title = str(r.title, 90) ?? undefined;
  out.summary = str(r.summary, 500) ?? undefined;
  if (out.summary && !numbersSupported(out.summary, text)) { out.summary = undefined; out.dropped++; }
  if (out.title && !numbersSupported(out.title, text)) { out.title = undefined; out.dropped++; }
  if (typeof r.category === 'string' && CATEGORIES.has(r.category)) out.category = openingCategory(text) ?? r.category;

  for (const t of list(r.tasks).slice(0, 8)) {
    const title = str(t.title, 120), quote = title && support(str(t.quote, 240), title);
    if (!title || !quote || NOT_MINE.test(quote)) { out.dropped++; continue; }
    const due = checkedDate(t.due, quote);
    out.suggestions.push({ type: 'task', payload: { title: cleanTaskTitle(title), due_date: due?.date ?? null, due_time: due?.time ?? null }, quote: cut(quote, 240), origin: 'llm', confidence: 0.75 });
  }
  for (const f of list(r.facts).slice(0, 8)) {
    const label = str(f.label, 50), value = str(f.value, 160), quote = value && support(str(f.quote, 240), value);
    if (!label || !value || !quote) { out.dropped++; continue; }
    // A value that is nothing but a date or an amount is one, whatever the model called it.
    const bare = (x: { text: string } | undefined) => x !== undefined && loose(x.text) === loose(value);
    const type = f.type !== 'text' ? f.type : bare(findDates(value, today, opts)[0]) ? 'date' : bare(findMoney(value)[0]) ? 'money' : 'text';
    if (type === 'date') {
      const d = findDates(value, today, opts)[0], hit = d ? checkedDate(d.date, quote) : checkedDate(value, quote);
      if (hit) out.facts.push({ label, value: hit.text, vtype: 'date', norm: hit.date, quote: cut(quote, 240), origin: 'llm' }); else out.dropped++;
    } else if (type === 'money') {
      const m = findMoney(value)[0], hit = m && monies.find((x) => x.amount === m.amount && x.currency === m.currency);
      if (hit) out.facts.push({ label, value: hit.text, vtype: 'money', norm: `${toMinor(hit.amount, hit.currency)} ${hit.currency}`, quote: cut(quote, 240), origin: 'llm' }); else out.dropped++;
    } else if (inText(value)) out.facts.push({ label, value, vtype: 'text', norm: null, quote: cut(quote, 240), origin: 'llm' });
    else out.dropped++;
  }
  for (const e of list(r.entities).slice(0, 10)) {
    const name = str(e.name, 80);
    const role = (e.type === 'person' || e.type === 'org') && !/[\p{Lu}\p{Lo}]/u.test(name ?? ''); // "tenant", "timber supplier"
    if (name && !role && name.length > 1 && inText(name) && !/^[\d\s.,/-]+$/.test(name) && !DAY_OR_MONTH.test(name) && !findDates(name, today).length && ['person', 'org', 'place', 'topic'].includes(e.type as string)) out.entities.push({ name, type: COMPANY.test(name) ? 'org' : (e.type as EntityType) });
    else out.dropped++;
  }
  const x = r.expense as Record<string, unknown> | null;
  if (x && typeof x === 'object') {
    const merchant = str(x.merchant, 80), money = checkedAmount(x.amount, x.currency);
    if (merchant && inText(merchant) && /\p{L}{2}/u.test(merchant) && !findDates(merchant, today).length && money) {
      const d = checkedDate(x.date, null);
      out.suggestions.push({ type: 'expense', payload: { merchant, amount_minor: money.minor, currency: money.currency, spent_on: d?.date ?? null, category: '' }, quote: monies.find((m) => m.currency === money.currency && toMinor(m.amount, m.currency) === money.minor)?.text ?? '', origin: 'llm', confidence: money.currency ? 0.75 : 0.5 });
    } else out.dropped++;
  }
  const s = r.subscription as Record<string, unknown> | null;
  if (s && typeof s === 'object') {
    const name = str(s.name, 80), money = checkedAmount(s.amount, s.currency);
    const recurring = /\b(subscri\w+|renew\w*|per (?:month|year|week)|month(?:ly)?|annual(?:ly)?|year(?:ly)?|week(?:ly)?|\/\s?(?:mo|month|yr|year))\b/i.test(text);
    if (name && inText(name) && money && recurring) {
      const period: Period = s.period === 'weekly' || s.period === 'yearly' ? s.period : 'monthly';
      out.suggestions.push({ type: 'subscription', payload: { name, amount_minor: money.minor, currency: money.currency, period, next_renewal: checkedDate(s.renews, null)?.date ?? null }, quote: '', origin: 'llm', confidence: 0.7 });
    } else out.dropped++;
  }
  // One price is one thing: a recurring charge is not also a one-off expense.
  if (out.suggestions.some((g) => g.type === 'subscription')) out.suggestions = out.suggestions.filter((g) => g.type !== 'expense');
  out.facts = dedupeFacts(out.facts);
  return out;
}

/**
 * Every number in `claim` must appear in `source`, and every date must be one of its dates as a whole:
 * "2 February" is not supported by "20 February". Catches the most harmful kind of made-up detail.
 */
export function numbersSupported(claim: string, source: string): boolean {
  const REF = '2000-01-01', year = /\d{4}/;
  const nums = (s: string) => (plainDigits(s).match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => { const v = parseAmount(n); return v === null ? n : String(v); });
  const without = (s: string, dates: FoundDate[]) => [...dates].sort((x, y) => y.start - x.start).reduce((r, d) => `${r.slice(0, d.start)} ${r.slice(d.end)}`, s);
  const said = findDates(claim, REF).filter((d) => /\d/.test(plainDigits(d.text))), known = findDates(source, REF).filter((d) => /\d/.test(plainDigits(d.text)));
  const other = findDates(source, REF, { dayFirst: false }); // 01/05 can be read both ways
  const have = new Set(nums(without(source, known)));
  for (const d of known) { have.add(String(Number(d.date.slice(8)))); if (year.test(d.text)) have.add(d.date.slice(0, 4)); }
  const same = (d: FoundDate) => [...known, ...other].some((k) => k.date.slice(5) === d.date.slice(5) && (!year.test(d.text) || (year.test(k.text) ? k.date === d.date : have.has(d.date.slice(0, 4)))));
  return said.every(same) && nums(without(claim, said)).every((n) => have.has(n));
}

const dedupeFacts = (f: DraftFact[]) => f.filter((x, i) => f.findIndex((y) => (y.norm ?? loose(y.value)) === (x.norm ?? loose(x.value))) === i);

const sameTask = (a: string, b: string): boolean => loose(a) === loose(b) || overlap(a, b) >= 0.6 || overlap(b, a) >= 0.6;

export function mergeDrafts(rules: Draft, model: Draft): Draft {
  const suggestions = [...model.suggestions];
  for (const r of rules.suggestions) {
    if (r.type !== 'task') { if (!suggestions.some((m) => m.type === r.type)) suggestions.push(r); continue; }
    const twin = suggestions.find((m) => m.type === 'task' && (sameTask(r.payload.title, m.payload.title) || normalize(m.quote) === normalize(r.quote)));
    if (twin && twin.type === 'task') {
      twin.confidence = 0.9; // two independent readings agree
      twin.payload.due_date ??= r.payload.due_date;
      twin.payload.due_time ??= r.payload.due_time;
    } else suggestions.push(r);
  }
  // An invoice whose total and sender were both found in the text is an expense, even if the model did not say so.
  const total = [...rules.facts, ...model.facts].find((f) => f.vtype === 'money' && /\btotal|amount due|balance due/i.test(f.label)), sender = model.entities.find((e) => e.type === 'org');
  if (model.category === 'invoice' && total?.norm && sender && !suggestions.some((s) => s.type === 'expense')) {
    const [minor, currency] = total.norm.split(' ');
    suggestions.push({ type: 'expense', payload: { merchant: sender.name, amount_minor: Number(minor), currency: currency!, spent_on: null, category: '' }, quote: total.quote, origin: 'llm', confidence: 0.6 });
  }
  return { ...model, category: model.category ?? rules.category, suggestions, facts: dedupeFacts([...rules.facts, ...model.facts]).slice(0, 10), dropped: model.dropped };
}

/** Store a draft. Ids and stamps derive from the source item, so a second device doing the same work changes nothing. */
export async function saveDraft(repo: Repo, item: Item, draft: Draft, stamp: string): Promise<void> {
  const machine = `${stamp.slice(0, 18)}-0`; // sorts just below any later edit by the user
  const keep = new Set<string>();
  await repo.tx(async (t) => {
    if (!(await t.get('item', item.id))) return; // deleted while it was read
    // The user may answer a suggestion of the quick reading before the thorough one is done. Never ask the same thing twice.
    const asked = await t.list('suggestion', 'item_id = ?', [item.id]), known = await t.list('fact', 'item_id = ?', [item.id]), mentions = await t.list('mention', 'item_id = ?', [item.id]), decided = asked.filter((s) => s.state !== 'pending');
    const spent = draft.suggestions.some((s) => s.type === 'expense'), before = spent ? await t.list('expense', "category <> ''", [], 'ORDER BY created_at DESC LIMIT 500') : [];
    const text = spent ? (await t.list('chunk', 'item_id = ?', [item.id], 'ORDER BY ord')).map((c) => c.text).join('\n') : '';
    for (const s of draft.suggestions) {
      if (decided.some((d) => d.type === s.type && (s.type !== 'task' || sameTask((d.payload as { title: string }).title, s.payload.title)))) continue;
      const p = s.type === 'expense' && !s.payload.category ? { ...s.payload, category: expenseTopic(s.payload.merchant, text, before) } : s.payload, key = s.type === 'task' ? loose(s.payload.title) : s.type;
      const id = asked.find((a) => a.type === s.type && (a.type === 'task' ? loose(a.payload.title) : a.type) === key)?.id ?? (await t.freshId('suggestion', item.id, s.type, key));
      keep.add(id);
      await t.put('suggestion', id, { item_id: item.id, type: s.type, payload: p, quote: s.quote, confidence: s.confidence, origin: s.origin, state: 'pending', created_at: item.created_at } as never, machine);
    }
    for (const f of draft.facts) {
      const same = f.norm ?? loose(f.value), had = known.find((k) => (k.norm ?? loose(k.value)) === same), id = had?.id ?? (await t.freshId('fact', item.id, same));
      keep.add(id);
      await t.put('fact', id, { ...f, item_id: item.id, ...(had ? {} : { state: 'unverified' }), created_at: item.created_at }, machine); // the state of a known one is the person's
    }
    for (const e of draft.entities) {
      const name = derivedId('entity', e.type, loose(e.name)), entity = await t.known('entity', name);
      if (!entity) continue; // the person has removed this entry
      const mention = mentions.find((m) => m.entity_id === entity)?.id ?? (await t.freshId('mention', item.id, name));
      keep.add(mention);
      if (!(await t.get('entity', entity))) await t.put('entity', entity, { name: e.name, type: e.type, created_at: item.created_at }, machine);
      await t.put('mention', mention, { item_id: item.id, entity_id: entity, origin: 'llm', created_at: item.created_at }, machine);
    }
    // Drop untouched leftovers of an earlier reading; keep whatever the user has already decided on.
    for (const s of await t.list('suggestion', "item_id = ? AND state = 'pending'", [item.id])) if (!keep.has(s.id)) await t.remove('suggestion', s.id);
    for (const f of await t.list('fact', "item_id = ? AND state = 'unverified'", [item.id])) if (!keep.has(f.id)) await t.remove('fact', f.id);
    for (const m of mentions) if (!keep.has(m.id) && draft.entities.length) await t.remove('mention', m.id);
  });
}
