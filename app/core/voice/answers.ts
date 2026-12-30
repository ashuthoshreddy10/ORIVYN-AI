/**
 * What an utterance means as the answer to "Shall I?" or "Which one?". Fixed rules only: no model is ever asked whether somebody agreed.
 * A bare yes agrees to nothing. One word that refuses, in any language and either script, and nothing runs.
 */
import { word, foldIndic } from '../indic';
import type { ActionName } from './actions';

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

const set = (s: string) => new Set(flat(s).split(/\s+/));
const ADD = 'add create जोड़ जोड़ो जोड़ना ऐड एड చేర్చు చేర్చండి జోడించు జోడించండి యాడ్', REMIND = 'remind याद గుర్తు', CHANGE = 'move shift change बदल बदलो बदलना शिफ्ट మార్చు మార్చండి మార్చెయ్ మార్చెయ్యి', TAKE_OFF = 'remove हटा हटाओ हटाना తీసెయ్ తీసేయ్ తీసెయ్యి తీసేయి తొలగించు', WRITE = 'save note record write लिख लिखो लिखना రాయి రాయండి రాసుకో';
/** What has to be named, for each change that a voice may agree to. An action that is not here needs a finger (policy.ts). */
const NAMES: Partial<Record<ActionName, Set<string>>> = {
  create_task: set(ADD), create_reminder: set(`${ADD} ${REMIND}`), set_reminder: set(REMIND), cancel_reminder: set(TAKE_OFF), renewal_reminder: set(`${CHANGE} ${REMIND} ${TAKE_OFF}`),
  reschedule_task: set(CHANGE), rename_task: set(`rename ${CHANGE}`), complete_task: set('done finished complete completed पूरा पूरी పూర్తి పూర్తయింది పూర్తయ్యింది అయిపోయింది'), save_note: set(WRITE), record_expense: set(`add ${WRITE}`),
  answer: set('look search find ढूँढ ढूँढो ढूँढना खोजो వెతుకు వెతకండి వెతికి'), set_timer: set('start set शुरू लगा लगाओ మొదలుపెట్టు పెట్టు'),
};
const FIRST = set('yes yeah yep yup हाँ అవును అవునండి సరే'), MAY = set(`it it's its that this the a an please me my as is mark up orivy task reminder note expense timer
 जी इसे इसको यह ये दो दीजिए देना कर करो लो दिलाना दिलाओ दिला हुआ हो गया है को का की मुझे प्लीज रिमाइंडर टास्क काम नोट खर्च टाइमर
 దాన్ని దీన్ని అది ఇది చెయ్యి చేయి చెయ్యండి చేయండి చెయ్ చేయ్ పని పనిని టాస్క్ రిమైండర్ నోట్ ఖర్చు టైమర్ నాకు దయచేసి అండి`);
/**
 * "Yes, add it", and nothing else in it but the name of what it is about. A bare "yes" may be anybody's: 4 of the 6 pieces of background that were
 * once acted on were one. A verb alone is what is left of "don't add it" when the recogniser loses the first word, and it does.
 */
export function confirms(raw: string, action: ActionName, about: string): boolean {
  const names = NAMES[action], said = tidy(raw).split(' '), title = new Set(tidy(about).split(' ')), first = said[0] === flat('जी') ? 1 : 0;
  return !!names && !refuses(raw) && FIRST.has(said[first] ?? '') && said.some((w) => names.has(w)) && said.every((w) => FIRST.has(w) || names.has(w) || MAY.has(w) || title.has(w));
}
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
