/**
 * Hindi and Telugu written in English letters ("kal subah 9 baje yaad dilana"), and their words for a time inside an English order
 * ("remind me kal subah 9 baje to call"). Recognisers and keyboards write both. The words become the ones the rules already know, so nothing
 * is decided here. Only for new requests, like misheard.ts: an answer to "Shall I?" is read as it was heard.
 * shortcut: a list of everyday words, not a transliterator. Longer when real requests show what is missing.
 */
import { indicNumbers } from './numbers';

/** One key for the many ways a word is spelled: cheyyi, cheyi; shaam, sham; teen, tin. */
const key = (s: string): string => s.toLowerCase().replace(/aa/g, 'a').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/(?<=[tdkgb])h/g, '').replace(/w/g, 'v').replace(/(.)\1/g, '$1');
const table = (s: string): Map<string, string> => new Map(s.trim().split(/\s*\n\s*|\s*;\s*/).flatMap((x) => { const [native, words] = x.split('='); return words!.split('|').map((v): [string, string] => [v.trim().split(' ').map(key).join(' '), native!.trim()]); }));
const HI = table(`कल=kal; आज=aaj; परसों=parso|parson; सुबह=subah|subha; शाम=shaam|sham; रात=raat; दोपहर=dopahar|dopehar; बजे=baje; बजकर=bajkar; मिनट=minute|minat|minutes; घंटे=ghante|ghanta; दिन=din; बाद=baad; अगले=agle; हफ्ते=hafte; महीने=mahine; तारीख=tareekh|tarikh
 सोमवार=somvaar|somwar; मंगलवार=mangalvaar|mangalwar; बुधवार=budhvaar|budhwar; गुरुवार=guruvaar|guruwar; शुक्रवार=shukravaar|shukrawar|shukrwar; शनिवार=shanivaar|shaniwar; रविवार=ravivaar|raviwar|itwaar
 एक=ek; दो=do; तीन=teen; चार=char|chaar; पाँच=paanch|panch; छह=chhe|chhah|cheh; सात=saat; आठ=aath; नौ=nau; दस=das; ग्यारह=gyarah; बारह=barah; पंद्रह=pandrah; बीस=bees; तीस=tees; पचास=pachaas; सौ=sau; हज़ार=hazaar|hazar; साढ़े=saadhe|sadhe; सवा=sava|sawa; पौने=paune; डेढ़=dedh; ढाई=dhai; आधे=aadhe|adhe
 को=ko; का=ka; की=ki; के=ke; में=mein|me; पर=par|pe; से=se; मुझे=mujhe; मैंने=maine; मेरा=mera; मेरी=meri; मेरे=mere; वाला=wala|waala; वाली=wali; यह=yeh|ye; इसे=ise; सब=sab; सारे=saare
 याद दिलाना=yaad dilana|yaad dilaana; याद दिलाओ=yaad dilao|yaad dila do; जाने=jaane; करने=karne; देने=dene; लेने=lene; लाने=laane; काम=kaam; खर्च=kharch|kharcha; रुपये=rupaye|rupay|rupaiye|rupees; किए=kiye; किया=kiya; हो गया=ho gaya; पूरा=poora|pura
 करो=karo; कर दो=kar do|kardo; कर देना=kar dena; करना=karna; लगाओ=lagao; लगा दो=laga do; खोलो=kholo; खोल दो=khol do; दिखाओ=dikhao; हटाओ=hatao; हटा दो=hata do; जोड़ो=jodo; जोड़ दो=jod do; बदलो=badlo; बदल दो=badal do; आगे बढ़ा दो=aage badha do; बनाओ=banao; लिखो=likho; लिख लो=likh lo; बताओ=batao; मत=mat; नहीं=nahi|nahin; रद्द=radd; बंद=band`);
const TE = table(`రేపు=repu; ఈ రోజు=ee roju|eeroju|e roju; ఎల్లుండి=ellundi; ఉదయం=udayam; సాయంత్రం=sayantram|saayantram; రాత్రి=ratri|raatri; మధ్యాహ్నం=madhyahnam|madyanam; గంటలకు=gantalaku|gantalaki; గంటల=gantala; గంట=ganta; నిమిషాల=nimishala|nimushala; తర్వాత=tarvata|taruvata; రోజుల=rojula; వచ్చే=vache|vacche; వారం=varam|vaaram
 సోమవారం=somavaram; మంగళవారం=mangalavaram; బుధవారం=budhavaram; గురువారం=guruvaram; శుక్రవారం=shukravaram|sukravaram; శనివారం=shanivaram|sanivaram; ఆదివారం=adivaram|aadivaram
 ఒక=oka; రెండు=rendu; మూడు=moodu|mudu; నాలుగు=nalugu|naalugu; ఐదు=aidu|ayidu; ఆరు=aaru; ఏడు=edu|yedu; ఎనిమిది=enimidi; తొమ్మిది=tommidi|thommidi; పది=padi; పదకొండు=padakondu; పన్నెండు=pannendu; ఇరవై=iravai|iravai; వంద=vanda; వందల=vandala; వెయ్యి=veyyi
 నాకు=naku|naaku; నా=naa|na; నేను=nenu; కి=ki; కు=ku; ని=ni; పని=pani; రూపాయలు=rupayalu|roopayalu; ఖర్చు=kharchu|karchu; గుర్తు=gurthu|gurtu; చేయమని=cheyamani|cheyyamani; వెళ్ళమని=vellamani|velamani; చేయాలని=cheyalani; వెళ్ళాలని=vellalani; పూర్తి=poorthi|purti; అయింది=ayindi|ayyindi
 చేయి=cheyi|cheyyi|chey|cheyy; చేయండి=cheyandi|cheyyandi; చేశాను=chesanu|chesaanu; పెట్టాను=pettanu|pettaanu; పెట్టు=pettu; పెట్టండి=pettandi; తెరువు=teruvu|theruvu; చూపించు=chupinchu|choopinchu; తొలగించు=tolaginchu|tholaginchu; మార్చు=marchu|maarchu; చేర్చు=cherchu; జోడించు=jodinchu; రాసుకో=rasuko|raasuko
 చెయ్యకు=cheyaku|cheyyaku; చేయొద్దు=cheyoddu|cheyyoddu; తొలగించకు=tolaginchaku|tholaginchaku; తొలగించొద్దు=tolaginchoddu; వద్దు=vaddu|vadhu`);
/** How an order ends. English sentences do not end like this, so only then are the short words ("do", "me", "par") taken for Hindi or Telugu. */
const ENDS: [Map<string, string>, RegExp][] = [
  [HI, /(?:^| )(?:karo|kardo|(?:kar|laga|kol|hata|jod|badal|bada|dila) do|kar dena|karna|(?:dila|laga|hata|bana|dika)o|dilana|kolo|jodo|badlo|liko|lik lo|kiye|kiya|ho gaya|batao)$/],
  [TE, /(?:^| )(?:cheyi?|cheyandi|chesanu|petu|petandi|petanu|teruvu|cupincu|chupinchu|tolaginchu|marchu|cherchu|jodinchu|rasuko|ayindi|cheyaku|cheyodu|tolaginchaku|tolaginchodu|vadu)$/],
];

const DAY: Record<string, string> = { कल: 'tomorrow', రేపు: 'tomorrow', आज: 'today', 'ఈ రోజు': 'today', परसों: 'day after tomorrow', ఎల్లుండి: 'day after tomorrow' };
const PART: Record<string, string> = { सुबह: 'in the morning', ఉదయం: 'in the morning', दोपहर: 'in the afternoon', మధ్యాహ్నం: 'in the afternoon', शाम: 'in the evening', సాయంత్రం: 'in the evening', रात: 'at night', రాత్రి: 'at night' };
const CLOCK = new Set(['बजे', 'గంటలకు']);
const FRAME = /^(?:(?:please|also|and) )*(?:remind|set|add|move|change|create|make|wake|reschedule|postpone|push|shift)\b/i;

/** The time words of an English order in English. "Kal" may be a person, so it counts only beside another word for a time, or right after "remind me". */
function englishTimes(s: string): string {
  const w = s.split(/\s+/), native = w.map((x) => { const bare = x.replace(/[,.!?]+$/, ''); return HI.get(key(bare)) ?? TE.get(key(bare)) ?? bare; });
  const out: string[] = [], kind = (i: number) => { const x = native[i]; return x === undefined ? '' : Object.hasOwn(DAY, x) ? 'day' : Object.hasOwn(PART, x) ? 'part' : ''; };
  const hourAt = (i: number): string | null => { if (!CLOCK.has(native[i + 1] ?? '')) return null; const n = indicNumbers(`${native[i]} ${native[i + 1]}`).split(' ')[0]!; return /^\d{1,2}(?::\d\d)?$/.test(n) ? n : null; };
  for (let i = 0; i < w.length;) {
    let j = i, day = '', part = '', hour: string | null = null;
    if (kind(j) === 'day') day = DAY[native[j++]!]!;
    if (kind(j) === 'part') part = PART[native[j++]!]!;
    if ((hour = hourAt(j))) j += 2;
    const sure = !!hour || (!!day && !!part) || (j > i && (!/^(?:kal|aaj)$/i.test(w[i]!) || /(?:remind me|reminder|reminder for)$/i.test(out.join(' '))));
    if (j > i && sure) { out.push([day, hour && `at ${hour}`, part].filter(Boolean).join(' ')); i = j; } else out.push(w[i++]!);
  }
  return out.join(' ');
}

export function fromRoman(said: string): string {
  if (FRAME.test(said) && !ENDS.some(([, r]) => r.test(key(said)))) return englishTimes(said);
  const w = said.split(/\s+/), bare = w.map((x) => key(x.replace(/[,.!?]+$/, ''))), line = bare.join(' '), words = ENDS.find(([, r]) => r.test(line))?.[0];
  if (!words) return said;
  const out: string[] = [];
  for (let i = 0; i < w.length;) { const n = [3, 2, 1].find((k) => words.has(bare.slice(i, i + k).join(' '))); out.push(n ? words.get(bare.slice(i, i + n).join(' '))! : w[i]!); i += n ?? 1; }
  return out.join(' ');
}
