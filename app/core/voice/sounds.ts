/** Names that sound the same in two scripts: "bank" and "बैंक" and "బ్యాంక్". Recognisers write the same English word in any of them. */
const HI: Record<string, string> = { क: 'k', ख: 'k', ग: 'g', घ: 'g', ङ: 'n', च: 'c', छ: 'c', ज: 'j', झ: 'j', ञ: 'n', ट: 't', ठ: 't', ड: 'd', ढ: 'd', ण: 'n', त: 't', थ: 't', द: 'd', ध: 'd', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'b', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v', श: 's', ष: 's', स: 's', ह: 'h', 'ं': 'n', 'ँ': 'n' };
const VOWEL: Record<string, string> = { अ: 'a', आ: 'a', ऑ: 'o', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ए: 'e', ऐ: 'e', ओ: 'o', औ: 'o', 'ा': 'a', 'ॉ': 'o', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'e', 'ो': 'o', 'ौ': 'o', ఎ: 'e', ఒ: 'o', 'ె': 'e', 'ొ': 'o' };
/** The Telugu letters stand in the same order as the Hindi ones, 0x300 further on. */
const latin = (c: string): string | undefined => { const n = c.codePointAt(0)!, d = n >= 0xC00 && n < 0xC80 ? String.fromCodePoint(n - 0x300) : c; return VOWEL[c] ?? HI[d] ?? VOWEL[d]; };
const letters = (w: string): string => [...w.normalize('NFD').replace(/\u093C|[\u200C\u200D]/g, '')].map((c) => (/[a-z]/i.test(c) ? c.toLowerCase() : latin(c) ?? '')).join('');
/** English spelling, a little closer to its sound. */
const english = (w: string): string => w.toLowerCase().replace(/[^a-z]/g, '').replace(/ee/g, 'i').replace(/tion|sion/g, 'sn').replace(/ph|gh(?=t)/g, (m) => (m === 'ph' ? 'f' : '')).replace(/ck/g, 'k').replace(/sch/g, 'sk').replace(/ch/g, 'C').replace(/sh/g, 's').replace(/th/g, 't').replace(/wh/g, 'v').replace(/kn/g, 'n').replace(/wr/g, 'r')
  .replace(/c(?=[eiy])/g, 's').replace(/g(?=[ey])/g, 'j').replace(/dge?/g, (m) => (m === 'dg' || m === 'dge' ? 'j' : m)).replace(/c|q/g, 'k').replace(/x/g, 'ks').replace(/z/g, 'j').replace(/w/g, 'v').replace(/y(?=[^aeiou]|$)/g, 'i').replace(/C/g, 'c');
const bones = (s: string): string => s.replace(/ing$/, 'ng').replace(/(.)\1+/g, '$1').replace(/[aeiou]/g, '').replace(/(?<=[^aeiou])y/g, '').replace(/^y$/, '');
/** Only "i" against the rest: "a", "o" and "u" are written in too many ways ("bus" is बस, "call" is कॉल). */
const family = (s: string): boolean => /^[^aeiou]*i/.test(s);

/** One word in Latin letters, one in Hindi or Telugu letters, and the same sound. Short words need the same vowel as well. */
export function soundsAlike(a: string, b: string): boolean {
  const roman = (x: string) => /^[a-z]+$/i.test(x);
  if (roman(a) === roman(b)) return false;
  // Hindi and Telugu say "photo" and "class" for one or many: फोटो is "photos" as well.
  const word = roman(a) ? a : b, other = letters(roman(a) ? b : a);
  return sounds(english(word), other) || (/[^s]s$/i.test(word) && word.length > 4 && sounds(english(word.slice(0, -1)), other));
}
function sounds(en: string, other: string): boolean {
  const x = bones(en), y = bones(other);
  if (x.length < 2 || x[0] !== y[0] && /[aeiou]/.test(en[0]!) === /[aeiou]/.test(other[0]!)) return false;
  const same = x === y || x.replace(/r(?=.)/g, '') === y.replace(/r(?=.)/g, '') || x.replace(/j/g, 's') === y.replace(/j/g, 's');
  return same && (x.length > 2 || /^[aeiou]/.test(en) || family(en) === family(other));
}
