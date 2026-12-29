/**
 * Orders in Hindi and Telugu. The verb comes last there and has many forms, so these are rules of their own and not translations of the
 * English ones. This file only says what was asked for; intent.ts finds the task or note that is meant, and the policy judges as always.
 * Recognisers write English words in either script, so both are taken ("टाइमर", "timer").
 */
import { findDates, isoDate } from '../dates';
import { CLOCK_PHRASE, foldIndic, plainDigits, word } from '../indic';
import { findMoney } from '../money';
import type { ScreenName } from './actions';

export type Small = 'thanks' | 'repeat' | 'help' | 'undo' | 'end' | 'no' | 'yes';
/** `what` is the person's words for a task or item; "it" and "the last task" stand for the one just talked about and the newest. */
export type Order =
  | { do: 'stop' | 'record' | 'pay' | 'reminders' } | { do: 'timer'; minutes: number } | { do: 'note'; body: string } | { do: 'add'; title: string }
  | { do: 'expense'; amount: number; currency: string | null; on: string | null; merchant: string; /** Said as spending, with its currency. */ sure: boolean }
  | { do: 'delete' | 'unremind' | 'move'; what: string } | { do: 'remind'; title: string } | { do: 'rename'; what: string; to: string } | { do: 'shift'; what: string; /** Below nought: earlier. */ minutes: number } | { do: 'complete'; what: string; /** Names a task, and is not just news. */ sure: boolean } | { do: 'deleteExpense' | 'deleteSaved' } | { do: 'screen'; screen: ScreenName } | { do: 'open'; what: string; /** "Show" may also be a question. */ sure: boolean }
  | { do: 'dial'; phone: string };

/** One spelling for comparing: no dot under a letter, one nasal sign, no joiners, 0-9. Never shown and never saved. */
const fold = (s: string): string => foldIndic(plainDigits(s.normalize('NFC'))).toLowerCase().replace(/[।!,?]+|\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
/** Patterns are written the usual way and folded like the text. */
const flat = (s: string): string => foldIndic(s.normalize('NFC'));
const w = (alternatives: string) => word(flat(alternatives));
const whole = (alternatives: string) => new RegExp(`^(?:${flat(alternatives)})$`, 'u');
/** The words of a text that none of the patterns covers, spelled as they were said. */
function keep(raw: string, ...cover: RegExp[]): string {
  const said = raw.split(/\s+/).filter((x) => fold(x)), folded = said.map(fold), from: number[] = [];
  let at = 0;
  for (const x of folded) { from.push(at); at += x.length + 1; }
  const line = folded.join(' '), gone = new Set<number>();
  for (const r of cover) for (const m of line.matchAll(new RegExp(r.source, 'gu'))) folded.forEach((x, i) => { if (from[i]! < m.index + m[0].length && from[i]! + x.length > m.index) gone.add(i); });
  return said.filter((_, i) => !gone.has(i)).join(' ').replace(/^[\s,:]+|[\s,:।.]+$/g, '');
}

// Every way to end an order: "do", "do it", "please do", from the polite to the plain. The longer form comes first, or its second word is left over.
const HI_DO = '(?:कर दीजिए|कर दीजिये|कर देना|कर दें|कर दो|करो|करिए|करिये|कीजिए|कीजिये|करना|करें|कर)';
const TE_DO = '(?:చెయ్|చేయ్|చెయ్యి|చేయి|చెయ్యండి|చేయండి|చేసెయ్|చేసేయ్|చేసెయ్యి|చేసేయి|చేసెయ్యండి|చేసేయండి)';
const EN_DO = `(?:${HI_DO}|${TE_DO})`;

// --- short words ----------------------------------------------------------------------------------------------------------

const POLITE = w('प्लीज़|प्लीज|कृपया|जी|अभी|अब|please|ओरिवी|ऑरिवी|దయచేసి|ప్లీజ్|ఓరివి|ఇప్పుడు|అండి');
const YES = 'हाँ|हाँ जी|हा|जी|ठीक है|ठीक|सही है|बिल्कुल|ओके|ok|okay|yes|అవును|సరే|ఓకే|అవునండి|సరేనండి|హా';
const CANCEL = `(?:रद्द|कैंसल|कैंसिल|कैन्सल|cancel|రద్దు|క్యాన్సిల్|కాన్సిల్|క్యాన్సల్)`;
/** The whole utterance has to be such a word. "रद्द कर दो" (cancel it) ends like "कर दो" (do it) and must never count as a yes. */
const SMALL: [Small, RegExp][] = ([
  ['thanks', '(?:(?:ठीक है|ओके|ok|okay|సరే|ఓకే) )?(?:बहुत )?(?:धन्यवाद|शुक्रिया|थैंक यू|थैंक्यू|थैंक्स|thank you|thanks|(?:చాలా )?(?:ధన్యవాదాలు|థాంక్స్|థ్యాంక్స్|థాంక్యూ|థ్యాంక్యూ|థాంక్ యూ))'],
  ['repeat', '(?:फिर से|दोबारा|एक बार और) (?:बोलो|कहो|बताओ|बोलिए|बताइए)|(?:మళ్ళీ|మళ్లీ|మరోసారి|ఇంకోసారి) (?:చెప్పు|చెప్పండి)'],
  ['help', '(?:तुम|आप) क्या(?:-| )?(?:क्या )?कर सकते (?:हो|हैं)|(?:మీరు|నువ్వు) (?:ఏం|ఏమి|ఏమేమి) (?:చేయగలరు|చేయగలవు|చెయ్యగలరు|చెయ్యగలవు)|मदद|సహాయం'],
  ['undo', `(?:(?:इसे|उसे|यह) )?(?:वापस ${HI_DO}|वापस लो|वापस ले लो|पहले जैसा ${HI_DO}|अनडू ${HI_DO}|undo ${EN_DO})|(?:(?:అది|దాన్ని|ఇది) )?(?:వెనక్కి తీసుకో|వెనక్కి ${TE_DO}|పూర్వస్థితికి తీసుకురా|పూర్వస్థితికి|అన్‌డూ ${TE_DO}|undo ${TE_DO})`],
  ['no', `नहीं|नही|ना|नहीं नहीं|(?:(?:नहीं|ना) )?(?:मत करो|मत करना|मत कीजिए|रहने दो|रहने दीजिए|छोड़ो|छोड़ दो|जाने दो|मत हटाओ|मत हटाना|मत मिटाओ)|(?:(?:नहीं|इसे|यह|वो|उसे) )?${CANCEL}(?: ${EN_DO})?|వద్దు|కాదు|లేదు|వద్దు వద్దు|(?:(?:వద్దు|కాదు) )?(?:చెయ్యొద్దు|చేయొద్దు|చేయవద్దు|చెయ్యకు|చేయకు|చేయకండి|వదిలెయ్|వదిలే|వదిలి|వదిలేయ్|వదిలేయండి|వదిలెయ్యి|తొలగించవద్దు|తొలగించొద్దు|తొలగించకు|తీసేయకు|తీయొద్దు)|(?:(?:వద్దు|అది|దాన్ని|ఇది) )?${CANCEL}(?: ${EN_DO})?|no`],
  ['end', 'बस|चुप|चुप हो जाओ|चुप रहो|रुको|रुक जाओ|बंद करो|बंद कर दो|कुछ नहीं|और कुछ नहीं|ఆపు|ఆగు|ఆపండి|ఆగండి|చాలు|ఇక చాలు|ఏమీ లేదు|ఇంకేం లేదు|నిశ్శబ్దం'],
  ['yes', `(?:(?:${YES}) ?)+(?:${HI_DO}|${TE_DO})?|${HI_DO}|${TE_DO}`],
] as [Small, string][]).map(([k, r]) => [k, whole(r)]);
export function smallIndic(raw: string): Small | null {
  const s = fold(raw);
  if (s.split(' ').length > 6) return null;
  const bare = s.replace(new RegExp(POLITE.source, 'gu'), ' ').replace(/\s+/g, ' ').trim();
  return SMALL.find(([, r]) => r.test(s) || (bare && r.test(bare)))?.[0] ?? null;
}

/** "Delete it" after "Delete this?" says yes, but only to that question: after "Shall I add it?" the same words mean the opposite. */
export function affirms(raw: string, action: string): boolean {
  if (/^(?:yes,? )?(?:please )?(?:delete|remove) (?:it|that|this)(?:,? please)?$/i.test(raw.replace(/[.!]+$/, '').trim())) return action.startsWith('delete_');
  const said = fold(raw).replace(new RegExp(w(`${YES}|इसे|उसे|यह|దాన్ని|దీన్ని|అది`).source, 'gu'), ' ').replace(/\s+/g, ' ').trim(), only = (r: RegExp) => new RegExp(`^(?:${r.source})$`, 'u').test(said);
  if (action.startsWith('delete_')) return only(DELETE);
  return ['create_task', 'create_reminder', 'record_expense', 'save_note'].includes(action) && (only(ADD) || only(ADD_EN) || only(w('लिखो|लिख दो|लिख लो|రాయి|రాసుకో|రాయండి')));
}

// --- orders ---------------------------------------------------------------------------------------------------------------

const REMINDER = 'रिमाइंडर|रिमाइन्डर|रिमाइंडर्स|reminders?|రిమైండర్|రిమైండర్లు|రిమైండర్లను|రిమైండర్‌ను|రిమైండర్ను|రిమైండరును';
const TASK = 'टास्क|टास्क्स|काम|कार्य|tasks?|పని|పనిని|పనులు|పనులను|టాస్క్|టాస్క్‌ను|టాస్క్ను|టాస్కును|టాస్కు|టాస్కులు|టాస్క్‌లు|టాస్క్లు';
const EXPENSE = 'खर्च|खर्चा|खर्चे|expense|ఖర్చు|ఖర్చును|ఖర్చులు';
const DELETE = w(`हटाओ|हटाइए|हटाइये|हटाना|हटा दो|हटा दीजिए|हटा देना|हटा दें|हटा|मिटाओ|मिटाइए|मिटा दो|मिटा दीजिए|निकाल दो|निकालो|(?:डिलीट|डिलिट|रिमूव|delete|remove|डिलिट|డిలీట్|డిలిట్|రిమూవ్) ${EN_DO}|తొలగించు|తొలగించండి|తొలగించెయ్|తొలగించేయ్|తీసెయ్|తీసేయ్|తీసెయ్యి|తీసేయి|తీసెయ్యండి|తీసేయండి`);
const CANCELS = w(`${CANCEL} ${EN_DO}`), DROP = w('बंद करो|बंद कर दो|बंद कर दीजिए|ఆపు|ఆపండి|ఆపెయ్|ఆపేయ్|ఆపెయ్యి|ఆపేయి');
const DO_NOT_REMIND = w('याद (?:मत|न|ना) (?:दिलाना|दिलाओ|दिलाइए)|(?:मत|न) याद (?:दिलाना|दिलाओ)|గుర్తు ?(?:చేయకు|చెయ్యకు|చేయకండి|చెయ్యకండి|చేయవద్దు|చెయ్యవద్దు|చేయొద్దు|చెయ్యొద్దు)');
const FINISHED = w(`(?:पूरा|पूरी|खत्म|कम्प्लीट|कंप्लीट|डन|done|complete) (?:हो गया|हो गई|हो चुका|हुआ|कर लिया|कर दिया|किया|मार्क ${HI_DO}|${HI_DO})|हो गया|हो चुका|हो गया है|निपट गया|निपटा दिया|कर लिया|(?:పూర్తి|కంప్లీట్|డన్|done|complete) (?:అయింది|అయ్యింది|అయిపోయింది|చేశాను|చేసాను|చేశా|${TE_DO})|పూర్తయింది|పూర్తయ్యింది|పూర్తైంది|అయిపోయింది|అయ్యింది`);
const FINISH_VERB = w('पूरा|पूरी|खत्म|कम्प्लीट|कंप्लीट|डन|done|complete|పూర్తి|పూర్తయింది|పూర్తయ్యింది|పూర్తైంది|కంప్లీట్|డన్');
const MOVE = w(`बदलकर|बदल कर|बदल के|आगे ${HI_DO}|पीछे ${HI_DO}|पहले ${HI_DO}|बदलो|बदल दो|बदल दीजिए|बदलिए|बदलना|खिसकाओ|खिसका दो|टालो|टाल दो|आगे बढ़ाओ|आगे बढ़ा दो|(?:शिफ्ट|शिफ़्ट|मूव|move|shift|చేంజ్|షిఫ్ట్|మూవ్) ${EN_DO}|మార్చు|మార్చండి|మార్చెయ్|మార్చేయ్|మార్చెయ్యి|జరుపు|జరపండి|వాయిదా (?:వెయ్యి|వేయి|వెయ్|వేయ్|వేయండి|వెయ్యండి)`);
const JUST_DO = new RegExp(`(?<!\\p{L}|\\p{M})(?:${flat(EN_DO)})$`, 'u');
const OPEN = w(`खोलो|खोल दो|खोलिए|खोलना|खोल दीजिए|(?:ओपन|open|ఓపెన్) ${EN_DO}|తెరువు|తెరవు|తెరవండి|తెరుచు|తెరిచి పెట్టు`), SHOW = w('दिखाओ|दिखाइए|दिखा दो|दिखाना|చూపించు|చూపించండి|చూపు|చూపండి');
const FIND = w('ढूँढो|ढूंढो|ढूँढ दो|खोजो|ढूँढिए|వెతుకు|వెతకండి|వెతికి పెట్టు');
const ADD = w('जोड़ो|जोड़ दो|जोड़िए|जोड़ दीजिए|डालो|डाल दो|बनाओ|बना दो|బనాఓ|జోడించు|జోడించండి|చేర్చు|చేర్చండి|పెట్టు|పెట్టండి') ;
const ADD_EN = w(`(?:ऐड|एड|add|యాడ్|క్రియేట్|create|क्रिएट) ${EN_DO}`);
const ASKS = w('क्या|कब|कहाँ|कौन|कौनसा|किसने|किसको|कितना|कितने|कितनी|क्यों|कैसे|ఏమి|ఏమిటి|ఏం|ఏవి|ఎప్పుడు|ఎక్కడ|ఎవరు|ఎవరి|ఎంత|ఎందుకు|ఎలా|ఏది|ఎన్ని');
const NOT = w('नहीं|मत|వద్దు');
const REMIND = /याद (?:दिला|रख)|(?:भूलना मत|मत भूलना|न भूलना)|గుర్తు ?(?:చెయ్|చేయ్|చేయి|చేయం|పెట్టుకో)|(?:మర్చిపో|మరచిపో|మరిచిపో)(?:కు|వద్దు|కూడదు|కండి)/u;

const SCREENS: [ScreenName, RegExp][] = ([
  ['voice', 'वॉइस सेटिंग|वॉइस सेटिंग्स|voice settings?|వాయిస్ సెట్టింగ్స్'], ['settings', 'सेटिंग|सेटिंग्स|सेटिंग्ज|settings?|సెట్టింగ్|సెట్టింగ్స్|సెట్టింగ్‌లు|సెట్టింగులు|సెట్టింగ్లు|సెట్టింగ్స్‌ను'],
  ['tasks', `(?:${TASK}|कामों|टास्क लिस्ट|టాస్క్ లిస్ట్|పనుల జాబితా|कामों की (?:सूची|लिस्ट))`], ['reminders', REMINDER], ['money', `(?:${EXPENSE}|पैसे|पैसा|money|డబ్బు|డబ్బులు|మనీ)`], ['calendar', 'कैलेंडर|calendar|క్యాలెండర్|క్యాలెండర్‌ను'],
  ['memory', 'नोट्स|दस्तावेज|दस्तावेज़|documents|notes|నోట్స్|పత్రాలు|డాక్యుమెంట్లు|డాక్యుమెంట్స్'], ['search', 'सर्च|खोज|search|సెర్చ్'], ['scan', 'स्कैनर|कैमरा|scanner|camera|స్కానర్|కెమెరా'], ['note', 'नया नोट|కొత్త నోట్'], ['assistant', 'असिस्टेंट|assistant|అసిస్టెంట్'], ['home', 'होम|होम स्क्रीन|home|హోమ్|హోమ్ స్క్రీన్'], ['week', 'हफ़्ता|week|వారం'],
] as [ScreenName, string][]).map(([k, r]) => [k, whole(r)]);

const NUM: Record<string, number> = Object.fromEntries(('एक 1 दो 2 तीन 3 चार 4 पाँच 5 छह 6 छः 6 सात 7 आठ 8 नौ 9 दस 10 ग्यारह 11 बारह 12 पंद्रह 15 पन्द्रह 15 बीस 20 पच्चीस 25 तीस 30 पैंतीस 35 चालीस 40 पैंतालीस 45 पचास 50 साठ 60 नब्बे 90 डेढ़ 1.5 ढाई 2.5 आधा 0.5 आधे 0.5 ' +
  'ఒక 1 ఒకటి 1 రెండు 2 మూడు 3 నాలుగు 4 ఐదు 5 ఆరు 6 ఏడు 7 ఎనిమిది 8 తొమ్మిది 9 పది 10 పదకొండు 11 పన్నెండు 12 పదిహేను 15 ఇరవై 20 ముప్పై 30 నలభై 40 నలభై 40 యాభై 50 అరవై 60 తొంభై 90 అర 0.5').split(' ').reduce<[string, number][]>((out, x, i, all) => (i % 2 ? out : [...out, [flat(x), Number(all[i + 1])]]), []));
const UNIT = '(मिनट|मिनिट|मिनटों|minutes?|నిమిషాల|నిమిషాలకు|నిమిషాలు|నిమిషం|నిమిషానికి|నిముషాల|నిముషాలు|మినిట్స్|घंटे|घंटा|घंटों|घण्टे|hours?|గంటల|గంటలకు|గంటలు|గంట|గంటకు|सेकंड|सेकेंड|सैकंड|seconds?|సెకన్ల|సెకండ్ల|సెకన్లు|సెకండ్లు)';
const LENGTH = new RegExp(`(\\d+(?:\\.\\d+)?|[\\p{L}\\p{M}]+)(?: ([\\p{L}\\p{M}]+))? ?${flat(UNIT)}(?![\\p{L}\\p{M}])`, 'u');
function lengthOf(s: string): number | null {
  if (/అరగంట/u.test(s)) return 30;
  const m = LENGTH.exec(s);
  if (!m) return null;
  const of = (x: string | undefined) => (x === undefined ? NaN : /^\d/.test(x) ? Number(x) : NUM[x] ?? NaN), a = of(m[1]), b = of(m[2]);
  // "ఇరవై ఐదు" is 25; of two other words only the one before the unit counts.
  const n = m[2] === undefined ? a : Number.isNaN(b) ? NaN : a >= 20 && a % 10 === 0 && b < 10 ? a + b : b;
  if (!(n > 0)) return null;
  return /^(?:से|सै|sec|సె)/u.test(m[3]!) ? n / 60 : /^(?:घ|hour|గం)/u.test(m[3]!) ? n * 60 : n;
}

const IT = whole('इसे|इसको|इस|इसका|इसकी|उसे|उसको|उसका|उसकी|यह|ये|वह|वो|वही|దాన్ని|దానిని|దీన్ని|దీనిని|అది|ఇది|ఆ|ఈ|దాని|దీని|it|that');
const LAST = w('पिछला|पिछली|पिछले|आखिरी|आख़िरी|अंतिम|చివరి|చివరిది|మునుపటి|లాస్ట్|last');
/** What is left of an order when verb, kind of thing and small words are gone: the name of what is meant. */
const LINK = 'को|का|की|के|वाला|वाली|वाले|मेरा|मेरी|मेरे|अपना|अपनी|अपने|उस|इस|पर|में|से|लिए|तक|भी|और|नाम|कृपया|प्लीज|प्लीज़|please|ज़रा|जरा|అనే|అని|నా|నాకు|నన్ను|నేను|ఆ|ఈ|ను|ని|కు|కి|లో|యొక్క|దయచేసి|ప్లీజ్|గురించి|సంబంధించిన|కూడా|మరియు|के बारे|बारे|मुझे|कि|है|हैं|गया|गई';
const drop = (s: string, ...parts: (RegExp | string)[]): string => parts.reduce<string>((x, p) => x.replace(typeof p === 'string' ? new RegExp(w(p).source, 'gu') : new RegExp(p.source, 'gu'), ' '), s).replace(/\s+/g, ' ').trim();
function named(s: string, ...without: (RegExp | string)[]): string {
  const rest = drop(s.replace(/(?<=[\p{L}\p{M}]{2})(?=वाल[ाीे](?![\p{L}\p{M}]))/gu, ' '), ...without);
  if (IT.test(rest)) return 'it';
  const last = LAST.test(rest), name = drop(rest, LAST, LINK, YES);
  if (name && !IT.test(name)) return name;
  return last ? 'the last task' : 'it';
}
/** The words that say when, taken out. Needs the text as it was said, because dates are found by their spelling. */
const PART = 'सुबह|सवेरे|दोपहर|शाम|रात|ఉదయం|పొద్దున|మధ్యాహ్నం|సాయంత్రం|రాత్రి';
export function withoutWhen(raw: string, today: string): string {
  let s = plainDigits(raw);
  for (const d of [...findDates(s, today)].sort((a, b) => b.start - a.start)) s = `${s.slice(0, d.start)} ${s.slice(d.end)}`;
  return s.replace(CLOCK_PHRASE, ' ').replace(new RegExp(w(PART).source, 'gu'), ' ').replace(/(?<![\p{L}\p{M}])(?:तक|को|के लिए|पर|लिए|కు|కి|కల్లా|లోపు|లోగా)(?=\s*$)/u, ' ').replace(/\s+/g, ' ').trim();
}
/** Nothing but a time: the answer to "when?". */
export const onlyWhen = (raw: string, today: string): boolean => drop(fold(withoutWhen(raw, today)), LINK, EN_DO, 'हाँ|ठीक है|అవును|సరే').length === 0;

const SPENT = w('(?:खर्च|खर्चा|खर्चे) (?:किया|किए|किये|की|कर दिए|कर दिया|हुआ|हुए|हो गए|हो गया|लगे|लिखो|लिख दो|लिख लो|जोड़ो|जोड़ दो|डालो|दर्ज करो|दर्ज कर दो|नोट करो|नोट कर लो|ऐड करो|add करो)|(?:का|के) (?:खर्च|खर्चा)|ఖర్చు (?:చేశాను|చేసాను|చేశా|చేసా|పెట్టాను|పెట్టా|అయింది|అయ్యింది|అయ్యాయి|అయినాయి|రాయి|రాసుకో|రాసుకోండి|జోడించు|చేర్చు|నమోదు చెయ్యి|నమోదు చేయి|యాడ్ చెయ్యి|యాడ్ చేయి)|ఖర్చయింది|ఖర్చయ్యింది|ఖర్చయ్యాయి');
/** "I gave 50 rupees" is asked about first, because it may have been a loan. Money that came in is not an expense. */
const GAVE = w('लगे|दिए|दिये|दिया|चुकाए|चुकाये|ఇచ్చాను|కట్టాను|చెల్లించాను'), TO_ME = w('मुझे|मुझको|हमें|उसने|उन्होंने|నాకు|అతను|ఆమె');
const PAY_NOW = w(`भेजो|भेज दो|भेज दीजिए|भर दो|भरो|चुका दो|चुकाओ|दे दो|(?:ट्रांसफर|पे|pay|transfer|పే|ట్రాన్స్‌ఫర్|ట్రాన్స్ఫర్) ${EN_DO}|పంపు|పంపండి|పంపించు|పంపించండి|పంపెయ్|పంపేయ్|చెల్లించు|చెల్లించండి|కట్టు|కట్టండి|కట్టెయ్|కట్టేయ్`), MONEY_WORD = w('पैसे|पैसा|रुपये|रुपए|रुपया|बिल|किराया|bill|rent|डॉलर|డబ్బు|డబ్బులు|రూపాయలు|రూపాయల|బిల్లు|బిల్|బిల్లును|అద్దె');

/** Saved texts keep the person's own spelling, so these look at the words as they were said. */
const spelled = (r: string) => new RegExp(r.normalize('NFC').replace(/\u093C/g, '\u093C?'), 'u');
const NOTE = [
  spelled('^(?:(?:एक )?(?:नोट|note) (?:(?:करो|कर लो|कर दो|कर लीजिए|कीजिए|लिखो|लिख लो|बनाओ|करना)(?: कि)?|कि)|(?:एक )?(?:नोट|note)(?= ?[:,])|(?:ये |यह )?(?:लिख लो|लिखो|लिख लीजिए)(?: कि)?|(?:నోట్|note) (?:చేసుకో|చెయ్యి|చేయి|చేయండి|చేసుకోండి|రాసుకో|రాయి)|(?:నోట్|note)(?= ?[:,])|రాసుకో|రాసుకోండి) ?[:,]?\\s+(.+)$'),
  spelled('^(.+?)[,:]?\\s+(?:(?:यह |ये |इसे )?(?:नोट|note) (?:करो|कर लो|कर दो|कीजिए|कर लीजिए)|लिख लो|लिख लीजिए|लिखकर रखो|(?:అని |ఇది )?(?:(?:నోట్|note) (?:చేసుకో|చేసుకోండి|చెయ్యి|చేయి|చేయండి|రాసుకో)|రాసుకో|రాసుకోండి|రాసిపెట్టు|రాసి పెట్టు|గుర్తుంచుకో|గుర్తుంచుకోండి))$'),
];
const ADD_HEAD = spelled('^(?:(?:एक |नया |नई )?(?:टास्क|काम|task)|(?:ఒక |కొత్త )?(?:టాస్క్|పని|task)) (?:जोड़ो|जोड़ दो|बनाओ|बना दो|लिखो|डालो|ऐड करो|add करो|జోడించు|చేర్చు|పెట్టు|యాడ్ చెయ్యి|యాడ్ చేయి|క్రియేట్ చెయ్యి)[:,]?\\s+(.+)$');
const ADD_TAIL = spelled('^(.+?)\\s+(?:(?:(?:का|को|की|के) )?(?:(?:एक |नया )?(?:टास्क|काम|task)|(?:मेरी )?(?:टास्क |to-?do )?(?:लिस्ट|सूची|list) में)|(?:(?:అని|అనే) )?(?:(?:ఒక |కొత్త )?(?:టాస్క్|పని|పనిని|task)|(?:నా )?(?:టాస్క్ |పనుల )?(?:లిస్ట్\u200C?లో|జాబితాలో)))$');
const VERB_SET = `(?:सेट |set |సెట్ )?${EN_DO}|लगाओ|लगा दो|लगाना|बनाओ|बना दो|डालो|डाल दो|పెట్టు|పెట్టండి|క్రియేట్ ${TE_DO}`;
/** "कल बैंक जाने का रिमाइंडर लगाओ". The name stands before "reminder" and the verb right after it, or it changes a reminder that is there. */
const NEW_REMINDER = spelled(`^(?:(.+?)\\s+)??(?:(का|की|के|के लिए|కోసం)\\s+)?(?:एक |नया |ఒక |కొత్త )?(?:रिमाइंडर|reminder|రిమైండర్) (?:${VERB_SET})$`);
const RENAME = [spelled(`^(.+?)\\s+(?:का|की|के)\\s+नाम\\s+(?:बदलकर|बदल कर|बदल के)\\s+(.+?)\\s+(?:${HI_DO}|रखो|रख दो)$`), spelled('^(.+?)\\s+పేరు(?:ను|ని)?\\s+(.+?)\\s+(?:అని|గా)\\s+(?:మార్చు|మార్చండి|పెట్టు|పెట్టండి)$')];
const SPAN = new RegExp(`(\\d+(?:\\.\\d+)?|${flat('एक|आधा|आधे|ఒక|అర')})? ?(${flat('मिनट|मिनटों|घंटे|घंटा|घंटों|दिन|दिनों|हफ्ते|हफ्ता|నిమిషాలు|నిమిషాల|గంట|గంటలు|గంటల|రోజు|రోజులు|రోజుల|వారం|వారాలు')})(?![\\p{L}\\p{M}])`, 'u'), SOONER = w('पहले|जल्दी|ముందు|ముందుకు');
const ADD_END = new RegExp(`(?:${ADD.source}|${ADD_EN.source})$`, 'u');
const THINGS = 'नोट|नोट्स|नोट्स|रिकॉर्डिंग|फोटो|फ़ोटो|రికార్డింగ్|ఫోటో|నోట్స్|दस्तावेज|फाइल|पीडीएफ|pdf|note|file|document|నోట్|నోట్‌ను|పత్రం|పత్రాన్ని|ఫైల్|ఫైల్‌ను|డాక్యుమెంట్|డాక్యుమెంట్‌ను|పిడిఎఫ్';

/** What the money was for, without the small words around it. */
export const merchantOf = (raw: string): string => keep(raw, SPENT, GAVE, w(`${EXPENSE}|मैंने|मैने|हमने|मेरे|मेरा|पर|में|को|का|की|के|के लिए|लिए|है|हैं|था|थे|एक|ने|से|నేను|నా|మేము|కోసం|కు|కి|లు|మీద|పై|లో|కొరకు|అని|लिखो|लिख दो|लिख लो|जोड़ो|जोड़ दो|डालो|नोट करो|नोट कर लो|రాయి|రాసుకో|జోడించు|చేర్చు`)).replace(/(?<=[\p{L}\p{M}]{3})(?:కి|కు)$/u, '');
/** "Do not delete it", in the many ways the two languages have for that. */
export const forbids = (raw: string): boolean => { const s = fold(raw); return w('मत|न|ना').test(s) && w('(?:हटाओ|हटाना|हटाइए|मिटाओ|मिटाना|करो|करना|कीजिए|भेजो|भेजना|बदलो|बदलना|खोलो|जोड़ो)').test(s) || new RegExp(flat('(?:తొలగించ|తీసేయ|తీసెయ్య|చేయ|చెయ్య|పంప|మార్చ|తెరవ|పెట్ట)[\\p{L}\\p{M}]*?(?:వద్దు|ొద్దు|కు|కండి)(?![\\p{L}\\p{M}])'), 'u').test(s); };
/** Ends like something to be done, and asks nothing. Only then is a model worth its time. */
export const soundsLikeOrder = (raw: string): boolean => { const s = fold(raw); return !/\?\s*$/.test(raw) && !ASKS.test(s) && !NOT.test(s) && /(?:ो|िए|िये|ना|ండి|య్యి|ేయి|ెయ్|ేయ్|ట్టు|ంచు|కో|ర్చు|ాలి)$/u.test(s); };

export function orderOf(raw: string, now: Date): Order | null {
  const said = raw.normalize('NFC').replace(/[\s।.!]+$/u, '').trim(), s = fold(said), today = isoDate(now), asks = /\?\s*$/.test(raw) || ASKS.test(s);

  if (w('सुनना(?: अब)? (?:बंद|रोको|रोक दो|छोड़ो|छोड़ दो)').test(s) || w(`(?:माइक|माइक्रोफोन|माइक्रोफ़ोन|mic|మైక్|మైక్రోఫోన్) (?:बंद|ऑफ|ऑफ़|off|ఆఫ్) ${EN_DO}|मत सुनो|(?:మైక్|మైక్రోఫోన్) (?:ఆపు|ఆపండి|ఆపెయ్|ఆపేయ్)|వినడం (?:ఆపు|ఆపండి|ఆపెయ్|ఆపేయ్|ఆపెయ్యి|ఆపేయి|ఆపెయ్యండి|ఆపేయండి|మానెయ్|మానేయ్|మానెయ్యి|ఆపి వెయ్యి|బంద్ చెయ్యి|బంద్ చేయి)|వినకు|వినకండి|వినొద్దు|వినవద్దు`).test(s)) return { do: 'stop' };
  if (DO_NOT_REMIND.test(s)) return { do: 'unremind', what: named(fold(withoutWhen(said, today)), DO_NOT_REMIND, REMINDER, TASK) };
  const reminder = w(REMINDER).test(s);
  if (reminder && !NOT.test(s) && (DELETE.test(s) || CANCELS.test(s) || DROP.test(s))) return { do: 'unremind', what: named(fold(withoutWhen(said, today)), DELETE, CANCELS, DROP, REMINDER, TASK) };
  // "Remind me to ..." may hold any of the words below.
  if (REMIND.test(s)) return null;
  if (reminder && (asks || w('बताओ|बताइए|చెప్పు|చెప్పండి').test(s))) return { do: 'reminders' };

  const opens = OPEN.test(s) || SHOW.test(s) || FIND.test(s), note = NOTE.map((r) => r.exec(said)?.[1]?.trim()).find(Boolean);
  if (note && !opens && !DELETE.test(s) && !/\?\s*$/.test(raw) && !(SPENT.test(s) && /\d/.test(s))) return { do: 'note', body: note.replace(/\s+(?:అని|कि)$/u, '') };
  if (asks) return null;
  if (NOT.test(s)) return null;

  if (w('टाइमर|timer|టైమర్|టైమర్‌ను|టైమర్ను').test(s)) { const minutes = lengthOf(s); if (minutes && !DELETE.test(s) && !DROP.test(s) && !CANCELS.test(s)) return { do: 'timer', minutes }; }
  if (w(`(?:रिकॉर्डिंग|रेकॉर्डिंग|recording|రికార్డింగ్) (?:शुरू|चालू|स्टार्ट|start|మొదలు|ప్రారంభించు|ప్రారంభించండి|స్టార్ట్|ఆన్)(?: ${EN_DO}| పెట్టు)?|(?:रिकॉर्ड|रेकॉर्ड|record|రికార్డ్|రికార్డు) ${EN_DO}`).test(s)) return { do: 'record' };

  // Money that has been spent, before money that somebody wants sent.
  if ((SPENT.test(s) || GAVE.test(s) && !TO_ME.test(s)) && !DELETE.test(s)) {
    const digits = plainDigits(said), money = findMoney(digits)[0], bare = money || !SPENT.test(s) ? null : /(?<![\d.,:])(\d+(?:\.\d{1,2})?)(?![\d.,:])/.exec(withoutWhen(digits, today)), amount = money?.amount ?? Number(bare?.[1] ?? 0);
    if (amount > 0) {
      const merchant = merchantOf(withoutWhen(digits.replace(money?.text ?? bare![0], ' '), today));
      return { do: 'expense', amount, currency: money?.currency ?? null, on: findDates(digits, today)[0]?.date ?? null, merchant, sure: SPENT.test(s) && !!money };
    }
  }
  if (PAY_NOW.test(s) && (MONEY_WORD.test(s) || findMoney(said).length > 0)) return { do: 'pay' };

  const phone = /(?<!\d)(\+?\d[\d ]{4,16}\d)(?!\d)/.exec(plainDigits(said));
  if (phone && w(`(?:कॉल|फोन|फ़ोन|call|కాల్|ఫోన్) ${EN_DO}|(?:फोन|फ़ोन|कॉल) (?:लगाओ|लगा दो|मिलाओ|मिला दो)|డయల్ ${TE_DO}|డయల్`).test(s)) return { do: 'dial', phone: phone[1]!.replace(/ /g, '') };

  if (DELETE.test(s) || (CANCELS.test(s) && w(TASK).test(s))) {
    if (w(EXPENSE).test(s) && !w(TASK).test(s)) return drop(s, DELETE, EXPENSE, LAST, LINK) ? null : { do: 'deleteExpense' };
    if (w(THINGS).test(s) && !w(TASK).test(s)) return { do: 'deleteSaved' };
    return { do: 'delete', what: named(s, DELETE, CANCELS, TASK) };
  }
  const renamed = RENAME.map((r) => r.exec(said)).find(Boolean);
  if (renamed) return { do: 'rename', what: named(fold(renamed[1]!), TASK, REMINDER), to: renamed[2]! };
  const fresh = NEW_REMINDER.exec(said);
  if (fresh) return { do: 'remind', title: fresh[2] ? fresh[1]!.replace(/ने$/u, 'ना') : fresh[1] ?? '' };
  if (opens) {
    const target = drop(s, OPEN, SHOW, FIND), bare = drop(target, LINK, 'पेज|स्क्रीन|టాబ్|పేజీ|స్క్రీన్'), screen = FIND.test(s) ? undefined : SCREENS.find(([, r]) => r.test(target) || r.test(bare))?.[0];
    if (screen) return { do: 'screen', screen };
    const named_ = named(target, THINGS);
    return { do: 'open', what: named_ === 'it' && !IT.test(bare) && bare !== '' ? drop(bare, 'नया') : named_, sure: !SHOW.test(s) };
  }
  // "Buy milk" for the list. A new thing, so its own words are kept.
  const head = ADD_HEAD.exec(said)?.[1], verb = ADD_END.exec(s)?.[0];
  if (head) return { do: 'add', title: head };
  if (verb) { const title = ADD_TAIL.exec(said.split(/\s+/).slice(0, -verb.trim().split(' ').length).join(' '))?.[1]; if (title) return { do: 'add', title }; }

  if (FINISHED.test(s) && (w(TASK).test(s) || FINISH_VERB.test(s))) return { do: 'complete', what: named(s, FINISHED, FINISH_VERB, TASK), sure: w(TASK).test(s) };
  const timed = withoutWhen(said, today) !== plainDigits(said).replace(/\s+/g, ' ').trim();
  if (timed && (MOVE.test(s) || JUST_DO.test(s))) {
    const what = named(fold(withoutWhen(said, today)), MOVE, EN_DO, TASK, REMINDER, 'टाइम|समय|time|టైమ్|సమయం|सेट|set|సెట్');
    // "Call the bank tomorrow" ends in "do" as well, but does not move anything.
    if (MOVE.test(s) || what === 'it' || reminder || w(TASK).test(s)) return { do: 'move', what };
  }
  // "One hour later". No day and no clock time is named, only how far.
  const span = timed || !MOVE.test(s) ? null : SPAN.exec(s);
  if (span) {
    const n = !span[1] ? 1 : /^\d/.test(span[1]) ? Number(span[1]) : NUM[span[1]] ?? 1, unit = /^(?:मि|ని)/u.test(span[2]!) ? 1 : /^(?:घ|గం)/u.test(span[2]!) ? 60 : /^(?:ह|వా)/u.test(span[2]!) ? 10080 : 1440;
    return { do: 'shift', what: named(s.replace(span[0], ' '), MOVE, SOONER, EN_DO, TASK, REMINDER, 'आगे|पीछे|बाद|देर|टाइम|समय|ఆలస్యంగా|వెనక్కి|తర్వాత|సమయం|టైమ్'), minutes: Math.round(n * unit) * (SOONER.test(s) ? -1 : 1) };
  }
  return null;
}
