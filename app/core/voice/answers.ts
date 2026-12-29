/**
 * What an utterance means as the answer to "Shall I?" or "Which one?". Fixed rules only: no model is ever asked whether somebody agreed.
 * A yes is only a yes when nothing else was said. One word that refuses, in any language and either script, and nothing runs.
 */
import { word, foldIndic } from '../indic';

/** Words that refuse or hold back. Inside an answer, one of them is enough to stop. */
const EN_NO = "no|nope|nah|not|never|none|neither|nothing|don'?t|dont|do not|won'?t|shouldn'?t|cannot|can'?t|cancel(?:led)?|stop|abort|quit|forget|leave|keep|skip|wrong|undo|wait|hold|later";
// Hindi and Telugu as they come out when the recogniser writes in English letters.
const ROMAN_NO = 'na(?:h)?i(?:n)?|nahee(?:n)?|mat|ruko|rehne|rahne|chh?odo|bas|vad+(?:h)?u|v?od+(?:h)?u|kaad(?:h)?u|kadu|ledu|chey+ak(?:h)?u|chey+od+(?:h)?u|aa?pu|aa?gu|rad+(?:h)?u';
const HI_NO = 'नहीं|नही|ना|न|मत|नको|रद्द|कैंसल|कैंसिल|कैन्सल|रुको|रुक|रुकिए|ठहरो|छोड़ो|छोड़|रहने|बंद|बस|जाने|गलत|ग़लत|बाद|कोई नहीं|नो|स्टॉप';
const TE_NO = 'వద్దు|వద్దండి|కాదు|కాదండి|లేదు|లేదండి|ఆపు|ఆపండి|ఆపెయ్|ఆపేయ్|ఆగు|ఆగండి|రద్దు|క్యాన్సిల్|క్యాన్సల్|కాన్సిల్|వదిలెయ్|వదిలేయ్|వదిలేయి|వదిలెయ్యి|వదిలేయండి|ఉంచు|ఉంచండి|తప్పు|తర్వాత|నో|స్టాప్|ఏదీ';
/** Telugu puts the "not" at the end of the verb: "delete-not". */
const TE_NOT_VERB = /[\p{L}\p{M}]+(?:యకు|య్యకు|ంచకు|ొద్దు|వద్దు|కండి|కూడదు|యను|ద్దండి)(?![\p{L}\p{M}])/u;
const flat = (s: string) => foldIndic(s.normalize('NFC')).toLowerCase();
const LATIN = new RegExp(`(?<![\\p{L}])(?:${EN_NO}|${ROMAN_NO})(?![\\p{L}])`, 'u'), INDIC = word(flat(`${HI_NO}|${TE_NO}`));
const tidy = (s: string) => flat(s).replace(/[’`´]/g, "'").replace(/[।.!,?;:"“”]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Holds a word that refuses, holds back or takes back. */
export const refuses = (raw: string): boolean => { const s = tidy(raw); return LATIN.test(s) || INDIC.test(s) || TE_NOT_VERB.test(s); };

const EN_YES = 'yes|yeah|yep|yup|sure|ok(?:ay)?|right|correct|go ahead|do it|of course|definitely|absolutely|fine|haan?|ji|theek hai|avunu|sare';
const YES = new RegExp(`(?<![\\p{L}\\p{M}])(?:${EN_YES}|${flat('हाँ|हा|जी|ठीक|ओके|बिल्कुल|ज़रूर|అవును|సరే|ఓకే|తప్పకుండా')})(?![\\p{L}\\p{M}])`, 'u');
/**
 * Holds a word that agrees. "Do it", "delete it", "करो" and "చెయ్యి" do not count: they are what is left of "don't do it", "मत करो" and
 * "రద్దు చెయ్యి" when the recogniser loses the first word, and it does ("रद्द करो", cancel, came out as "करो" in 4 of 6 recordings).
 * "Okay" does not count either: recognisers write it for short sounds they did not understand, and once wrote it for "wait".
 */
export const agrees = (raw: string): boolean => new RegExp(YES.source.replace('ok(?:ay)?|', '').replace('do it|', '').replace(`${flat('ओके')}|`, '').replace(`${flat('ఓకే')}|`, ''), 'u').test(tidy(raw)) || /^(?:please )?confirm(?:ed)?$/.test(tidy(raw));
/** Neither one nor the other. */
const DOUBT = new RegExp(`(?<![\\p{L}\\p{M}])(?:maybe|perhaps|possibly|not sure|unsure|dunno|don'?t know|no idea|i guess|i think so|probably|hmm+|umm?|uh+|depends|${flat('शायद|पता नहीं|मालूम नहीं|सोचने दो|ఏమో|తెలియదు|తెలీదు|బహుశా|ఆలోచిస్తాను')})(?![\\p{L}\\p{M}])`, 'u');
/** A question back. Only when nothing else is said: "What reminders do I have?" is a new request. */
const WHAT = new RegExp(`^(?:huh|what|which|which one|why|why not|what do you mean|${flat('क्या|कौन सा|कौनसा|क्यों|ఏంటి|ఏమిటి|ఏది|ఎందుకు')})$`, 'u');
/** Words that may stand around a refusal without making it a new request. */
const AROUND = new Set(`a an the that this it one ones i i'm im am is do does did want wanted to for me my please thank thanks you orivy hey oh ok okay well so just now anymore any more all of them those these either both way thank absolutely definitely certainly actually really sorry said say number ok okay right correct fine course sure let leave be mind go ahead delete remove erase send call dial share message record add save book move change expense task note reminder first second third fourth last with about as at on in more else will would should can could it's that's know sure idea think
 karo karna kar do dijiye hai ise use isko cheyi cheyyi cheyandi adi idi andi
 करो करना कर कीजिए करिए करें करनी करने दो दीजिए दीजिये देना देने है हैं हूँ जी यह ये वह वो इसे उसे इसको उसको इस उस को का की वाला वाली वाले भी तो अभी अब प्लीज कृपया मुझे मैं हाँ हा काम टास्क नोट हो जाओ चाहिए चाहता चाहती पहला पहली दूसरा दूसरी तीसरा तीसरी कुछ कोई हटाओ हटाना हटा मिटाओ मिटाना भेजो भेजना भेज डिलीट करवाना धन्यवाद बिल्कुल बिलकुल ठीक ऐसा नहीं कॉल शेयर याद
 అది ఇది దాన్ని దీన్ని ఆ ఈ నాకు నేను ఇప్పుడు ప్లీజ్ దయచేసి అండి చేయి చెయ్యి చేయండి చెయ్యండి చెయ్ చేయ్ పని పనిని టాస్క్ నోట్ మొదటిది రెండోది రెండవది మూడోది మొదటి ఒకటి అవును సరే తొలగించు డిలీట్ పంపు కాల్ షేర్ ఏదీ అక్కర్లేదు అవసరం అలా`.split(/\s+/).map(flat));

const NOT_AT_ALL = new RegExp(`(?:${flat('बिल्कुल|बिलकुल|जी')}) (?:${flat('नहीं|नही|मत|ना')})(?![\\p{L}\\p{M}])`, 'gu');
const OPENS = new RegExp(`^(?:ok(?:ay)?|well|oh|${flat('जी|ठीक है|ठीक|सही|ఓకే|సరే')}) (?=\\S)`, 'u');
export type Answer = 'no' | 'unclear' | null;
/**
 * Asked only after the plain yes and the plain no were ruled out. "no": it refuses. "unclear": says yes and no at once, or doubts, so the
 * question is put again. null: something else was said, which is read as a new request and has to be confirmed by itself.
 */
export function answerTo(raw: string): Answer {
  // "Okay, stop": the first word only leads in.
  const s = tidy(raw).replace(OPENS, '');
  if (!s) return null;
  if (WHAT.test(s) || (s.split(' ').length <= 8 && DOUBT.test(s))) return 'unclear';
  if (!refuses(raw)) return null;
  const plain = s.replace(/\b(?:don'?t|do not|never) (?:do|go) \S+|\b(?:absolutely|definitely|certainly|of course) not\b|\bnot (?:sure|ok(?:ay)?|right|fine|correct)\b/g, ' ').replace(NOT_AT_ALL, ' ');
  if (YES.test(plain)) return 'unclear';
  const rest = s.replace(new RegExp(LATIN.source, 'gu'), ' ').replace(new RegExp(INDIC.source, 'gu'), ' ').replace(new RegExp(TE_NOT_VERB.source, 'gu'), ' ').split(/\s+/).filter((w) => w && !AROUND.has(w));
  // "Don't delete the gym task" names what was asked about; "no, make it ten" goes on with something new.
  return !rest.length || /^(?:please )?(?:no )?(?:don'?t|do not|never|stop|cancel|keep|leave)\b/.test(s) || /(?:मत|नहीं|ना)(?: \S+){0,2}$/u.test(s) || TE_NOT_VERB.test(s) || /(?:వద్దు|కాదు|లేదు|ఆపు)$/u.test(s) ? 'no' : null;
}
/** "No, make it ten": what comes after the no. */
export const afterNo = (raw: string): string => raw.replace(/^\s*(?:no|nope|nah|नहीं|नही|ना|వద్దు|కాదు|లేదు)\s*[,.!।]?\s+(?=\S)/iu, '');
/** "Yes, delete the gym task": what comes after the yes, or null when it does not begin with one. */
export const afterYes = (raw: string): string | null => /^\s*(?:yes|yeah|yep|हाँ|हां|जी हाँ|అవును)\s*[,.!।]?\s+(?=\S)/iu.test(raw) ? raw.replace(/^\s*(?:yes|yeah|yep|हाँ|हां|जी हाँ|అవును)\s*[,.!।]?\s+/iu, '') : null;
