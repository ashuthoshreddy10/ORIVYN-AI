/**
 * Hindi and Telugu: digits, dates, times, tasks and questions. Both languages put the verb last and attach endings to words, so the
 * English rules cannot be bent to fit. JavaScript's \b knows only Latin letters; `word` marks the edges of a word here.
 */
const LETTER = '[\\p{L}\\p{M}]';
/** Finds one of the given words standing on its own. */
export const word = (alternatives: string, flags = 'u'): RegExp => new RegExp(`(?<!${LETTER})(?:${alternatives})(?!${LETTER})`, flags);

/** ०-९ and ౦-౯ as 0-9. Every digit stays one character, so positions in the text do not move. */
export const plainDigits = (s: string): string => s.replace(/[\u0966-\u096F\u0C66-\u0C6F]/g, (c) => String((c.charCodeAt(0) - 0x966) % 0x80 % 10));
/** Spellings that differ from person to person: with or without the dot under a letter, and two signs for a nasal. */
export const foldIndic = (s: string): string => s.replace(/\u093C/g, '').replace(/\u0901/g, '\u0902').replace(/[\u200C\u200D]/g, '');

export const STOP_INDIC = 'है हैं था थी थे का की के को में से पर और या एक यह वह ये वे मैं मुझे मेरा मेरी मेरे हम हमें हमारा आप आपका ने तो भी ही कि जो तक लिए साथ हो होगा कर गया गई रहा रही మరియు ఒక ఈ ఆ నేను నా నాకు మీరు మేము మన ఉంది ఉన్నాయి ఉన్న అది ఇది కూడా కోసం లో కి తో అని'.split(' ').map(foldIndic);
export const QUESTION_INDIC = 'क्या कब कहाँ कहां कौन किसने किसको किसे कितना कितने कितनी क्यों कैसे कौनसा कौनसी बताओ बताइए दिखाओ बारे ఏమి ఏమిటి ఏం ఎప్పుడు ఎక్కడ ఎవరు ఎవరి ఎంత ఎందుకు ఎలా ఏది చెప్పు చెప్పండి చూపించు గురించి'.split(' ').map(foldIndic);
const ASKS = word('क्या|कब|कहाँ|कहां|कौन|किसने|किसको|कितना|कितने|कितनी|क्यों|कैसे|ఏమి|ఏమిటి|ఏం|ఎప్పుడు|ఎక్కడ|ఎవరు|ఎవరి|ఎంత|ఎందుకు|ఎలా|ఏది');

/** The part of a word that stays the same. Used to look things up, never shown. */
export function stemIndic(w: string): string {
  const cut = /[\u0C00-\u0C7F]/.test(w) ? /(?:లలో|లకు|లను|లు|లో|కు|కి|ను|ని|తో|పై|ల)$/ : /(?:ियों|ियां|ाओं|ाएं|ों|ें|ीं|ी|े|ा|ो|ि)$/;
  const s = w.replace(cut, '');
  return [...s].length >= 3 ? s : w;
}

// --- dates ----------------------------------------------------------------------------------------------------------------

const MONTHS: [RegExp, string][] = [];
const MONTH_WORDS = ['जनवरी|జనవరి', 'फ़रवरी|फरवरी|ఫిబ్రవరి', 'मार्च|మార్చి|మార్చ్', 'अप्रैल|ఏప్రిల్|ఏప్రెల్', 'मई|మే', 'जून|జూన్', 'जुलाई|జూలై|జులై', 'अगस्त|ఆగస్టు|ఆగస్ట్|ఆగష్టు', 'सितंबर|सितम्बर|సెప్టెంబర్|సెప్టెంబరు', 'अक्टूबर|अक्तूबर|అక్టోబర్|అక్టోబరు', 'नवंबर|नवम्बर|నవంబర్|నవంబరు', 'दिसंबर|दिसम्बर|డిసెంబర్|డిసెంబరు'];
for (const [i, m] of MONTH_WORDS.entries()) MONTHS.push([new RegExp(`^(?:${m})$`, 'u'), String(i + 1)]);
export const MONTH = MONTH_WORDS.join('|');
export const monthNumber = (s: string): number => Number(MONTHS.find(([r]) => r.test(s))?.[1] ?? 0);
const DAY_WORDS = ['रविवार|इतवार|ఆదివార', 'सोमवार|సోమవార', 'मंगलवार|మంగళవార', 'बुधवार|బుధవార', 'गुरुवार|गुरूवार|बृहस्पतिवार|वीरवार|గురువార', 'शुक्रवार|శుక్రవార', 'शनिवार|శనివార'];
export const WEEKDAY = `(${DAY_WORDS.join('|')})(?:ం|ము|ానికి|ాని|ంలోగా|ంలోపు|పు)?`;
export const weekday = (s: string): number => DAY_WORDS.findIndex((d) => new RegExp(`^(?:${d})$`, 'u').test(s));
const NUMBERS: Record<string, number> = { एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, छः: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ఒక: 1, రెండు: 2, మూడు: 3, నాలుగు: 4, ఐదు: 5, ఆరు: 6, ఏడు: 7, ఎనిమిది: 8, తొమ్మిది: 9, పది: 10 };
export const NUMBER = `(\\d{1,3}|${Object.keys(NUMBERS).join('|')})`;
export const numberOf = (s: string): number => NUMBERS[s] ?? Number(s);

/** Hindi has one word for tomorrow and yesterday. The verb tells which: without one that looks back, plans are the usual case. */
export const looksBack = (sentence: string): boolean => word('था|थी|थे|गया|गयी|गई|गए|किया|किए|किये|की थी|हुआ|हुई|हुए|मिला|मिली|दिया|दी|लिया|ली|आया|आई|कहा|बताया|बोला|खरीदा|ख़रीदा').test(sentence);

const PART: [RegExp, (h: number) => number][] = [
  [/^(?:सुबह|सवेरे|ఉదయం|పొద్దున)$/u, (h) => h % 12], [/^(?:दोपहर|మధ్యాహ్నం)$/u, (h) => (h >= 11 ? h : h + 12)],
  [/^(?:शाम|సాయంత్రం)$/u, (h) => (h % 12) + 12], [/^(?:रात|రాత్రి)$/u, (h) => (h === 12 ? 0 : h < 5 ? h : h + 12)],
];
const CLOCK = new RegExp(`(?<!${LETTER})(?:(सुबह|सवेरे|दोपहर|शाम|रात|ఉదయం|పొద్దున|మధ్యాహ్నం|సాయంత్రం|రాత్రి)(?: (?:को|के))? )?(साढ़े |साढे |सवा |पौने )?(\\d{1,2}(?::\\d{2})?|${Object.keys(NUMBERS).join('|')}|ग्यारह|बारह|పదకొండు|పన్నెండు) ?(?:(?:बजकर|बजके|बज कर) (\\d{1,2}) (?:मिनट|मिनिट)(?: पर)?|గంటల (\\d{1,2}) (?:నిమిషాలకు|నిమిషాలకి|నిముషాలకు)|बजे|బజే|గంటల(?:కు|కి|కల్లా)?|గం\\.?(?!${LETTER}))`, 'u');
export const CLOCK_PHRASE = new RegExp(CLOCK.source, 'gu');
/** "शाम 5 बजे" is 17:00. Without a part of the day the hour stays as it is said. */
export function indicTime(raw: string): string | null {
  const m = CLOCK.exec(plainDigits(raw));
  if (!m) return null;
  const [h, min] = m[3]!.includes(':') ? m[3]!.split(':').map(Number) : [({ ग्यारह: 11, बारह: 12, పదకొండు: 11, పన్నెండు: 12 } as Record<string, number>)[m[3]!] ?? numberOf(m[3]!), 0];
  if (h! > 23 || min! > 59) return null;
  if (Number(m[4] ?? m[5] ?? 0) > 59) return null;
  const part = PART.find(([r]) => r.test(m[1] ?? '')), base = part && h! <= 12 ? part[1](h!) : h!, shift = { साढ़े: 30, साढे: 30, सवा: 15, पौने: -15 }[(m[2] ?? '').trim()] ?? 0, t = base * 60 + min! + Number(m[4] ?? m[5] ?? 0) + shift;
  return `${String(Math.floor((t + 1440) / 60) % 24).padStart(2, '0')}:${String((t + 1440) % 60).padStart(2, '0')}`;
}

// --- tasks ----------------------------------------------------------------------------------------------------------------

/** Ends that belong to a date and make no sense once the date is gone: "by", "on", "before". */
export const AFTER_DATE = /^\s*(?:तक|को|से पहले|के पहले|के अंदर|के दिन|లోగా|లోపు|లోపల|లోపే|నాటికి|కల్లా|కి|కు|న|నాడు|తేదీ(?:లోగా|లోపు|న|కి)?|तारीख(?: तक| को)?)(?=[\s.,!।]|$)/u;
const HINDI_MUST = new RegExp(`(?<!${LETTER})(${LETTER}+(?:ना|नी|ने)) (?:है|हैं|होगा|होगी|पड़ेगा|पड़ेगी|पडेगा|चाहिए)\\s*[।.!]*$`, 'u');
const NOT_A_VERB = /^(?:अपना|अपनी|अपने|कितना|कितनी|कितने|इतना|इतनी|इतने|उतना|उतनी|जितना|जितनी|पुराना|पुरानी|पुराने|दुगना|दुगुना|रोज़ाना|सालाना|खाना|होना|होनी|होने|नमूना|महीना|महीने|सोना)$/u;
const REMEMBER = /याद (?:दिला|रख)|(?:भूलना मत|मत भूलना|न भूलना)|గుర్తు ?(?:చెయ్|చేయ్|చేయి|చేయం|పెట్టుకో)|(?:మర్చిపో|మరచిపో|మరిచిపో)(?:కు|వద్దు|కూడదు|కండి)/u;
const HINDI_WILL = new RegExp(`(?<!${LETTER})मैं(?!${LETTER}).*${LETTER}(?:ूँगा|ूंगा|ूँगी|ूंगी|ऊँगा|ऊंगा|ऊँगी|ऊंगी)\\s*[।.!]*$`, 'u');
const TELUGU_MUST = new RegExp(`${LETTER}ాలి\\s*[.!]*$`, 'u'), TELUGU_WANT = /కావాలి\s*[.!]*$/u, TELUGU_WILL = new RegExp(`${LETTER}(?:స్తాను|తాను)\\s*[.!]*$`, 'u');
const NOT_DONE = new RegExp(`(?<!${LETTER})(?:नहीं|मत करना|न करना)(?!${LETTER})|(?:కూడదు|అక్కర్లేదు|అవసరం లేదు|వద్దు)\\s*[.!]*$`, 'u');

/** Says whether a sentence names something the writer has to do or said they would do. */
export function indicTask(sentence: string, dated: boolean): 'task' | 'promise' | null {
  const s = sentence.trim();
  if (/\?\s*$/.test(s) || ASKS.test(s)) return null;
  if (REMEMBER.test(s)) return 'task';
  if (NOT_DONE.test(s)) return null;
  const must = HINDI_MUST.exec(s);
  if (must && !NOT_A_VERB.test(must[1]!)) return 'task';
  if (HINDI_WILL.test(s)) return 'promise';
  if (TELUGU_MUST.test(s) && !TELUGU_WANT.test(s)) return 'task';
  // The same form means "I will" and "I usually do", so it needs a date or an "I".
  return TELUGU_WILL.test(s) && (dated || word('నేను').test(s)) ? 'promise' : null;
}
/** The task without "I have to" around it. */
export const indicTitle = (s: string): string => s
  .replace(CLOCK_PHRASE, ' ').replace(/(?<![\w.:])\d{1,2}(?::\d{2})? ?[ap]\.?m\b\.?(?: ?(?:पर|को|కి|కు)(?![\p{L}\p{M}]))?/giu, ' ').replace(/^\s*(?:मुझे|हमें|हमको|मुझको|मैं|हम|నేను|నాకు|మనం|మేము)(?=\s)/u, '')
  // "बैंक जाने की याद दिलाना" is about "बैंक जाना".
  .replace(/(ने)? (?:की|के लिए|के बारे में)(?=\s+(?:मुझे )?याद (?:दिला|रख))/u, (_, verb?: string) => (verb ? 'ना' : '')).replace(/ాలని(?=\s+(?:నాకు )?గుర్తు)/u, 'ాలి')
  .replace(/\s*(?:(?:मुझे )?याद (?:दिलाना|दिलाओ|दिला देना|दिलाइए|रखना)|(?:भूलना मत|मत भूलना|न भूलना)|(?:నాకు )?గుర్తు ?(?:చెయ్యి|చెయ్యండి|చేయి|చేయండి)|(?:మర్చిపో|మరచిపో|మరిచిపో)(?:కు|వద్దు|కూడదు|కండి))\s*[।.!]*\s*/u, ' ')
  .replace(/(?<=(?:ना|नी|ने)) (?:है|हैं|होगा|होगी|पड़ेगा|पड़ेगी|पडेगा|चाहिए)(?=\s*[।.!]*\s*$)/u, '').replace(/\s*।\s*$/u, '').replace(/\s+/g, ' ').trim();

// --- questions ------------------------------------------------------------------------------------------------------------

const SPENDING = /^(?:मैंने|मैने|मेरा|हमने|कुल|कितन[ाेी]|ख़र्च|खर्च|खर्चा|हुआ|हुए|किया|किए|है|इस|पिछले|महीने|माह|हफ़्ते|हफ्ते|सप्ताह|साल|आज|कल|में|का|పెట్టాను|చేశాను|నేను|నా|మొత్తం|ఎంత|ఖర్చు|అయింది|అయ్యింది|ఈ|గత|పోయిన|కిందటి|నెల|నెలలో|వారం|వారంలో|రోజు|ఈరోజు|నిన్న|సంవత్సరం|ఏడాది)$/u;
/** Questions that the records answer, not the saved texts. */
export function indicIntent(s: string): 'tasks' | 'overdue' | 'spending' | 'subscriptions' | 'day' | 'create' | null {
  if (REMEMBER.test(s) && !/\?\s*$/.test(s)) return 'create';
  const about = word('दस्तावेज़|दस्तावेज|अनुबंध|चिट्ठी|मीटिंग|नोट|रिकॉर्डिंग|పత్రం|ఒప్పందం|లేఖ|మీటింగ్|నోట్|రికార్డింగ్').test(s);
  // "What did the repair cost?" uses the same words but asks about one thing. Only a question about nothing in particular is one for the records.
  if (!about && /कितन[ाेी].*(?:खर्च|ख़र्च)|(?:खर्च|ख़र्च).*कितन[ाेी]|ఎంత.*ఖర్చు|ఖర్చు.*ఎంత/u.test(s) && !(s.match(/[\p{L}\p{M}]+/gu) ?? []).some((w) => !SPENDING.test(w))) return 'spending';
  if (/सब्सक्रिप्शन|సబ్‌?స్క్రిప్షన్/u.test(s)) return 'subscriptions';
  if (/कैलेंडर|క్యాలెండర్/u.test(s)) return 'day';
  if (!about && (/क्या(?: क्या|-क्या)? (?:करना|करने|काम)|(?:कौन|क्या).*काम.*(?:है|हैं|बाकी)|मेरे (?:काम|टास्क)/u.test(s) || /(?:ఏమి|ఏం|ఏమేమి|ఏ పనులు).*(?:చెయ్యాలి|చేయాలి|ఉన్నాయి)|నా పనులు/u.test(s))) return /देर|लेट|ఆలస్య/u.test(s) ? 'overdue' : 'tasks';
  return null;
}
