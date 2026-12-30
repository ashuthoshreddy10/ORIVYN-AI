/** What Orivy says, in the language it was spoken to in. Short, because it is heard and not read. */
import { addDays, fromIso, sayDate } from '../dates';
import type { Language } from '../language';
import { specOf, type ActionName } from './actions';
import { sayTime } from './when';

export function sayWhen(date: string | null, time: string | null, today: string, lang: Language): string {
  if (lang === 'en') return [date && (date === today || date === addDays(today, 1) ? sayDate(date, today) : `on ${sayDate(date, today)}`), time && `at ${sayTime(time)}`].filter(Boolean).join(' ');
  const near = { hi: ['आज', 'कल'], te: ['ఈ రోజు', 'రేపు'] }[lang];
  const day = !date ? '' : date === today ? near[0]! : date === addDays(today, 1) ? near[1]! : fromIso(date).toLocaleDateString(lang, { day: 'numeric', month: 'long' });
  const h = time ? Number(time.slice(0, 2)) : 0, m = time?.slice(3), clock = `${h % 12 || 12}${m === '00' ? '' : `:${m}`}`;
  const part = h < 4 ? 3 : h < 12 ? 0 : h < 16 ? 1 : h < 20 ? 2 : 3;
  const at = !time ? '' : lang === 'hi' ? `${['सुबह', 'दोपहर', 'शाम', 'रात'][part]} ${clock} बजे` : `${['ఉదయం', 'మధ్యాహ్నం', 'సాయంత్రం', 'రాత్రి'][part]} ${clock} గంటలకు`;
  return [day, at].filter(Boolean).join(' ');
}

type Say = Record<Language, string>;
const P = {
  task: { en: 'Added: {t}{w}.', hi: 'जोड़ दिया: {t}{w}।', te: 'చేర్చాను: {t}{w}.' },
  reminder: { en: "I'll remind you{w}: {t}.", hi: 'याद दिलाऊँगा{w}: {t}।', te: 'గుర్తు చేస్తాను{w}: {t}.' },
  when: { en: 'When should I remind you?', hi: 'कब याद दिलाऊँ?', te: 'ఎప్పుడు గుర్తు చేయాలి?' },
  onWhat: { en: 'What was it for?', hi: 'यह किस चीज़ पर था?', te: 'దేనికి ఖర్చు చేశారు?' },
  what: { en: 'What should I remind you about?', hi: 'किस बात की याद दिलाऊँ?', te: 'దేని గురించి గుర్తు చేయాలి?' },
  moved: { en: 'Moved{w}: {t}.', hi: 'बदल दिया{w}: {t}।', te: 'మార్చాను{w}: {t}.' },
  renamed: { en: 'Changed to: {t}.', hi: 'बदल दिया: {t}।', te: 'మార్చాను: {t}.' },
  completed: { en: 'Done: {t}.', hi: 'पूरा हुआ: {t}।', te: 'పూర్తయింది: {t}.' },
  unreminded: { en: 'No more reminder for: {t}.', hi: 'अब याद नहीं दिलाऊँगा: {t}।', te: 'ఇక గుర్తు చేయను: {t}.' },
  renews: { en: '{t} renews{w}', hi: '{t} का नवीनीकरण{w}', te: '{t} రెన్యూవల్{w}' },
  dayFree: { en: 'Nothing is due today.', hi: 'आज कोई काम बाकी नहीं है।', te: 'ఈ రోజు పనులేమీ లేవు.' },
  dayDue: { en: 'Due today: {t}.', hi: 'आज के काम: {t}।', te: 'ఈ రోజు పనులు: {t}.' },
  dayLate: { en: 'Overdue: {t}.', hi: 'देर हो चुकी है: {t}।', te: 'ఆలస్యమైనవి: {t}.' },
  dayEvents: { en: 'Calendar: {t}.', hi: 'कैलेंडर में: {t}।', te: 'క్యాలెండర్‌లో: {t}.' },
  noted: { en: 'Noted.', hi: 'लिख लिया।', te: 'రాసుకున్నాను.' },
  spent: { en: 'Recorded {t}.', hi: 'खर्च लिख लिया: {t}।', te: 'ఖర్చు రాశాను: {t}.' },
  deleted: { en: 'Deleted: {t}.', hi: 'हटा दिया: {t}।', te: 'తొలగించాను: {t}.' },
  undone: { en: 'Undone.', hi: 'वापस कर दिया।', te: 'రద్దు చేశాను.' },
  nothingToUndo: { en: 'There is nothing to undo.', hi: 'वापस करने को कुछ नहीं है।', te: 'రద్దు చేయడానికి ఏమీ లేదు.' },
  cancelled: { en: 'Cancelled.', hi: 'रद्द कर दिया।', te: 'వద్దని వదిలేశాను.' },
  welcome: { en: "You're welcome.", hi: 'कोई बात नहीं।', te: 'పర్వాలేదు.' },
  unheard: { en: "I didn't catch that.", hi: 'मैं सुन नहीं पाया।', te: 'నాకు వినిపించలేదు.' },
  askTask: { en: 'Add “{t}”{w}?', hi: '“{t}”{w} जोड़ दूँ?', te: '“{t}”{w} చేర్చనా?' },
  askReminder: { en: 'Remind you{w}: {t}?', hi: '{w} याद दिलाऊँ: {t}?', te: '{w} గుర్తు చేయనా: {t}?' },
  askMove: { en: 'Move “{t}”{w}?', hi: '“{t}”{w} पर बदल दूँ?', te: '“{t}”{w} కి మార్చనా?' },
  askDelete: { en: 'Delete “{t}”?', hi: '“{t}” हटा दूँ?', te: '“{t}” తొలగించనా?' },
  askExpense: { en: 'Record {t}?', hi: 'यह खर्च लिख दूँ: {t}?', te: 'ఈ ఖర్చు రాయనా: {t}?' },
  askAnswer: { en: 'Look for “{t}” in what you saved?', hi: 'सहेजी हुई चीज़ों में “{t}” ढूँढूँ?', te: 'మీరు దాచినవాటిలో “{t}” వెతకనా?' },
  askOther: { en: '{t} Shall I go ahead?', hi: '{t} आगे बढ़ूँ?', te: '{t} చేయనా?' },
  which: { en: 'Which one? {t}', hi: 'कौन सा? {t}', te: 'ఏది? {t}' },
  noTask: { en: "I couldn't find that task.", hi: 'वह काम नहीं मिला।', te: 'ఆ పని కనిపించలేదు.' },
  noItem: { en: "I couldn't find that in what you saved.", hi: 'सहेजी हुई चीज़ों में वह नहीं मिला।', te: 'మీరు దాచినవాటిలో అది కనిపించలేదు.' },
  unlock: { en: 'Unlock it first, then ask again.', hi: 'पहले अनलॉक करें, फिर पूछें।', te: 'ముందు అన్‌లాక్ చేసి, తర్వాత అడగండి.' },
  tap: { en: 'It is ready. Tap the notification to open it.', hi: 'तैयार है। खोलने के लिए सूचना दबाएँ।', te: 'సిద్ధంగా ఉంది. తెరవడానికి నోటిఫికేషన్ నొక్కండి.' },
  noEngine: { en: 'I cannot turn speech into words yet. Open voice settings to set it up.', hi: 'अभी मैं आवाज़ को शब्दों में नहीं बदल सकता। वॉइस सेटिंग खोलें।', te: 'మాటలను ఇంకా రాయలేను. వాయిస్ సెట్టింగ్స్ తెరవండి.' },
  never: { en: "I can't move money. You can do that in your bank's own app.", hi: 'मैं पैसे नहीं भेज सकता। यह अपने बैंक के ऐप में करें।', te: 'నేను డబ్బు పంపలేను. అది మీ బ్యాంకు యాప్‌లో చేయండి.' },
  past: { en: 'That time has already passed. Which time do you mean?', hi: 'वह समय निकल चुका है। कौन सा समय?', te: 'ఆ సమయం దాటిపోయింది. ఏ సమయం?' },
  sayIt: { en: 'Say “{t}”, or tap.', hi: '“{t}” कहिए, या दबाएँ।', te: '“{t}” అని చెప్పండి, లేదా నొక్కండి.' },
  tapIt: { en: 'Only a tap on the screen counts for this.', hi: 'इसके लिए स्क्रीन पर दबाना ज़रूरी है।', te: 'దీనికి స్క్రీన్ మీద నొక్కాలి.' },
  tapUndo: { en: 'Tap Undo on the screen to take it back.', hi: 'वापस करने के लिए स्क्रीन पर Undo दबाएँ।', te: 'రద్దు చేయడానికి స్క్రీన్ మీద Undo నొక్కండి.' },
  askMany: { en: 'This changes {t} things at once. Shall I go ahead?', hi: 'इससे {t} चीज़ें एक साथ बदलेंगी। क्या करूँ?', te: 'దీనితో ఒకేసారి {t} మారతాయి. చేయాలా?' },
  notByVoice: { en: "I don't delete notes or documents by voice. Open it, and delete it there.", hi: 'मैं नोट या दस्तावेज़ आवाज़ से नहीं हटाता। उसे खोलें और वहीं हटाएँ।', te: 'నోట్స్ లేదా పత్రాలను నేను మాటతో తొలగించను. దాన్ని తెరిచి అక్కడే తొలగించండి.' },
  leftAlone: { en: 'All right, I am leaving it as it is.', hi: 'ठीक है, मैं कुछ नहीं बदल रहा।', te: 'సరే, నేను ఏమీ మార్చడం లేదు.' },
  failed: { en: 'That did not work, and nothing was changed.', hi: 'यह नहीं हो पाया। कुछ बदला नहीं है।', te: 'అది జరగలేదు. ఏమీ మారలేదు.' },
  noWords: { en: 'What you said could not be written down. Check Orivy Voice in Settings, then try again.', hi: 'आपकी बात लिखी नहीं जा सकी। सेटिंग में Orivy Voice देखें, फिर कोशिश करें।', te: 'మీరు చెప్పింది రాయలేకపోయాను. సెట్టింగ్స్‌లో Orivy Voice చూసి, మళ్లీ ప్రయత్నించండి.' },
  noMic: { en: 'The microphone did not answer. Another app may be using it.', hi: 'माइक से जवाब नहीं मिला। शायद कोई दूसरा ऐप उसे इस्तेमाल कर रहा है।', te: 'మైక్ స్పందించలేదు. వేరే యాప్ దాన్ని వాడుతూ ఉండవచ్చు.' },
  tryAgain: { en: 'That did not work. Please say it again.', hi: 'यह नहीं हो पाया। कृपया फिर से बोलें।', te: 'అది జరగలేదు. దయచేసి మళ్లీ చెప్పండి.' },
  tooLong: { en: 'That took too long. Look whether it was done before you ask again.', hi: 'इसमें बहुत समय लगा। दोबारा कहने से पहले देख लें कि काम हुआ या नहीं।', te: 'చాలా సమయం పట్టింది. మళ్లీ అడిగే ముందు అది జరిగిందో లేదో చూడండి.' },
  off: { en: 'Hey Orivy is off. The microphone is closed.', hi: 'सुनना बंद कर दिया। माइक बंद है।', te: 'వినడం ఆపేశాను. మైక్ ఆఫ్‌లో ఉంది.' },
  opening: { en: 'Opening {t}.', hi: '{t} खोल रहा हूँ।', te: '{t} తెరుస్తున్నాను.' },
  timer: { en: 'Timer started: {t}.', hi: 'टाइमर शुरू: {t}।', te: 'టైమర్ మొదలైంది: {t}.' },
  dialling: { en: 'The number is in the dialler. Press call when you are ready.', hi: 'नंबर डायलर में है। कॉल आप दबाएँ।', te: 'నంబర్ డయలర్‌లో ఉంది. కాల్ మీరు నొక్కండి.' },
  message: { en: 'The text is in your messages app. You choose who gets it and press send.', hi: 'संदेश तैयार है। भेजना आप दबाएँ।', te: 'సందేశం సిద్ధంగా ఉంది. పంపడం మీరు నొక్కండి.' },
  share: { en: 'Choose who to share it with.', hi: 'चुनें किसे भेजना है।', te: 'ఎవరికి పంపాలో ఎంచుకోండి.' },
  noReminders: { en: 'No reminders are set.', hi: 'कोई रिमाइंडर नहीं है।', te: 'రిమైండర్లు ఏవీ లేవు.' },
  help: {
    en: 'You can say: remind me to call the bank tomorrow at 9. What do I have to do today? Find my lease. I spent 250 rupees on lunch. Move it to Friday. Undo. Or ask about anything you saved.',
    hi: 'आप कह सकते हैं: कल सुबह 9 बजे बैंक को फ़ोन करना याद दिलाना। आज मुझे क्या करना है? या किसी भी सहेजी हुई चीज़ के बारे में पूछें।',
    te: 'మీరు ఇలా చెప్పవచ్చు: రేపు ఉదయం 9 గంటలకు బ్యాంకుకు ఫోన్ చేయాలని గుర్తు చెయ్యి. ఈ రోజు నేను ఏం చేయాలి? లేదా దాచినవాటి గురించి ఏదైనా అడగండి.',
  },
  nothingToRepeat: { en: "I haven't said anything yet.", hi: 'मैंने अभी कुछ नहीं कहा।', te: 'నేను ఇంకా ఏమీ చెప్పలేదు.' },
} satisfies Record<string, Say>;
export type Phrase = keyof typeof P;
/** What is about to happen, for "Shall I?". A question that is not understood cannot be answered, so it is in the person's own language. */
const ABOUT: Partial<Record<ActionName, Record<Exclude<Language, 'en'>, string>>> = {
  cancel_reminder: { hi: 'यह रिमाइंडर हटाना है', te: 'ఈ రిమైండర్ తీసేయాలి' }, renewal_reminder: { hi: 'नवीनीकरण की याद दिलाना बदलना है', te: 'రెన్యూవల్ రిమైండర్ మార్చాలి' }, rename_task: { hi: 'काम का नाम बदलना है', te: 'పని పేరు మార్చాలి' },
  complete_task: { hi: 'यह काम पूरा हुआ लिखना है', te: 'ఈ పని పూర్తయిందని రాయాలి' }, save_note: { hi: 'यह नोट लिखना है', te: 'ఈ నోట్ రాయాలి' }, set_timer: { hi: 'टाइमर लगाना है', te: 'టైమర్ పెట్టాలి' }, start_recording: { hi: 'रिकॉर्डिंग शुरू करनी है', te: 'రికార్డింగ్ మొదలుపెట్టాలి' },
  dial: { hi: 'यह नंबर डायलर में खोलना है, कॉल आप दबाएँगे', te: 'ఈ నంబర్ డయలర్‌లో తెరవాలి, కాల్ మీరే నొక్కాలి' }, write_message: { hi: 'यह संदेश तैयार करना है, भेजेंगे आप', te: 'ఈ సందేశం సిద్ధం చేయాలి, పంపేది మీరే' }, share_item: { hi: 'यह शेयर करना है, किसे भेजना है आप चुनेंगे', te: 'ఇది షేర్ చేయాలి, ఎవరికో మీరే ఎంచుకుంటారు' },
};
export const about = (a: ActionName, lang: Language): string => (lang === 'en' ? null : ABOUT[a]?.[lang]) ?? specOf(a).about;
/** What a person has to say to agree to a change. answers.ts takes exactly these, and little else. */
export const AGREE: Partial<Record<ActionName, Say>> = {
  create_task: { en: 'Yes, add it', hi: 'हाँ, जोड़ दो', te: 'అవును, చేర్చు' }, create_reminder: { en: 'Yes, remind me', hi: 'हाँ, याद दिलाना', te: 'అవును, గుర్తు చెయ్యి' }, set_reminder: { en: 'Yes, remind me', hi: 'हाँ, याद दिलाना', te: 'అవును, గుర్తు చెయ్యి' },
  cancel_reminder: { en: 'Yes, remove it', hi: 'हाँ, हटा दो', te: 'అవును, తీసెయ్యి' }, renewal_reminder: { en: 'Yes, change it', hi: 'हाँ, बदल दो', te: 'అవును, మార్చు' }, reschedule_task: { en: 'Yes, move it', hi: 'हाँ, बदल दो', te: 'అవును, మార్చు' },
  rename_task: { en: 'Yes, change it', hi: 'हाँ, बदल दो', te: 'అవును, మార్చు' }, complete_task: { en: 'Yes, mark it done', hi: 'हाँ, पूरा हुआ', te: 'అవును, పూర్తయింది' }, save_note: { en: 'Yes, save it', hi: 'हाँ, लिख लो', te: 'అవును, రాయి' },
  answer: { en: 'Yes, look it up', hi: 'हाँ, ढूँढो', te: 'అవును, వెతుకు' }, record_expense: { en: 'Yes, record it', hi: 'हाँ, लिख लो', te: 'అవును, రాయి' }, set_timer: { en: 'Yes, start it', hi: 'हाँ, शुरू करो', te: 'అవును, మొదలుపెట్టు' },
};
export const howToAgree = (a: ActionName, tap: boolean, lang: Language): string => (tap || !AGREE[a] ? phrase('tapIt', lang) : phrase('sayIt', lang, { t: AGREE[a][lang] }));
/** "90 min" for the voice of each language. */
export function sayMinutes(m: number, lang: Language): string {
  const [n, u] = m >= 60 && m % 60 === 0 ? [m / 60, 0] : m < 1 ? [Math.round(m * 60), 2] : [Math.round(m * 10) / 10, 1];
  return `${n} ${{ en: [n === 1 ? 'hour' : 'hours', n === 1 ? 'minute' : 'minutes', 'seconds'], hi: [n === 1 ? 'घंटा' : 'घंटे', 'मिनट', 'सेकंड'], te: [n === 1 ? 'గంట' : 'గంటలు', n === 1 ? 'నిమిషం' : 'నిమిషాలు', 'సెకన్లు'] }[lang][u]}`;
}
/** Fills in a phrase. `w` is a time and gets a space before it when there is one. */
export const phrase = (key: Phrase, lang: Language, fill: { t?: string; w?: string } = {}): string =>
  P[key][lang].replace('{t}', () => fill.t ?? '').replace('{w}', () => (fill.w ? ` ${fill.w}` : '')).replace(/\s+/g, ' ').trim();

/** An answer on the screen may be long; aloud it is its first lines, and says that there is more. Sources and marks are not read out. */
export function forEar(content: string, lang: Language, max = 420): string {
  const plain = content.replace(/\s*\[\d+\]/g, '').replace(/\*\*/g, ''), lines = plain.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const items = lines.filter((l) => /^[-*•]\s/.test(l)), kept: string[] = [];
  let seen = 0;
  for (const l of lines) { if (/^[-*•]\s/.test(l) && ++seen > 4) continue; kept.push(l.replace(/^[-*•]\s+/, '')); }
  let out = kept.map((l) => (/[.!?:।]$/.test(l) ? l : `${l}.`)).join(' '), cut = items.length > 4;
  if (out.length > max) { const end = Math.max(out.lastIndexOf('. ', max), out.lastIndexOf('। ', max), out.lastIndexOf('? ', max)); out = end > 80 ? out.slice(0, end + 1) : `${out.slice(0, max).replace(/\s+\S*$/, '')}…`; cut = true; }
  return cut ? `${out} ${{ en: 'The rest is on the screen.', hi: 'बाकी स्क्रीन पर है।', te: 'మిగతాది స్క్రీన్‌పై ఉంది.' }[lang]}` : out;
}
