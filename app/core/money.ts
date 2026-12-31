import { addDays, addMonths } from './dates';
import { plainDigits } from './indic';
import type { Repo } from './repo';
import type { Expense, Period, Subscription } from './schema';

const SYMBOL: Record<string, string> = { '$': 'USD', '£': 'GBP', '€': 'EUR', '₹': 'INR', '¥': 'JPY', 'US$': 'USD', 'C$': 'CAD', 'A$': 'AUD', 'Rs': 'INR', 'Rs.': 'INR', 'रु': 'INR', 'रु.': 'INR', 'రూ': 'INR', 'రూ.': 'INR' };
export const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'JPY', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'SGD', 'AED', 'BRL', 'MXN', 'ZAR', 'NZD'];
const ZERO_DECIMAL = new Set(['JPY', 'KRW', 'VND', 'CLP']);
export const decimals = (currency: string): number => (ZERO_DECIMAL.has(currency) ? 0 : 2);

/** Handles 1,234.50 / 1.234,50 / 1 234,50 / 1,23,456.00. Returns null rather than guess at a malformed number. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (!/^\d{1,3}(?:[\s\u00a0']\d{3})+(?:[.,]\d{1,2})?$|^\d[\d.,]*$/.test(s)) return null;
  s = s.replace(/[\s\u00a0']/g, '');
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  if (last >= 0) {
    const tail = s.length - last - 1, sep = s[last]!, multiple = s.split(sep).length > 2;
    const decimal = tail <= 2 && tail > 0 && !multiple;
    s = decimal ? `${s.slice(0, last).replace(/[.,]/g, '')}.${s.slice(last + 1)}` : s.replace(/[.,]/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) && n < 1e12 ? n : null;
}

export interface FoundMoney { amount: number; currency: string; text: string; start: number }
const CODE = CURRENCIES.join('|');
// Groups after a space are always three digits, and never follow a date, a time or decimals: "$5 20 minutes ago" is $5.
// shortcut: "$5 200 metres" still reads as 5200, because "€5 200" is written like that. The person sees the amount before it is saved.
const NUMBER = '(?<!\\d)(?:(?<!\\d[,/:.-])\\d{1,3}(?:[\\u00a0 ]\\d{3})+(?:[.,]\\d{1,2})?(?!\\d)|\\d{1,3}(?:[,.]\\d{2,3})*(?:[.,]\\d{1,2})?(?!\\d)|\\d+(?:[.,]\\d{1,2})?(?!\\d))';
const MONEY = new RegExp(`(?:(US\\$|C\\$|A\\$|[$£€₹¥]|Rs\\.?|(?<![\\p{L}\\p{M}])(?:रु|రూ)\\.?|\\b(?:${CODE}))\\s?(${NUMBER}))|(?:(${NUMBER})\\s?(€|£|\\b(?:${CODE})\\b|euros?\\b|dollars?\\b|रुपये|रुपए|रुपया|रुपयों|रूपये|రూపాయలు|రూపాయల|రూపాయలకు|రూ\\.?(?![\\p{L}\\p{M}])|rupees))`, 'gu');
// Without named groups: Hermes, which runs this on phones, leaves them empty in this pattern.
export const currencyOf = (w: string | undefined): string | undefined => !w || SYMBOL[w] || CURRENCIES.includes(w) ? undefined : /^euro/.test(w) ? 'EUR' : /^dollar/.test(w) ? 'USD' : 'INR';

export function findMoney(raw: string): FoundMoney[] {
  const out: FoundMoney[] = [], text = plainDigits(raw);
  for (const m of text.matchAll(MONEY)) {
    const amount = parseAmount((m[2] ?? m[3])!), sign = currencyOf(m[4]) ?? (m[1] ?? m[4])!;
    if (amount !== null) out.push({ amount, currency: SYMBOL[sign] ?? sign, text: raw.slice(m.index, m.index + m[0].length).trim(), start: m.index });
  }
  return out;
}

export const toMinor = (amount: number, currency: string): number => Math.round(amount * 10 ** decimals(currency));
export function formatMoney(minor: number, currency: string, locale?: string): string {
  const d = decimals(currency);
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: d, maximumFractionDigits: d }).format(minor / 10 ** d);
  } catch {
    return `${currency} ${(minor / 10 ** d).toFixed(d)}`;
  }
}

/** Until 27 December 2026 a currency written as a word was saved as that word on phones ("rupees" for INR), which a hub does not accept. */
export async function repairCurrencies(repo: Repo): Promise<number> {
  let n = 0;
  const right = (c: string | null | undefined) => (c && c.length > 3 ? findMoney(`1 ${c}`)[0]?.currency : undefined);
  for (const kind of ['expense', 'subscription'] as const) for (const r of await repo.list(kind, 'length(currency) > 3')) { const currency = right(r.currency); if (currency) { await repo.put(kind, r.id, { currency }); n++; } }
  for (const s of await repo.list('suggestion', "type IN ('expense', 'subscription') AND state = 'pending'")) { const p = s.payload as { currency?: string | null }, currency = right(p.currency); if (currency) { await repo.put('suggestion', s.id, { payload: { ...s.payload, currency } as never }); n++; } }
  return n;
}

/** Amounts in different currencies are never added together. */
export function totals(rows: { amount_minor: number; currency: string }[]): [string, number][] {
  const sum = new Map<string, number>();
  for (const r of rows) sum.set(r.currency, (sum.get(r.currency) ?? 0) + r.amount_minor);
  return [...sum].sort((a, b) => b[1] - a[1]);
}
export function byCategory(rows: Expense[], currency: string): [string, number][] {
  const sum = new Map<string, number>();
  for (const r of rows) if (r.currency === currency) sum.set(r.category || 'Uncategorised', (sum.get(r.category || 'Uncategorised') ?? 0) + r.amount_minor);
  return [...sum].sort((a, b) => b[1] - a[1]);
}
export function byMonth(rows: Expense[], currency: string, thisMonth: string, count = 6): { month: string; total: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const month = addMonths(`${thisMonth}-01`, i - count + 1).slice(0, 7);
    return { month, total: rows.filter((r) => r.currency === currency && r.spent_on?.startsWith(month)).reduce((s, r) => s + r.amount_minor, 0) };
  });
}
export const step = (date: string, period: Period, day?: number): string =>
  period === 'weekly' ? addDays(date, 7) : addMonths(date, period === 'monthly' ? 1 : 12, day);
/** The next renewal on or after today. Renewal dates are entered once and roll forward by themselves. */
export function nextRenewal(s: Pick<Subscription, 'next_renewal' | 'period'>, today: string): string | null {
  if (!s.next_renewal) return null;
  const day = Number(s.next_renewal.slice(8));
  let d = s.next_renewal;
  for (let i = 0; d < today && i < 3000; i++) d = step(d, s.period, day);
  return d;
}
export const monthlyMinor = (s: Subscription): number => Math.round(s.period === 'weekly' ? (s.amount_minor * 52) / 12 : s.period === 'yearly' ? s.amount_minor / 12 : s.amount_minor);

export function expensesCsv(rows: Expense[]): string {
  // A leading = + - @ would run as a formula in spreadsheet apps.
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  return ['Date,Merchant,Category,Amount,Currency,Note', ...rows.map((r) =>
    [r.spent_on ?? '', cell(r.merchant ?? ''), cell(r.category ?? ''), (r.amount_minor / 10 ** decimals(r.currency)).toFixed(decimals(r.currency)), r.currency, cell(r.note ?? '')].join(','))].join('\r\n');
}

export const EXPENSE_TOPICS = ['groceries', 'eating out', 'home', 'transport', 'health', 'work', 'leisure', 'other'];
/** Whole words only: "bar" must not match "Barclays". The more specific topics come first. */
const TOPIC_WORDS: [string, RegExp][] = [
  ['health', /\b(?:pharmacy|chemist|drugstore|dentist|dental|doctor|clinic|hospital|optician|medical|physio\w*|apotheke)\b/i],
  ['transport', /\b(?:taxi|cab|uber|ola|lyft|train|railways?|metro|bus|airlines?|airways|flight|fuel|petrol|diesel|gas station|parking|toll|car wash|garage|bicycles?|bikes?)\b/i],
  ['eating out', /\b(?:caf[eé]|coffee|espresso|cappuccino|latte|restaurant|bistro|pizzeria|pizza|burgers?|sushi|diner|eatery|pub|brewery|takeaway|bakery|trattoria)\b/i],
  ['groceries', /\b(?:grocer(?:y|ies|s)?|supermarket|hypermarket|market|minimart|convenience store|milk|bread|vegetables|fruits?|eggs|butter|bananas?|tomato(?:es)?)\b/i],
  ['leisure', /\b(?:cinema|theatre|theater|museum|concert|tickets?|bookshop|books?|games?|gym|fitness|swimming|hotel|hostel)\b/i],
  ['home', /\b(?:hardware|furniture|plumb(?:er|ing)|electric(?:ity|ian)?|water bill|rent|cleaning|garden(?:ing)?|paint|tools?|internet|broadband|appliances?|boiler|heating)\b/i],
  ['work', /\b(?:stationery|office supplies|coworking|printing|printer|software|hosting|domain|studio|consulting|consultancy|freelance)\b/i],
];
/**
 * A topic to start from; the person sees and can change it. What they chose for the same shop before wins, then the shop's name, then
 * what was bought. Nothing is filled in when nothing fits.
 */
export function expenseTopic(merchant: string, text: string, before: Pick<Expense, 'merchant' | 'category'>[] = []): string {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const known = before.find((e) => e.category && e.merchant && same(e.merchant, merchant));
  return known?.category ?? TOPIC_WORDS.find(([, r]) => r.test(merchant))?.[0] ?? TOPIC_WORDS.map(([t, r]) => [t, (text.match(new RegExp(r.source, 'gi')) ?? []).length] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
