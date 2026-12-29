/** Numbers said as words in Hindi and Telugu, as digits. Hindi has its own word for every number up to 99; Telugu puts them together. */
import { foldIndic } from '../indic';

const f = (s: string) => foldIndic(s.normalize('NFC'));
const table = (s: string): Map<string, number> => new Map(s.trim().split(/\s+/).flatMap((x) => { const [n, ...w] = x.split(/[=|]/); return w.map((v): [string, number] => [f(v), Number(n)]); }));
const HI = table(`1=एक 2=दो 3=तीन 4=चार 5=पाँच|पांच 6=छह|छः|छे|छ 7=सात 8=आठ 9=नौ 10=दस 11=ग्यारह 12=बारह 13=तेरह 14=चौदह 15=पंद्रह|पन्द्रह|पंद्रा 16=सोलह 17=सत्रह 18=अठारह|अट्ठारह 19=उन्नीस
 20=बीस 21=इक्कीस 22=बाईस|बाइस 23=तेईस|तेइस 24=चौबीस 25=पच्चीस 26=छब्बीस 27=सत्ताईस|सत्ताइस 28=अट्ठाईस|अठाईस 29=उनतीस|उन्तीस 30=तीस 31=इकतीस|इकत्तीस 32=बत्तीस 33=तैंतीस|तेंतीस 34=चौंतीस 35=पैंतीस 36=छत्तीस 37=सैंतीस 38=अड़तीस 39=उनतालीस|उन्तालीस
 40=चालीस 41=इकतालीस 42=बयालीस 43=तैंतालीस 44=चौवालीस|चवालीस 45=पैंतालीस 46=छियालीस 47=सैंतालीस 48=अड़तालीस 49=उनचास 50=पचास 51=इक्यावन 52=बावन 53=तिरपन|तिरेपन 54=चौवन 55=पचपन 56=छप्पन 57=सत्तावन 58=अट्ठावन|अठावन 59=उनसठ
 60=साठ 61=इकसठ 62=बासठ 63=तिरसठ|तिरेसठ 64=चौंसठ 65=पैंसठ 66=छियासठ 67=सड़सठ 68=अड़सठ 69=उनहत्तर 70=सत्तर 71=इकहत्तर 72=बहत्तर 73=तिहत्तर 74=चौहत्तर 75=पचहत्तर 76=छिहत्तर 77=सतहत्तर 78=अठहत्तर 79=उनासी|उन्यासी
 80=अस्सी 81=इक्यासी 82=बयासी 83=तिरासी 84=चौरासी 85=पचासी 86=छियासी 87=सत्तासी|सतासी 88=अट्ठासी|अठासी 89=नवासी 90=नब्बे 91=इक्यानवे|इक्यानबे 92=बानवे|बानबे 93=तिरानवे|तिरानबे 94=चौरानवे|चौरानबे 95=पचानवे|पंचानवे|पचानबे 96=छियानवे|छियानबे 97=सत्तानवे|सत्तानबे 98=अट्ठानवे|अठानवे|अट्ठानबे 99=निन्यानवे|निन्यानबे`);
const TE = table(`1=ఒక|ఒకటి 2=రెండు 3=మూడు 4=నాలుగు 5=ఐదు|అయిదు 6=ఆరు 7=ఏడు 8=ఎనిమిది 9=తొమ్మిది 10=పది 11=పదకొండు 12=పన్నెండు|పన్నెండూ 13=పదమూడు 14=పద్నాలుగు|పధ్నాలుగు 15=పదిహేను|పదిహేనూ 16=పదహారు 17=పదిహేడు 18=పద్దెనిమిది 19=పంతొమ్మిది|పందొమ్మిది
 20=ఇరవై 30=ముప్పై|ముప్ఫై 40=నలభై|నలబై 50=యాభై|యాబై 60=అరవై 70=డెబ్బై|డెబ్భై 80=ఎనభై|ఎనబై 90=తొంభై|తొంబై`);
const SMALL = new Map([...HI, ...TE]);
const SCALE = table('100=सौ|సో|వంద|వందల|వందలు|నూట|నూరు 1000=हज़ार|हजार|వెయ్యి|వేయి|వేల|వేలు 100000=लाख|లక్ష|లక్షల|లక్షలు 10000000=करोड़|కోటి|కోట్ల|కోట్లు');
/** "Three and a half": before a scale or an hour. */
const HALF = new Map([['साढ़े', 0.5], ['सवा', 0.25], ['पौने', -0.25]].map(([k, v]) => [f(k as string), v as number]));
const WITH_HALF = new Map([['डेढ़', 1.5], ['ढाई', 2.5], ['अढ़ाई', 2.5]].map(([k, v]) => [f(k as string), v as number]));
const AND_HALF = /^(.+?)[\u0C3F\u0C41]న్నర$/u;
/** Without a scale word a number counts only before something that is counted: "दो" is also "give", and "एक" is also "a". */
const UNIT = new RegExp(`^(?:${f('रुपये|रुपए|रुपयों|रुपया|रूपये|रूपए|डॉलर|यूरो|पैसे|मिनट|मिनटों|मिनिट|घंटे|घंटा|घंटों|घण्टे|सेकंड|सेकेंड|बजे|बजकर|दिन|दिनों|हफ़्ते|हफ्ते|महीने|तारीख|రూపాయలు|రూపాయల|రూపాయిలు|డాలర్లు|డాలర్ల|నిమిషాలు|నిమిషాల|నిమిషాలకు|నిమిషాల్లో|నిముషాలు|నిముషాల|గంటలు|గంటల|గంటలకు|గంటలకి|గంటల్లో|గంటకు|గంట|సెకన్లు|సెకన్ల|రోజులు|రోజుల|రోజుల్లో|వారాలు|వారాల|నెలలు|నెలల|తేదీ|తేదీన|తారీఖు|తారీఖున')}|rs|rupees?|minutes?|hours?|days?)[.,!?।]*$`, 'iu');
const HOUR = /^(?:बजे|बजकर|గంటలకు|గంటలకి|గంటల)[.,!?।]*$/u, OCLOCK = /(?:కు|కి)[.,!?।]*$/u;

/** "दो सौ पचास रुपये" and "రెండు వందల యాభై రూపాయలు" with 250. Digits and all other words stay as they were said. */
export function indicNumbers(raw: string): string {
  const w = raw.normalize('NFC').split(/\s+/).filter(Boolean), key = w.map((x) => f(x)), out: string[] = [];
  const digits = (x: string | undefined) => (x !== undefined && /^\d+(?:\.\d+)?$/.test(x) ? Number(x) : null), small = (i: number) => SMALL.get(key[i] ?? '') ?? null;
  for (let i = 0; i < w.length;) {
    let j = i, total = 0, part: number | null = null, scaled = false, words = false, half = 0;
    if (HALF.has(key[j]!)) { half = HALF.get(key[j]!)!; j++; }
    for (; j < w.length; j++) {
      const k = SCALE.get(key[j]!);
      if (k !== undefined) {
        // "వంద" alone is a hundred, and so is "सौ". After "పౌనే" and the like the part of one belongs to the scale.
        const n: number = (part ?? 1) + half; half = 0;
        if (k === 100) part = n * 100; else { total += n * k; part = null; }
        scaled = true; words = true; continue;
      }
      const n: number | null = small(j) ?? (part === null && (total === 0 || SCALE.has(key[j + 1] ?? '')) ? digits(w[j]) ?? WITH_HALF.get(key[j]!) ?? null : null);
      if (n === null) break;
      if (part !== null && !(part % 100 === 0 && n < 100) && !(part % 100 >= 20 && part % 10 === 0 && n < 10 && TE.has(key[j]!))) break;
      if (digits(w[j]) === null) words = true;
      part = (part ?? 0) + n;
    }
    const n = total + (part ?? 0) + (part !== null ? half : 0), next = w[j], one = AND_HALF.exec(key[i]!), stem = one && [...TE].find(([t]) => t.startsWith(one[1]!) && t.length - one[1]!.length <= 1 && t !== f('ఒక'))?.[1];
    const after = w[i + 1];
    if (stem && after && UNIT.test(after)) { out.push(HOUR.test(after) && OCLOCK.test(after) ? `${stem}:30` : String(stem + 0.5)); i++; continue; }
    if (j > i && words && n > 0 && (scaled || (next !== undefined && UNIT.test(next)))) {
      const clock = next !== undefined && HOUR.test(next) && (/^ब/u.test(next) || OCLOCK.test(next)) && n < 25 && n % 1 !== 0;
      out.push(clock ? `${Math.floor(n)}:${String(Math.round((n % 1) * 60)).padStart(2, '0')}` : String(Math.round(n * 100) / 100)); i = j;
    } else { out.push(w[i]!); i++; }
  }
  return out.join(' ');
}
