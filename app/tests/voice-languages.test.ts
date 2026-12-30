/**
 * Hindi, Telugu and mixed requests, as written text. This shows what the rules do with the words, not how well speech is heard, and the
 * sentences were not checked by native speakers yet (docs/ORIVY_VOICE_EVALUATION.md).
 */
import { describe, expect, it } from 'vitest';
import { Brain, type Turn } from '../core/voice/brain';
import { fromRoman } from '../core/voice/roman';
import { newRepo } from './helpers';

const now = new Date(2026, 11, 28, 10, 0), signal = new AbortController().signal; // a Monday
const TASKS = ['Gym', 'Call the doctor', 'Bank visit', 'Pay electricity bill', 'दूध लाना', 'మందులు కొనాలి'];
async function hear(text: string, x: { askFirst?: boolean } = {}): Promise<{ turn: Turn; brain: Brain; count(): Promise<number> }> {
  const repo = await newRepo(() => now.getTime()), no = async () => true as never;
  for (const title of TASKS) await repo.put('task', null, { title, notes: '', priority: 0, category: '', due_date: '2026-12-30', due_time: '09:00', remind_at: new Date(2026, 11, 30, 9).getTime(), item_id: null, recurrence: null, done_at: null, series_id: null, created_at: now.getTime() });
  const brain = new Brain({ repo, now: () => now, outside: { open: no, record: no, timer: no, dial: no, message: no, share: no, stopListening: no }, ask: async () => ({ content: '', citations: [] }) as never, llm: () => null, events: () => undefined, standing: async () => ({ locked: false, askFirst: !!x.askFirst, currency: 'INR', name: '' }) });
  brain.touched = true; // the microphone was opened by hand
  return { turn: await brain.hear(text, signal), brain, count: () => repo.count('task') };
}
const plan = (t: Turn) => { if (t.type !== 'run' && t.type !== 'confirm') throw new Error(`${t.type}: ${JSON.stringify(t)}`); return t.plan.actions[0]!; };

describe('numbers', () => {
  it.each([
    ['मैंने किराने पर पचहत्तर रुपये खर्च किए', 7500], ['मैंने दवा पर साढ़े तीन सौ रुपये खर्च किए', 35000], ['मैंने पेट्रोल पर डेढ़ हज़ार रुपये खर्च किए', 150000], ['मैंने चाय पर सवा सौ रुपये खर्च किए', 12500], ['मैंने फ़ोन पर बारह हज़ार पाँच सौ रुपये खर्च किए', 1250000],
    ['పాలకు డెబ్బై ఐదు రూపాయలు ఖర్చు చేశాను', 7500], ['కూరగాయలకు మూడు వందల యాభై రూపాయలు ఖర్చు చేశాను', 35000], ['మందులకు నూట ఇరవై రూపాయలు ఖర్చు అయింది', 12000], ['పండ్లకు వేయి రూపాయలు ఖర్చు చేశాను', 100000], ['maine lunch par dhai sau rupaye kharch kiye', 25000], ['lunch ki 250 rupayalu kharchu chesanu', 25000],
  ])('%s', async (text, minor) => { expect(plan((await hear(text)).turn)).toMatchObject({ action: 'record_expense', parameters: { amount_minor: minor } }); });
  it.each([
    // "Dedh" (one and a half) once became five hours: the point of "1.5" was dropped.
    ['डेढ़ घंटे का टाइमर लगाओ', 90], ['ढाई घंटे का टाइमर लगाओ', 150], ['पौन घंटे का टाइमर लगाओ', 45], ['सैंतीस मिनट का टाइमर लगाओ', 37], ['ముప్పావు గంట టైమర్ పెట్టు', 45], ['గంటన్నర టైమర్ పెట్టు', 90], ['పావు గంట టైమర్ పెట్టు', 15], ['అరగంట టైమర్ పెట్టు', 30], ['das minute ka timer lagao', 10], ['padi nimishala timer pettu', 10],
  ])('%s', async (text, minutes) => { expect(plan((await hear(text)).turn)).toEqual({ action: 'set_timer', parameters: { minutes } }); });
});

describe('days', () => {
  it.each([
    ['परसों बैंक जाने की याद दिलाना', '2026-12-30', 'बैंक जाना'], ['पाँच जनवरी को बैंक जाने की याद दिलाना', '2027-01-05', 'बैंक जाना'], ['पंद्रह तारीख को किराया देने की याद दिलाना', '2027-01-15', 'किराया देना'], ['तीस तारीख को किराया देने की याद दिलाना', '2026-12-30', 'किराया देना'],
    ['अगले महीने की पहली तारीख को किराया देने की याद दिलाना', '2027-01-01', 'किराया देना'], ['अगले सोमवार को बैंक जाने की याद दिलाना', '2027-01-04', 'बैंक जाना'],
    ['జనవరి ఐదున బ్యాంకుకు వెళ్ళాలని గుర్తు చేయి', '2027-01-05', 'బ్యాంకుకు వెళ్ళాలి'], ['జనవరి ఇరవై ఐదున బ్యాంకుకు వెళ్ళాలని గుర్తు చేయి', '2027-01-25', 'బ్యాంకుకు వెళ్ళాలి'], ['పదిహేనో తేదీన అద్దె కట్టాలని గుర్తు చేయి', '2027-01-15', 'అద్దె కట్టాలి'], ['ఇరవై ఐదో తేదీన అద్దె కట్టాలని గుర్తు చేయి', '2027-01-25', 'అద్దె కట్టాలి'], ['ఎల్లుండి అద్దె కట్టాలని గుర్తు చేయి', '2026-12-30', 'అద్దె కట్టాలి'],
  ])('%s', async (text, due_date, title) => { expect(plan((await hear(text)).turn)).toMatchObject({ action: 'create_task', parameters: { title, due_date, due_time: null } }); });
});

describe('clock times', () => {
  it.each([
    ['कल सुबह साढ़े सात बजे दवा लेने की याद दिलाना', '2026-12-29', '07:30'], ['आज शाम सवा पाँच बजे दवा लेने की याद दिलाना', '2026-12-28', '17:15'], ['कल पौने नौ बजे दवा लेने की याद दिलाना', '2026-12-29', '08:45'],
    // Once 10:30 in the morning: the word for the night was not looked at when the time had minutes.
    ['आज रात साढ़े दस बजे दवा लेने की याद दिलाना', '2026-12-28', '22:30'], ['शाम सात बजकर बीस मिनट पर दवा लेने की याद दिलाना', '2026-12-28', '19:20'], ['डेढ़ बजे दवा लेने की याद दिलाना', '2026-12-28', '13:30'], ['डेढ़ घंटे बाद दवा लेने की याद दिलाना', '2026-12-28', '11:30'],
    ['రేపు ఉదయం ఏడున్నరకు మందు వేసుకోమని గుర్తు చేయి', '2026-12-29', '07:30'], ['ఈ రోజు సాయంత్రం ఐదుంబావుకు మందు వేసుకోమని గుర్తు చేయి', '2026-12-28', '17:15'], ['రేపు ఉదయం పావు తక్కువ తొమ్మిదికి మందు వేసుకోమని గుర్తు చేయి', '2026-12-29', '08:45'], ['రేపు ఉదయం ఏడు గంటల ఇరవై నిమిషాలకు మందు వేసుకోమని గుర్తు చేయి', '2026-12-29', '07:20'], ['రేపు ఉదయం తొమ్మిదికి మందు వేసుకోమని గుర్తు చేయి', '2026-12-29', '09:00'],
    ['kal subah 9 baje doctor ko call karne ki yaad dilana', '2026-12-29', '09:00'], ['repu udayam 9 gantalaku doctor ki call cheyamani gurthu cheyi', '2026-12-29', '09:00'], ['remind me kal subah nau baje to call the doctor', '2026-12-29', '09:00'], ['remind me कल सुबह 9 बजे to call the doctor', '2026-12-29', '09:00'], ['set a reminder for repu at 9 to call the doctor', '2026-12-29', '09:00'], ['कल 5 pm पर meeting का reminder set करो', '2026-12-29', '17:00'],
  ])('%s', async (text, due_date, due_time) => { const a = plan((await hear(text)).turn); expect(a).toMatchObject({ action: 'create_reminder', parameters: { due_date, due_time } }); expect((a.parameters as { title: string }).title).not.toMatch(/\d|baje|kal|repu|బావు|న్నర/); });
});

describe('changing what is there', () => {
  it.each([
    ['जिम का रिमाइंडर शाम सात बजे कर दो', '2026-12-30', '19:00'], ['जिम का समय बदलकर आठ बजे कर दो', '2026-12-30', '08:00'], ['जिम वाला काम परसों कर दो', '2026-12-30', null], ['डॉक्टर का काम शुक्रवार तक टाल दो', '2027-01-01', null],
    ['జిమ్ రిమైండర్ సాయంత్రం ఏడు గంటలకు మార్చు', '2026-12-30', '19:00'], ['జిమ్ పని ఎల్లుండికి మార్చు', '2026-12-30', null], ['డాక్టర్ పని శుక్రవారానికి వాయిదా వేయి', '2027-01-01', null], ['gym task ko kal kar do', '2026-12-29', null],
  ])('%s', async (text, due_date, due_time) => { const { turn } = await hear(text); expect(turn.type).toBe('run'); expect(plan(turn)).toMatchObject({ action: 'reschedule_task', parameters: { due_date, due_time } }); });
  it.each([
    ['Push the gym reminder back by one hour', '10:00'], ['Move the gym an hour later', '10:00'], ['Move the gym 30 minutes earlier', '08:30'], ['Postpone the gym by two days', '09:00', '2027-01-01'], ['जिम का रिमाइंडर एक घंटा आगे बढ़ा दो', '10:00'], ['जिम वाला काम एक घंटा पहले कर दो', '08:00'], ['जिम का काम दो दिन आगे बढ़ा दो', '09:00', '2027-01-01'], ['జిమ్ రిమైండర్ ఒక గంట వెనక్కి జరుపు', '10:00'], ['జిమ్ పని రెండు రోజులు వాయిదా వేయి', '09:00', '2027-01-01'],
  ])('%s: asks, with the new time in the question', async (text, due_time, due_date = '2026-12-30') => { const { turn } = await hear(text); expect(turn).toMatchObject({ type: 'confirm', question: expect.stringContaining('Gym') }); expect(plan(turn)).toMatchObject({ action: 'reschedule_task', parameters: { due_date, due_time } }); });
  it.each([['जिम का नाम बदलकर योगा कर दो', 'योगा'], ['జిమ్ పేరు యోగా అని మార్చు', 'యోగా']])('%s', async (text, to) => { expect(plan((await hear(text)).turn)).toMatchObject({ action: 'rename_task', parameters: { title: 'Gym', to } }); });
  it.each(['नया रिमाइंडर लगाओ', 'కొత్త రిమైండర్ పెట్టు'])('%s: asks what about', async (text) => { expect((await hear(text)).turn).toMatchObject({ type: 'reply', reply: { say: expect.stringMatching(/किस बात|దేని గురించి/) } }); });
});

describe('a task that was written in another language', () => {
  it.each([['delete the milk task', 'दूध लाना'], ['दवा वाला काम हटाओ', 'మందులు కొనాలి'], ['కరెంట్ బిల్లు పని తొలగించు', 'Pay electricity bill'], ['बिजली का बिल वाला काम हटाओ', 'Pay electricity bill'], ['పాల పని తొలగించు', 'दूध लाना'], ['डॉक्टर वाला काम हटाओ', 'Call the doctor']])('%s: is found, and asked about before it goes', async (text, title) => {
    const { turn, count } = await hear(text);
    expect(turn).toMatchObject({ type: 'confirm', question: expect.stringContaining(title) }); expect(await count()).toBe(TASKS.length);
  });
});

describe('the answer comes in the language of the request', () => {
  const own = { hi: /[\u0900-\u097F]/, te: /[\u0C00-\u0C7F]/ };
  it.each([['मेरा gym task complete करो', 'hi'], ['నా gym task complete చేయి', 'te'], ['gym task delete karo', 'hi'], ['gym task delete cheyi', 'te'], ['mark the gym task as done', 'en']] as const)('%s', async (text, lang) => { const { turn } = await hear(text); expect(turn.type === 'run' || turn.type === 'confirm' ? turn.plan.lang : '').toBe(lang); });
  it.each([['9876543210 पर कॉल करो', 'hi'], ['9876543210 కి కాల్ చేయి', 'te']] as const)('%s: the question names the number, without English around it', async (text, lang) => { const { turn } = await hear(text); if (turn.type !== 'confirm') throw new Error(turn.type); expect(turn.question).toContain('9876543210'); expect(turn.question).toMatch(own[lang]); expect(turn.question).not.toMatch(/[a-z]{3}/i); });
  it.each([['జిమ్ పేరు యోగా అని మార్చు', 'యోగా'], ['जिम का नाम बदलकर योगा कर दो', 'योगा'], ['टाइमर लगाओ दस मिनट का', '10 मिनट']])('%s: the question says what will be there', async (text, part) => { const { turn } = await hear(text, { askFirst: true }); expect(turn).toMatchObject({ type: 'confirm', question: expect.stringContaining(part) }); });
  it.each([['सुप्रभात', 'hi'], ['శుభోదయం', 'te']] as const)('%s: the day in that language', async (text, lang) => { const { turn, brain } = await hear(text); if (turn.type !== 'run') throw new Error(turn.type); const r = await brain.run(turn.plan, signal); expect(r.say).toMatch(own[lang]); expect(r.say).not.toMatch(/[a-z]/i); });
});

describe('English letters', () => {
  it.each(['remind me to call Kal', 'play some music for me', 'what do I do today', 'make a note that the band is good', 'add a task to call the doctor', 'I paid 200 rupees for lunch', 'do it', 'no', 'cancel', 'move the gym to Friday', 'So what do you do'])('%s: stays English', (s) => { expect(fromRoman(s)).toBe(s); });
  it.each(['gym task mat hatao', 'gym task delete mat karo', 'gym task delete cheyyaku', 'gym pani tolaginchaku', 'gym pani tholaginchoddu'])('%s: deletes nothing and asks nothing', async (text) => { const { turn } = await hear(text); expect(turn.type).not.toBe('confirm'); if (turn.type === 'run') expect(turn.plan.actions[0]!.action).toBe('answer'); });
});
