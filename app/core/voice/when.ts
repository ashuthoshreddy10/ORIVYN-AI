/** Times as they are said: "at 9", "half past five", "in twenty minutes", "tomorrow morning". Written text needs am or pm; speech rarely has it. */
import { addDays, findDates, fromIso, isoDate } from '../dates';
import { CLOCK_PHRASE, indicTime } from '../indic';
import { isIndic } from '../language';

const ONES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
export const W = `(?:${Object.keys(TENS).join('|')})(?:[ -](?:${Object.keys(ONES).slice(0, 9).join('|')}))?|${Object.keys(ONES).join('|')}`;
/** "twenty five" is 25. */
export const spokenNumber = (s: string): number => { const t = s.toLowerCase().trim(); return /^\d/.test(t) ? Number(t.replace(',', '.')) : t.split(/[ -]/).reduce((n, w) => n + (TENS[w] ?? ONES[w] ?? 0), 0) || (/^(?:an?|one)$/.test(t) ? 1 : NaN); };

const SCALE: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100_000, lakhs: 100_000, lac: 100_000, million: 1_000_000, crore: 10_000_000 };
/** Amounts as they are said: "two hundred and fifty rupees", "200 and 50", "1 lakh" become digits. Other words stay as they are. */
export function amountsInDigits(s: string): string {
  const w = s.split(/\s+/), out: string[] = [];
  const small = (x: string | undefined): number | null => { const t = (x ?? '').toLowerCase(); if (/^\d{1,3}(?:,?\d{3})*$/.test(t)) return Number(t.replace(/,/g, '')); const p = t.split('-'); return p.length === 2 && TENS[p[0]!] && (ONES[p[1]!] ?? 10) < 10 ? TENS[p[0]!]! + ONES[p[1]!]! : (ONES[t] ?? TENS[t] ?? null); };
  const scale = (x: string | undefined) => SCALE[(x ?? '').toLowerCase()] ?? 0;
  for (let i = 0; i < w.length;) {
    let j = i, total = 0, part: number | null = null, spelled = false;
    if (/^an?$/i.test(w[i]!) && scale(w[i + 1])) { part = 1; j++; spelled = true; }
    for (; j < w.length; j++) {
      const and = /^and$/i.test(w[j]!) && (part !== null || total > 0), at = and ? j + 1 : j, n = small(w[at]), k = and ? 0 : scale(w[at]);
      if (k && (part !== null || total)) { if (k === 100) part = (part ?? 1) * 100; else { total += (part ?? 1) * k; part = null; } spelled = true; continue; }
      if (n === null) break;
      const digits = /^\d/.test(w[at]!), round = part !== null && part >= 100 && part % 100 === 0 && n < 100 && (and || !digits), tens = part !== null && part % 100 >= 20 && part % 10 === 0 && n < 10 && !and && !digits;
      if (part !== null && !round && !tens) break;
      if (part === null && total > 0 && digits && !and && !scale(w[at + 1])) break;
      part = (part ?? 0) + n; spelled ||= !digits || and; j = at;
    }
    // "lunch for two 250 rupees": a number right before digits is not a part of the amount.
    if (j > i && spelled && !/^\d/.test(w[j] ?? '')) out.push(String(total + (part ?? 0))); else if (j > i) out.push(...w.slice(i, j)); else { out.push(w[i]!); j++; }
    i = j;
  }
  return out.join(' ');
}

export interface When { date: string | null; time: string | null; /** An exact moment, for "in 20 minutes". */ at: number | null; /** The text without the words that said when. */ rest: string; /** Morning or evening was not said, and was assumed. */ guessed: boolean }
const two = (n: number) => String(n).padStart(2, '0');
const HOUR = `(\\d{1,2}|${Object.keys(ONES).slice(0, 12).join('|')})`, AMPM = '(a\\.? ?m\\b\\.?|p\\.? ?m\\b\\.?)', PART = '(?:in the |at |this |tomorrow |the )?(morning|afternoon|evening|night)';
const PATTERNS: [RegExp, (m: RegExpExecArray) => [number, number, string | undefined] | null][] = [
  [new RegExp(`\\b(?:at |by |for |to |around )?(half past|quarter past|quarter to) ${HOUR}\\b(?: o'?clock)?(?: ?${AMPM})?(?: ${PART})?`, 'i'), (m) => { const h = spokenNumber(m[2]!); return m[1]!.toLowerCase() === 'quarter to' ? [h === 1 ? 12 : h - 1, 45, m[3] ?? m[4]] : [h, /half/i.test(m[1]!) ? 30 : 15, m[3] ?? m[4]]; }],
  [new RegExp(`\\b(?:at |by |for |to |around )?${HOUR}(?:[:. ]([0-5]\\d|(?:oh )?(?:five)|ten|fifteen|twenty|thirty|forty|fifty))? ?${AMPM}`, 'i'), (m) => [spokenNumber(m[1]!), minutes(m[2]), m[3]]],
  [/\b(?:at |by |for |to |around )?([01]?\d|2[0-3]):([0-5]\d)\b(?: (?:in the |at |this )?(morning|afternoon|evening|night))?/i, (m) => [Number(m[1]), Number(m[2]), m[3]]],
  // "at 830", as recognisers write "eight thirty"
  [/\b(?:(?:at|by|around) ([1-9]|1[0-2])([0-5]\d)(?! ?(?:%|percent|euros?|dollars?|rupees?|people|minutes?|days?))(?: (?:in the |at |this )?(morning|afternoon|evening|night))?|([1-9]|1[0-2])([0-5]\d) (?:in the |at |this )(morning|afternoon|evening|night))\b/i, (m) => [Number(m[1] ?? m[4]), Number(m[2] ?? m[5]), m[3] ?? m[6]]],
  // "the back door 10 tonight": the "at" was not heard
  [/\b(\d{1,2}) tonight\b/i, (m) => [Number(m[1]), 0, 'night']],
  [new RegExp(`\\b(?:at |by |for |to |around )?${HOUR} o'?clock\\b(?: ${PART})?`, 'i'), (m) => [spokenNumber(m[1]!), 0, m[2]]],
  [new RegExp(`\\b(?:at|by|around) ${HOUR}(?:[:. ]([0-5]\\d|fifteen|thirty|forty[- ]five))?\\b(?! ?(?:%|percent|euros?|dollars?|rupees?|people|days?|weeks?|months?|minutes?|hours?|years?|st\\b|nd\\b|rd\\b|th\\b|(?:of )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)))(?: ${PART})?`, 'i'), (m) => [spokenNumber(m[1]!), minutes(m[2]), m[3]]],
];
const minutes = (s: string | undefined): number => (s ? spokenNumber(s.replace(/^oh /i, '')) : 0);
const PARTS: [RegExp, string][] = [[/\b(?:(?:in|this|the|early in) )*(?:the )?(?:tomorrow )?morning\b/i, '09:00'], [/\b(?:in the |at )?(?:noon|midday)\b/i, '12:00'], [/\b(?:in the |this )?afternoon\b/i, '15:00'], [/\b(?:in the |this )?evening\b/i, '18:00'], [/\b(?:tonight|at night)\b/i, '20:00'], [/\bat midnight\b/i, '00:00']];

/** "20 मिनट बाद", "आधे घंटे में", "20 నిమిషాల తర్వాత", "గంటలో". Number words are digits by then (numbers.ts). */
const INDIC_SOON = /(?<![\p{L}\p{M}])(?:(\d{1,3}(?:\.\d{1,2})?) ?|(आधे ?|आधा ?|అర ?)|एक |ఒక )?(?:(?:मिनटों|मिनट|मिनिट|घंटों|घंटे|घंटा|घण्टे)(?: के)? (?:बाद|में)|(?:నిమిషాల|నిముషాల|గంటల|గంట|నిమిషం|నిమిషాలు|గంటలు) ?(?:తర్వాత|తరువాత|లో|ల్లో)|(?:నిమిషాల్లో|నిముషాల్లో|గంటల్లో|గంటలో))(?![\p{L}\p{M}])/u;
const INDIC_PART = /सुबह|सवेरे|दोपहर|शाम|रात|ఉదయం|పొద్దున|మధ్యాహ్నం|సాయంత్రం|రాత్రి/u;

/** `now` anchors relative words. With `next`, an hour without am or pm is the next one that comes; otherwise the likelier one of a day. */
export function findWhen(text: string, now: Date): When {
  const today = isoDate(now);
  const soon = new RegExp(`\\b(?:in|after|for) (?:about |around )?(\\d{1,3}(?:[.,]5)?|an?|${W}|half an)(?: and a half)? ?(minutes?|mins?|hours?|hrs?)\\b`, 'i').exec(text);
  if (soon && !/^for/i.test(soon[0])) {
    const n = /^half an$/i.test(soon[1]!) ? 0.5 : spokenNumber(soon[1]!) + (/and a half/i.test(soon[0]) ? 0.5 : 0), at = new Date(Math.round((now.getTime() + n * (/^h/i.test(soon[2]!) ? 3_600_000 : 60_000)) / 60_000) * 60_000);
    return { date: isoDate(at), time: `${two(at.getHours())}:${two(at.getMinutes())}`, at: at.getTime(), rest: tidy(text.replace(soon[0], ' ')), guessed: false };
  }
  if (isIndic(text)) {
    const m = INDIC_SOON.exec(text), n = m ? (m[1] ? Number(m[1]) : m[2] ? 0.5 : 1) : 0;
    if (m && n > 0) {
      const at = new Date(Math.round((now.getTime() + n * (/मिन|నిమి|నిము/u.test(m[0]) ? 60_000 : 3_600_000)) / 60_000) * 60_000);
      return { date: isoDate(at), time: `${two(at.getHours())}:${two(at.getMinutes())}`, at: at.getTime(), rest: tidy(text.replace(m[0], ' ')), guessed: false };
    }
    const d = findDates(text, today)[0];
    let time = d?.time ?? indicTime(text), date = d?.date ?? null;
    // Without a word for the part of the day: the same guess as in English, "five" is in the afternoon and nine this morning has passed.
    const h = Number(time?.slice(0, 2)), bare = !!time && h > 0 && h < 12 && !INDIC_PART.test(text), later = `${two(h + 12)}${time?.slice(2)}`;
    if (bare && h < 7) time = later;
    if (time && !date) { if (bare && h >= 7 && fromIso(today, time) <= now && fromIso(today, later) > now) time = later; date = fromIso(today, time) > now ? today : addDays(today, 1); }
    return { date, time, at: null, rest: tidy(text.replace(CLOCK_PHRASE, ' ')), guessed: bare };
  }
  let time: string | null = null, rest = text, guessed = false, bare = false;
  for (const [re, read] of PATTERNS) {
    const m = re.exec(rest), r = m && read(m);
    if (!r || !(r[0] >= 0 && r[0] <= 23) || !(r[1] < 60)) continue;
    let [h] = r;
    const part = r[2]?.toLowerCase().replace(/[^a-z]/g, '') ?? /\b(morning|afternoon|evening|night|tonight)\b/i.exec(rest)?.[1]?.toLowerCase();
    if (part && h <= 12) h = /^(?:am|morning)$/.test(part) ? h % 12 : part === 'night' || part === 'tonight' ? (h === 12 ? 0 : h < 5 ? h : h + 12) : (h % 12) + 12;
    else if (!part && h <= 12 && h > 0) { guessed = true; bare = true; if (h < 7) h += 12; }
    time = `${two(h % 24)}:${two(r[1])}`; rest = `${rest.slice(0, m!.index)} ${rest.slice(m!.index + m![0].length)}`;
    break;
  }
  const dates = findDates(rest, today), d = dates[0];
  let date = d?.date ?? null;
  for (const [re, t] of PARTS) { const m = re.exec(rest); if (!m) continue; time ??= t; rest = rest.replace(re, ' '); break; }
  if (time && !date) {
    date = today;
    if (fromIso(today, time) <= now) {
      // "At 9" said at ten in the morning is 9 in the evening, not tomorrow, unless that has passed too.
      const h = Number(time.slice(0, 2)), later = `${two(h + 12)}${time.slice(2)}`;
      if (bare && h < 12 && fromIso(today, later) > now) time = later; else date = addDays(today, 1);
    }
  }
  if (d) { const again = findDates(rest, today)[0]; if (again) rest = `${rest.slice(0, again.start).replace(/(?:^|\s)(?:by|on|before|until|for|to)\s*$/i, ' ')} ${rest.slice(again.end)}`; }
  return { date, time, at: null, rest: tidy(rest), guessed };
}
/** "Make it 10" about something at 9 in the morning means 10 in the morning. Without a time to go by, 1 to 6 are taken as afternoon. */
export function sameHalf(time: string, guessed: boolean, before: string | null): string {
  if (!guessed) return time;
  const h = Number(time.slice(0, 2)) % 12;
  return `${two(h + ((before ? Number(before.slice(0, 2)) >= 12 : h < 7) ? 12 : 0))}${time.slice(2)}`;
}
const tidy = (s: string): string => s.replace(/\s+/g, ' ').replace(/\s+([,.?!])/g, '$1').trim();
/** "9 in the morning" for the voice, whatever clock the phone shows. */
export function sayTime(time: string): string {
  const h = Number(time.slice(0, 2)), m = Number(time.slice(3));
  return `${h % 12 || 12}${m ? `:${two(m)}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}
