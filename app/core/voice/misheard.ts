/**
 * Words that speech recognition writes for others that sound alike, put right before a request is read. Found with spoken test requests
 * (docs/ORIVY_VOICE_LANGUAGE_EVALUATION.md). Only for new requests: an answer to "Shall I?" is never touched, nothing here can make a yes,
 * and nothing makes a word that deletes. The words of a note, and names, stay as they were heard.
 */
import { isIndic } from '../language';

const EN: [RegExp, string][] = [
  // The first sound of a request is lost most easily.
  [/^(?:(?:and|but|we|that|would|re|re-|be|by|the|to)[ ,]+)?mind me\b/i, 'remind me'],
  [/^(?:share|join|sure|shore|so) me my (?=(?:tasks?|to-?dos?|reminders?|notes?|calendar|expenses?|money)$)/i, 'show me my '],
  [/^(?:and|at|ad|i'd|i) (?!(?:have |just |already )*(?:added|put|have)\b)(?=.+ to my (?:tasks?|to-?dos?|(?:task |to-?do )?list)$)/i, 'add '],
  [/^(?:set|so|sat|said) (?:a |the )?timer? (?:for|of) (?=(?:\d+|[a-z]+(?:[ -][a-z]+)?) (?:minutes?|hours?|seconds?)$)/i, 'set a timer for '],
  [/^(?:at|and|had|has|i did|i've|i'd|i add|ad) (an?) (?=(?:new )?(?:task|to-?do|expense|note|reminder)\b)/i, 'add $1 '],
  [/^(?:he ate|create|created|creates) (?:a )?(?:tasks?|test) to\b/i, 'create a task to'],
  [/^ipa[id]d? (?=\d[\d,]* ?(?:rupees|rs)\b)/i, 'I paid '],
  [/^(?!.*\b(?:stop|cancel|don'?t|not|no)\b)(?:[a-z']+,? ){0,4}(?:a |the )?timer? (?:of )?for (?=\d+ minutes?$)/i, 'set a timer for '],
  [/^(?:sat|sit|set|said|that'?s?|at)(?: at)? (?:a|the) (?=(?:timer|reminder)\b)/i, 'set a '],
  [/^(?:a|i|as|i've) (?:spent|spun|spanned|spend|span|sent) (?=.*\brup?b?(?:ee|ie)s? (?:on|for|at)\b)/i, 'I spent '],
  [/^a (?:paid|pay|pair of) (?=[₹\d].*\brupees\b)/i, 'I paid '],
  [/\brub(?:ies|y)\b(?= (?:on|for|at|per)\b)/gi, 'rupees'],
  [/^(cancel|remove|set|what|which|show|list)\b(?! is\b)(.*)\b(?:remainder|remander|remunder|remanders|remunders|remainders|remand)(s?)\b/i, '$1$2reminder$3'],
  [/^(mark .+) is (done|complete|completed|finished)$/i, '$1 as $2'],
];
const L = '(?<![\\p{L}\\p{M}])', R = '(?![\\p{L}\\p{M}])';
const INDIC: [RegExp, string][] = ([
  ['रिमांडर|रिमाण्डर|रिमाण्डर|रिमाइडर|रिमैंडर|रीमाइंडर', 'रिमाइंडर'], ['तास्क|टास्कस', 'टास्क'], ['डेलीट|डीलीट', 'डिलीट'], ['टाइम (?:रगाओ|लगाओ)', 'टाइमर लगाओ'], ['सेटिंग्?स? स्कूल', 'सेटिंग्स खोलो'],
  ['(?:जोड़ा|जोरो|जोडा|जोर दो)(?=[।. ]*$)', 'जोड़ो'], ['वारा (?=काम)', 'वाला '], ['(?:खोला|खोड़ो|खोलों)(?=[।. ]*$)', 'खोलो'], ['कैलेंदर|कैलंडर', 'कैलेंडर'],
  ['రిమాండర్|రీమైండర్|రిమైండ్', 'రిమైండర్'], ['రిమాండర్లు|రీమైండర్లు', 'రిమైండర్లు'], ['టామర్|టైమ్ర్|టమర్|టమ్మర్', 'టైమర్'], ['టాస్క్ లు|టాస్ లు|టాస్కు లు', 'టాస్కులు'], ['క్యాలండర్|క్యాలండర|క్యాలెండర', 'క్యాలెండర్'],
  // The recogniser likes to end a sentence as a report: "added" for "add". Never done for "deleted", which may have been "do not delete".
  ['(?<=(?:పని|టాస్క్[\\u200c]?) )జోడించ(?:ింది|ారు)(?=[. ]*$)', 'జోడించు'], ['ఖర్చు చేశారు', 'ఖర్చు చేశాను'], ['(?<=నిమిషాల |గంటల )టైమ్ (?=పెట్ట)', 'టైమర్ '],
] as [string, string][]).map(([a, b]) => [new RegExp(`${L}(?:${a.normalize('NFC')})${/[ $)]$/.test(a) ? '' : R}`, 'gu'), b.normalize('NFC')]);

export function putRight(said: string): string {
  let s = isIndic(said) ? said.normalize('NFC') : said;
  for (const [r, to] of isIndic(said) ? INDIC : EN) s = s.replace(r, to);
  return s;
}
