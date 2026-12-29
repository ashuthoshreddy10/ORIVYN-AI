import { indicTime, looksBack, MONTH, monthNumber, NUMBER, numberOf, plainDigits, WEEKDAY, weekday } from './indic';
import { isIndic } from './language';

/** Calendar dates are local 'YYYY-MM-DD' strings throughout. */
const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromIso = (s: string, time = '00:00'): Date => {
  const [y, m, d] = s.split('-').map(Number), [h, min] = time.split(':').map(Number);
  return new Date(y!, m! - 1, d!, h, min);
};
export const addDays = (s: string, n: number): string => { const d = fromIso(s, '12:00'); d.setDate(d.getDate() + n); return isoDate(d); };
export const daysBetween = (a: string, b: string): number => Math.round((fromIso(b, '12:00').getTime() - fromIso(a, '12:00').getTime()) / 86_400_000);
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate();
export function addMonths(s: string, n: number, day = Number(s.slice(8))): string {
  const total = Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1 + n;
  const y = Math.floor(total / 12), m = (total % 12) + 1;
  return `${y}-${pad(m)}-${pad(Math.min(day, daysIn(y, m)))}`;
}
export const validDate = (y: number, m: number, d: number): string | null =>
  y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m) ? `${y}-${pad(m)}-${pad(d)}` : null;
export const isIsoDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && validDate(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8)) === s;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DOW = '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?)';
const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const monthOf = (s: string) => MONTHS.findIndex((m) => m.startsWith(s.toLowerCase().slice(0, 3))) + 1;

export interface FoundDate { date: string; time: string | null; start: number; end: number; text: string }
export interface DateOptions { dayFirst?: boolean }

/** Finds dates in English, Hindi, Telugu and numbers. `today` anchors relative wording; a missing year resolves to the nearest sensible one. */
export function findDates(raw: string, today: string, { dayFirst = true }: DateOptions = {}): FoundDate[] {
  const text = plainDigits(raw);
  const out: FoundDate[] = [];
  const ty = Number(today.slice(0, 4));
  const add = (m: RegExpMatchArray, date: string | null) => {
    const start = m.index!, end = start + m[0].length;
    if (date && !out.some((o) => start < o.end && end > o.start)) out.push({ date, time: null, start, end, text: raw.slice(start, end) });
  };
  const each = (re: string, fn: (m: RegExpMatchArray) => string | null) => { for (const m of text.matchAll(new RegExp(re, 'gi'))) add(m, fn(m)); };
  const year = (s: string | undefined, m: number, d: number) => {
    if (s) return s.length === 2 ? 2000 + Number(s) : Number(s);
    const guess = validDate(ty, m, d);
    return guess && daysBetween(guess, today) > 60 ? ty + 1 : ty; // "3 January" written in December means next January
  };
  each('\\b(\\d{4})-(\\d{2})-(\\d{2})\\b', (m) => validDate(+m[1]!, +m[2]!, +m[3]!));
  each(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s-]+${MON}\\b\\.?(?:,?[\\s-]+(\\d{4}|'?\\d{2})\\b(?!:))?`, (m) => {
    const mo = monthOf(m[2]!), d = +m[1]!;
    return validDate(year(m[3]?.replace("'", ''), mo, d), mo, d);
  });
  each(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)(?:,?\\s+(\\d{4})\\b)?`, (m) => { const mo = monthOf(m[1]!), d = +m[2]!; return validDate(year(m[3], mo, d), mo, d); });
  each('\\b(\\d{1,2})([/.])(\\d{1,2})\\2(\\d{4}|\\d{2})\\b', (m) => {
    const a = +m[1]!, b = +m[3]!, y = m[4]!.length === 2 ? 2000 + +m[4]! : +m[4]!;
    const [d, mo] = b > 12 ? [b, a] : a > 12 ? [a, b] : dayFirst || m[2] === '.' ? [a, b] : [b, a];
    return validDate(y, mo, d);
  });
  each('\\bday after tomorrow\\b', () => addDays(today, 2));
  each('\\b(today|tonight|this (?:morning|afternoon|evening))\\b', () => today);
  each('\\btomorrow\\b', () => addDays(today, 1));
  each('\\byesterday\\b', () => addDays(today, -1));
  each('\\b(?:in|within) (\\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten) (day|week|month)s?\\b', (m) => {
    const n = NUM[m[1]!.toLowerCase()] ?? Number(m[1]);
    return m[2]!.toLowerCase() === 'month' ? addMonths(today, n) : addDays(today, n * (m[2]!.toLowerCase() === 'week' ? 7 : 1));
  });
  each('\\b(?:the )?end of (?:the|this) (week|month|year)\\b', (m) => {
    const u = m[1]!.toLowerCase();
    if (u === 'year') return `${ty}-12-31`;
    if (u === 'month') return addMonths(`${today.slice(0, 8)}01`, 0, 31);
    return addDays(today, (5 - fromIso(today).getDay() + 7) % 7);
  });
  each('\\bnext month\\b', () => addMonths(today, 1));
  each('\\bnext week\\b', () => addDays(today, ((8 - fromIso(today).getDay()) % 7) || 7));
  each(`\\b(?:(next|this|last|on|by|before|until|due|every)\\s+)?${DOW}\\b`, (m) => {
    const word = m[2]!.toLowerCase(), lead = m[1]?.toLowerCase();
    // "sun", "sat", "mar" and friends are ordinary words; require a lead-in for the short forms.
    if (!DAYS.includes(word) && !lead) return null;
    const dow = DAYS.findIndex((d) => d.startsWith(word.slice(0, 3))), now = fromIso(today).getDay();
    if (lead === 'last') return addDays(today, -(((now - dow + 7) % 7) || 7));
    const ahead = ((dow - now + 7) % 7) || 7;
    return addDays(today, lead === 'next' && ahead < 7 && dow > now && now !== 0 ? ahead + 7 : ahead);
  });
  if (isIndic(text)) indicDates(text, today, add, year);
  // The Hindi and Telugu reading first: it knows that "रात 10:30 बजे" is in the evening.
  if (isIndic(text)) for (const f of out) f.time = indicTime(text.slice(f.end, f.end + 40)) ?? indicTime(text.slice(Math.max(0, f.start - 28), f.start));
  for (const f of out) f.time ??= findTime(text.slice(f.end, f.end + 24)) ?? findTime(text.slice(Math.max(0, f.start - 16), f.start));
  return out.sort((a, b) => a.start - b.start);
}

const EDGE = '(?<![\\p{L}\\p{M}])', END = '(?![\\p{L}\\p{M}])';
function indicDates(text: string, today: string, add: (m: RegExpMatchArray, date: string | null) => void, year: (s: string | undefined, m: number, d: number) => number): void {
  const each = (re: string, fn: (m: RegExpMatchArray) => string | null, end = END) => { for (const m of text.matchAll(new RegExp(`${EDGE}${re}${end}`, 'gu'))) add(m, fn(m)); };
  /** The sentence around a match, to tell whether it looks back. */
  const past = (m: RegExpMatchArray) => { const from = Math.max(text.lastIndexOf('।', m.index), text.lastIndexOf('\n', m.index), text.lastIndexOf('. ', m.index)) + 1, to = text.slice(m.index).search(/[।\n.?!]/); return looksBack(text.slice(from, to < 0 ? undefined : m.index! + to)); };
  each(`(\\d{1,2})(?:వ)?(?: तारीख| తేదీ)? ?(${MONTH})(?:లో)?(?:,? (\\d{4}))?`, (m) => { const mo = monthNumber(m[2]!), d = +m[1]!; return validDate(year(m[3], mo, d), mo, d); });
  each(`(${MONTH})(?: की)? (\\d{1,2})(?!\\d|:)(?:,? (\\d{4}))?`, (m) => { const mo = monthNumber(m[1]!), d = +m[2]!; return validDate(year(m[3], mo, d), mo, d); }, '');
  // "15 तारीख को", "వచ్చే నెల 1 తేదీన": the next day with that number, or the last one in a sentence that looks back.
  each('(?:(अगले महीने|వచ్చే నెల|इस महीने|ఈ నెల)(?: की)? )?(\\d{1,2}) ?(?:तारीख|తేదీ|తారీఖు)(?:న|కి)?', (m) => {
    const first = `${today.slice(0, 8)}01`, d = +m[2]!, at = (n: number) => { const s = addMonths(first, n); return validDate(+s.slice(0, 4), +s.slice(5, 7), d); }, here = at(0);
    if (m[1]) return at(/^(?:अगले|వచ్చే)/u.test(m[1]) ? 1 : 0);
    return past(m) ? (here && here <= today ? here : at(-1)) : here && here >= today ? here : at(1);
  });
  each('(?:आज|ఈ ?రోజు|ఈరోజే|నేడు|ఇవాళ|ఇవ్వాళ)', () => today);
  each('(?:రేపు|రేపటికి|రేపటిలోగా)', () => addDays(today, 1));
  each('(?:ఎల్లుండి(?:కి|లోగా)?)', () => addDays(today, 2));
  each('(?:నిన్న)', () => addDays(today, -1));
  each('(?:మొన్న)', () => addDays(today, -2));
  each('कल', (m) => addDays(today, past(m) ? -1 : 1));
  each('परसों', (m) => addDays(today, past(m) ? -2 : 2));
  each(`${NUMBER} (दिन|दिनों|हफ़्ते|हफ्ते|हफ़्तों|हफ्तों|सप्ताह|महीने|महीनों) (?:में|बाद|के बाद|के अंदर)`, (m) => { const n = numberOf(m[1]!); return /^मह/.test(m[2]!) ? addMonths(today, n) : addDays(today, n * (/^दिन/.test(m[2]!) ? 1 : 7)); });
  each(`${NUMBER} (రోజు|వారా|నెల)(?:ల్లో|ల్లోగా|లలో|లో|లోగా|ల తర్వాత|ల తరువాత| తర్వాత)`, (m) => { const n = numberOf(m[1]!); return m[2] === 'నెల' ? addMonths(today, n) : addDays(today, n * (m[2] === 'రోజు' ? 1 : 7)); });
  each('(?:अगले (?:हफ़्ते|हफ्ते|सप्ताह)|వచ్చే వారం)', () => addDays(today, ((8 - fromIso(today).getDay()) % 7) || 7));
  each('(?:अगले महीने|వచ్చే నెల)', () => addMonths(today, 1));
  each(`(?:(अगले|इस|पिछले|వచ్చే|ఈ|గత|పోయిన) )?${WEEKDAY}`, (m) => {
    const dow = weekday(m[2]!), now = fromIso(today).getDay();
    if (/^(?:पिछले|గత|పోయిన)$/.test(m[1] ?? '') || (!m[1] && past(m))) return addDays(today, -(((now - dow + 7) % 7) || 7));
    const ahead = ((dow - now + 7) % 7) || 7;
    return addDays(today, /^(?:अगले)$/.test(m[1] ?? '') && dow > now && now !== 0 ? ahead + 7 : ahead);
  });
}

export function findTime(s: string): string | null {
  const m = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?![a-z])/i.exec(s);
  if (m && +m[1]! >= 1 && +m[1]! <= 12 && +(m[2] ?? 0) < 60) return `${pad((+m[1]! % 12) + (m[3]![0]!.toLowerCase() === 'p' ? 12 : 0))}:${m[2] ?? '00'}`;
  const h = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(s);
  if (h) return `${pad(+h[1]!)}:${h[2]}`;
  return /\bat noon\b/i.test(s) ? '12:00' : /\btonight\b/i.test(s) ? '20:00' : null;
}

export interface Range { from: string; to: string; label: string }
/** Time spans people use in questions. */
export function findRange(q: string, today: string): Range | null {
  const s = q.toLowerCase(), first = `${today.slice(0, 8)}01`, dow = (fromIso(today).getDay() + 6) % 7;
  const month = (start: string, label: string): Range => ({ from: start, to: addDays(addMonths(start, 1), -1), label });
  if (isIndic(s)) {
    const has = (alternatives: string) => new RegExp(`${EDGE}(?:${alternatives})${END}`, 'u').test(s);
    const day = (n: number, label: string): Range => ({ from: addDays(today, n), to: addDays(today, n), label });
    if (has('आज|ఈ ?రోజు|ఇవాళ|నేడు')) return day(0, 'today');
    if (has('రేపు')) return day(1, 'tomorrow');
    if (has('నిన్న')) return day(-1, 'yesterday');
    if (has('कल')) return looksBack(s) ? day(-1, 'yesterday') : day(1, 'tomorrow');
    const week = (n: number, label: string): Range => ({ from: addDays(today, 7 * n - dow), to: addDays(today, 7 * n + 6 - dow), label });
    if (has('इस (?:हफ़्ते|हफ्ते|सप्ताह)|ఈ వారం')) return week(0, 'this week');
    if (has('पिछले (?:हफ़्ते|हफ्ते|सप्ताह)|గత వారం|పోయిన వారం|కిందటి వారం')) return week(-1, 'last week');
    if (has('अगले (?:हफ़्ते|हफ्ते|सप्ताह)|వచ్చే వారం')) return week(1, 'next week');
    if (has('इस (?:महीने|माह)|ఈ నెల(?:లో)?')) return month(first, 'this month');
    if (has('पिछले (?:महीने|माह)|గత నెల(?:లో)?|పోయిన నెల(?:లో)?|కిందటి నెల(?:లో)?')) return month(addMonths(first, -1), 'last month');
    if (has('अगले (?:महीने|माह)|వచ్చే నెల(?:లో)?')) return month(addMonths(first, 1), 'next month');
    if (has('इस साल|ఈ సంవత్సరం|ఈ ఏడాది')) return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31`, label: 'this year' };
  }
  if (/\btoday\b/.test(s)) return { from: today, to: today, label: 'today' };
  if (/\byesterday\b/.test(s)) return { from: addDays(today, -1), to: addDays(today, -1), label: 'yesterday' };
  if (/\btomorrow\b/.test(s)) return { from: addDays(today, 1), to: addDays(today, 1), label: 'tomorrow' };
  if (/\bthis week\b/.test(s)) return { from: addDays(today, -dow), to: addDays(today, 6 - dow), label: 'this week' };
  if (/\blast week\b/.test(s)) return { from: addDays(today, -dow - 7), to: addDays(today, -dow - 1), label: 'last week' };
  if (/\bnext week\b/.test(s)) return { from: addDays(today, 7 - dow), to: addDays(today, 13 - dow), label: 'next week' };
  if (/\bthis month\b/.test(s)) return month(first, 'this month');
  if (/\blast month\b/.test(s)) return month(addMonths(first, -1), 'last month');
  if (/\bnext month\b/.test(s)) return month(addMonths(first, 1), 'next month');
  if (/\bthis year\b/.test(s)) return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31`, label: 'this year' };
  if (/\blast year\b/.test(s)) { const y = +today.slice(0, 4) - 1; return { from: `${y}-01-01`, to: `${y}-12-31`, label: 'last year' }; }
  const m = new RegExp(`\\b(?:in|from|during|for|of)\\s+${MON}(?:\\s+(\\d{4}))?\\b(?!\\s+\\d)`, 'i').exec(s);
  if (m) {
    const mo = monthOf(m[1]!);
    const y = m[2] ? +m[2] : `${today.slice(0, 4)}-${pad(mo)}` <= today.slice(0, 7) ? +today.slice(0, 4) : +today.slice(0, 4) - 1;
    return month(`${y}-${pad(mo)}-01`, `${MONTHS[mo - 1]![0]!.toUpperCase()}${MONTHS[mo - 1]!.slice(1)} ${y}`);
  }
  return null;
}

export function sayDate(date: string, today: string): string {
  const n = daysBetween(today, date);
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  const d = fromIso(date), day = DAYS[d.getDay()]!, mon = MONTHS[d.getMonth()]!;
  if (n > 1 && n < 7) return day[0]!.toUpperCase() + day.slice(1);
  return `${d.getDate()} ${mon[0]!.toUpperCase()}${mon.slice(1, 3)}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`;
}
