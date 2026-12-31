import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Answer } from '../core/assistant';
import type { LLMProvider } from '../core/ai';
import { ACTIONS, checkAction, type ActionName, type VoiceAction } from '../core/voice/actions';
import { Brain, movedReminder, type Outside, type Reply, type Turn } from '../core/voice/brain';
import { cleanHeard, smallTalk } from '../core/voice/intent';
import { forEar } from '../core/voice/phrases';
import { judge, type Standing } from '../core/voice/policy';
import { VoiceSession, type Ears, type Options, type View } from '../core/voice/session';
import { ACTIVE, next, STATES, type VoiceEvent } from '../core/voice/states';
import { indicNumbers } from '../core/voice/numbers';
import { HINT } from '../core/voice/hint';
import { putRight } from '../core/voice/misheard';
import { soundsAlike } from '../core/voice/sounds';
import { amountsInDigits, findWhen } from '../core/voice/when';
import { fromIso } from '../core/dates';
import type { Repo } from '../core/repo';
import type { Task } from '../core/schema';
import { planReminders } from '../core/tasks';
import { newRepo, note } from './helpers';

const now = new Date(2026, 11, 27, 10, 0); // a Sunday
const ID = 'abcdefgh-1234';
const free: Standing = { locked: false, touched: true };

describe('the network for the phrase', () => {
  const native = join(__dirname, '../modules/orivyn-native'), model = readFileSync(join(native, 'ios/hey_orivy.bin'));
  it('is the same one on both phones, and small', () => {
    expect(readFileSync(join(native, 'android/src/main/res/raw/hey_orivy.bin')).equals(model)).toBe(true);
    expect(model.readInt32LE(0)).toBe(0x4b57524f);
    expect(model.length).toBeLessThan(1_500_000);
  });
  it('comes with numbers to test against that contain the phrase', () => {
    const want = JSON.parse(readFileSync(join(native, 'wake-test/expected.json'), 'utf8')) as { wake: number[]; speech: number[] };
    expect(Math.max(...want.wake)).toBeGreaterThan(0.8);
    expect(want.speech).toHaveLength(want.wake.length);
  });
});

describe('amounts as they are said', () => {
  it.each([
    ['two hundred and fifty rupees on lunch', '250 rupees on lunch'], ['200 and 50 rupees', '250 rupees'], ['two hundred fifty', '250'], ['one thousand two hundred', '1200'], ['2 thousand 5 hundred', '2500'],
    ['a hundred and twenty five', '125'], ['1 lakh', '100000'], ['one lakh twenty thousand', '120000'], ['twenty-five dollars', '25 dollars'], ['seventy eight', '78'], ['eighty', '80'],
    ['250 rupees on lunch', '250 rupees on lunch'], ['1,200 rupees', '1,200 rupees'], ['lunch for two 250 rupees', 'lunch for two 250 rupees'], ['coffee and cake', 'coffee and cake'], ['a coffee', 'a coffee'], ['99.50 euros', '99.50 euros'],
  ])('%s', (said, want) => expect(amountsInDigits(said)).toBe(want));
});

describe('numbers as they are said in Hindi and Telugu', () => {
  it.each([
    ['लंच पर दो सौ पचास रुपये', 'लंच पर 250 रुपये'], ['साढ़े तीन सौ रुपये', '350 रुपये'], ['डेढ़ सौ रुपये', '150 रुपये'], ['सवा सौ', '125'], ['पौने दो सौ रुपये', '175 रुपये'], ['ढाई हज़ार', '2500'], ['एक लाख बीस हज़ार पाँच सौ', '120500'], ['पच्चीस मिनट', '25 मिनट'],
    ['साढ़े पाँच बजे', '5:30 बजे'], ['डेढ़ बजे', '1:30 बजे'], ['2 हज़ार 5 सौ', '2500'], ['3 सौ रुपये', '300 रुपये'], ['ఇరవై ఐదు నిమిషాల', '25 నిమిషాల'], ['రెండు వందల యాభై రూపాయలు', '250 రూపాయలు'], ['నూట యాభై రూపాయలు', '150 రూపాయలు'], ['వెయ్యి రూపాయలు', '1000 రూపాయలు'],
    ['రెండు వేల ఐదు వందల రూపాయలు', '2500 రూపాయలు'], ['ఐదున్నర గంటలకు', '5:30 గంటలకు'], ['ఒకటిన్నర గంటల టైమర్', '1.5 గంటల టైమర్'],
    // "दो" is also "give", "एक" and "ఒక" are also "a".
    ['काम कर दो', 'काम कर दो'], ['एक नोट लिखो', 'एक नोट लिखो'], ['ఒక పని జోడించు', 'ఒక పని జోడించు'],
  ])('%s', (said, want) => expect(indicNumbers(said)).toBe(want));
  it('knows an English name in another script, and does not mix up others', () => {
    for (const [a, b] of [['bank', 'बैंक'], ['bank', 'బ్యాంక్'], ['gym', 'जिम'], ['gym', 'జిమ్'], ['dentist', 'डेंटिस्ट'], ['meeting', 'మీటింగ్'], ['doctor', 'डॉक्टर'], ['call', 'कॉल'], ['bus', 'बस'], ['passport', 'పాస్‌పోర్ట్']] as const) expect(soundsAlike(a, b), `${a} ${b}`).toBe(true);
    for (const [a, b] of [['bank', 'बैग'], ['rent', 'रंग'], ['gym', 'जाम'], ['card', 'कार'], ['bank', 'bank'], ['milk', 'मिला']] as const) expect(soundsAlike(a, b), `${a} ${b}`).toBe(false);
  });
});

describe('the hint for the recogniser', () => {
  it('is the same on the phone and on the hub, and has no word that deletes', () => {
    const hub = readFileSync(join(__dirname, '../../hub/orivyn/parse.py'), 'utf8');
    for (const t of Object.values(HINT)) { expect(hub).toContain(JSON.stringify(t)); expect(t).not.toMatch(/delete|remove|cancel|हटा|मिटा|रद्द|डिलीट/i); }
  });
});

describe('words that sound alike', () => {
  it.each([
    ['at a task to renew my passport', 'add a task to renew my passport'], ['mind me on Friday at 5', 'remind me on Friday at 5'], ['a paid 1,200 rupees for groceries', 'I paid 1,200 rupees for groceries'], ['I sent 340 rupees on petrol', 'I spent 340 rupees on petrol'],
    ['Cancel the remainder to buy milk', 'Cancel the reminder to buy milk'], ['Mark the dentist task is done', 'Mark the dentist task as done'], ['रेंट एग्रीमेंट का रिमांडर हटा दो', 'रेंट एग्रीमेंट का रिमाइंडर हटा दो'], ['పాస్‌పోర్ట్ పని జోడించింది', 'పాస్‌పోర్ట్ పని జోడించు'],
    // Money that somebody was sent is no spending, a report of a deletion is no order, and other sentences stay.
    ['I sent 340 rupees to Ravi', 'I sent 340 rupees to Ravi'], ['జిమ్ పని తొలగించింది', 'జిమ్ పని తొలగించింది'], ['What is the remainder of the loan?', 'What is the reminder of the loan?'.replace('reminder', 'remainder')], ['at a party on Friday', 'at a party on Friday'],
  ])('%s', (heard, want) => expect(putRight(heard)).toBe(want));
});

describe('times as they are said', () => {
  const cases: [string, string | null, string | null, string][] = [
    ['call the bank tomorrow at 9', '2026-12-28', '09:00', 'call the bank'],
    ['call the bank tomorrow at nine a.m.', '2026-12-28', '09:00', 'call the bank'],
    ['tomorrow at 5 to call mum', '2026-12-28', '17:00', 'to call mum'],
    ['at 9 PM take the medicine', '2026-12-27', '21:00', 'take the medicine'],
    ['at 9 take the medicine', '2026-12-27', '21:00', 'take the medicine'], // nine this morning has passed
    ['at 11 call Ravi', '2026-12-27', '11:00', 'call Ravi'],
    ['at 6 AM go running', '2026-12-28', '06:00', 'go running'],
    ['at half past five pick up Asha', '2026-12-27', '17:30', 'pick up Asha'],
    ['quarter to eight in the morning leave', '2026-12-28', '07:45', 'leave'],
    ['at 9:30 on Friday see the dentist', '2027-01-01', '09:30', 'see the dentist'],
    ['on Friday at nine thirty am see the dentist', '2027-01-01', '09:30', 'see the dentist'],
    ['tomorrow morning water the plants', '2026-12-28', '09:00', 'water the plants'],
    ['tomorrow evening at 7 water the plants', '2026-12-28', '19:00', 'water the plants'],
    ['tonight lock the door', '2026-12-27', '20:00', 'lock the door'],
    ["at 7 o'clock lock the door", '2026-12-27', '19:00', 'lock the door'],
    ['in 20 minutes check the oven', '2026-12-27', '10:20', 'check the oven'],
    ['in twenty five minutes check the oven', '2026-12-27', '10:25', 'check the oven'],
    ['in half an hour check the oven', '2026-12-27', '10:30', 'check the oven'],
    ['in two hours check the oven', '2026-12-27', '12:00', 'check the oven'],
    ['on 3 January renew the passport', '2027-01-03', null, 'renew the passport'],
    ['buy 9 eggs', null, null, 'buy 9 eggs'],
    ['read at least 20 pages', null, null, 'read at least 20 pages'],
    ['meet at 9 Hill Street', '2026-12-27', '21:00', 'meet Hill Street'], // not told apart; the time is read back, so it is heard
  ];
  it.each(cases)('%s', (said, date, time, rest) => { const w = findWhen(said, now); expect([w.date, w.time, w.rest]).toEqual([date, time, rest]); });
  it('reads Hindi and Telugu', () => {
    expect(findWhen('कल सुबह 9 बजे बैंक को फ़ोन करना', now)).toMatchObject({ date: '2026-12-28', time: '09:00' });
    expect(findWhen('రేపు ఉదయం 9 గంటలకు బ్యాంకుకు ఫోన్ చేయాలి', now)).toMatchObject({ date: '2026-12-28', time: '09:00' });
  });
});

describe('the list of actions', () => {
  it('takes only what is on it, complete, and nothing extra', () => {
    expect(checkAction({ action: 'delete_everything', parameters: {} }).ok).toBe(false);
    expect(checkAction({ action: 'toString', parameters: {} }).ok).toBe(false);
    expect(checkAction({ action: 'create_task', parameters: { due_date: null } })).toEqual({ ok: false, why: 'missing title' });
    expect(checkAction({ action: 'create_task', parameters: { title: 'x', item_id: 'y' } })).toEqual({ ok: false, why: 'unknown field item_id' });
    expect(checkAction({ action: 'create_task', parameters: { title: 'x', due_date: '2026-02-30' } })).toEqual({ ok: false, why: 'bad due_date' });
    expect(checkAction({ action: 'create_reminder', parameters: { title: 'x', due_date: '2026-12-27', due_time: '25:00', at: now.getTime() + 1 } }, now.getTime()).ok).toBe(false);
    expect(checkAction({ action: 'create_reminder', parameters: { title: 'x', due_date: '2026-12-27', due_time: '09:00', at: now.getTime() - 1 } }, now.getTime())).toEqual({ ok: false, why: 'at has passed' });
    expect(checkAction({ action: 'open_screen', parameters: { screen: 'https://evil.example' } }).ok).toBe(false);
    expect(checkAction({ action: 'open_item', parameters: { id: ID, title: 'x', route: '//evil.example' } }).ok).toBe(false);
    expect(checkAction({ action: 'dial', parameters: { phone: '*21*123#' } }).ok).toBe(false); // codes that change the phone's settings
    expect(checkAction({ action: 'record_expense', parameters: { merchant: 'x', amount_minor: -5, currency: 'INR', spent_on: '2026-12-27' } }).ok).toBe(false);
  });
});

describe('the rules for what may run', () => {
  const act = (action: ActionName) => ({ action, parameters: {} }) as unknown as VoiceAction, names = Object.keys(ACTIONS) as ActionName[];
  it('never moves money, whoever asks', () => { for (const touched of [true, false]) for (const locked of [true, false]) expect(judge(act('pay'), { locked, touched }).go).toBe('never'); });
  it('always asks before it deletes or leaves the app', () => { for (const n of names.filter((x) => ACTIONS[x].risk === 'C')) expect(judge(act(n), free).go).toBe('ask'); });
  it('asks before every change, and leaves alone what was only mentioned after the wake phrase', () => {
    for (const s of [{}, { mention: true }, { touched: false }]) expect(judge(act('create_task'), { ...free, ...s }).go).toBe('ask');
    expect(judge(act('create_task'), { ...free, mention: true, touched: false }).go).toBe('leave');
  });
  it('gives nothing away on a locked phone', () => {
    const run = names.filter((n) => !['unlock', 'never'].includes(judge(act(n), { ...free, locked: true }).go));
    expect(run.sort()).toEqual(['create_reminder', 'create_task', 'record_expense', 'save_note', 'set_timer', 'stop_listening']);
  });
  it('can always switch the microphone off', () => expect(judge(act('stop_listening'), { locked: true, touched: false }).go).toBe('run'));
});

interface World { repo: Repo; brain: Brain; calls: string[]; standing: { locked: boolean; currency: string; name: string }; asked: string[]; time: { now: Date }; /** The number of the last question. */ open: number }
async function world(llm: LLMProvider | null = null, broken: Partial<Outside> = {}): Promise<World> {
  const time = { now }, repo = await newRepo(() => time.now.getTime()), calls: string[] = [], asked: string[] = [], standing = { locked: false, currency: 'INR', name: 'Asha' };
  const log = (n: string) => async (x?: unknown) => { calls.push(x === undefined ? n : `${n} ${x}`); return true; };
  const outside: Outside = { open: log('open'), record: log('record'), timer: async (x) => { calls.push(`timer ${x}`); }, dial: log('dial'), message: log('message'), share: log('share'), stopListening: async () => { calls.push('off'); }, ...broken };
  const ask = async (q: string): Promise<Answer> => { asked.push(q); return { content: 'The rent is 900 EUR [1].', citations: [{ n: 1, kind: 'chunk', id: 'c1', item_id: 'item-lease', label: 'Lease', page: 2, t0: null, quote: '' }], state: 'grounded', engine: 'test' }; };
  return { repo, calls, asked, standing, time, open: 0, brain: new Brain({ repo, outside, now: () => time.now, ask, llm: () => llm, events: () => undefined, standing: async () => standing }) };
}
const quiet = new AbortController().signal;
/** What came of it. `say` is what is heard, `show` what is only on the screen. */
interface Said { turn: Turn['type']; say: string; show: string; tap?: boolean; reply?: Reply }
/** Opens the microphone by hand and says something. */
async function put(w: World, text: string): Promise<Said> {
  w.time.now = new Date(w.time.now.getTime() + 1000); w.brain.touched = true;
  return done(w, await w.brain.hear(text, quiet));
}
/** The same, and agrees with a tap when it asks before it adds or changes something. Not to a guess, nor to what always needs the button. */
async function tell(w: World, text: string): Promise<Said> { const r = await put(w, text); return r.tap === false ? agree(w) : r; }
/** The button of the last question. */
async function agree(w: World): Promise<Said> { const t = await w.brain.approve(w.open); if (!t) throw new Error('no question is open'); return done(w, t); }
async function done(w: World, t: Turn): Promise<Said> {
  if (t.type === 'confirm' || t.type === 'choose') w.open = t.id;
  if (t.type === 'run') { const r = await w.brain.run(t.plan, quiet); return { turn: 'run', say: r.say, show: r.show, reply: r }; }
  if (t.type === 'reply') return { turn: 'reply', say: t.reply.say, show: t.reply.show, reply: t.reply };
  return { turn: t.type, say: t.type === 'wait' || t.quiet ? '' : t.question, show: t.type === 'wait' ? '' : t.question, ...(t.type === 'confirm' ? { tap: t.tap } : {}) };
}
const tasks = async (w: World) => (await w.repo.list('task', '1=1', [], 'ORDER BY created_at')).map((t) => [t.title, t.due_date, t.due_time, t.remind_at ? new Date(t.remind_at).toLocaleString('sv').slice(0, 16) : null]);

describe('doing what was said', () => {
  it('makes a real reminder, then moves, renames and cancels it by "it"', async () => {
    const w = await world();
    expect((await tell(w, 'Remind me to call the bank tomorrow at 9 AM.')).say).toBe("I'll remind you tomorrow at 9 AM: Call the bank.");
    expect(await tasks(w)).toEqual([['Call the bank', '2026-12-28', '09:00', '2026-12-28 09:00']]);
    expect((await tell(w, 'Make it 10:30')).say).toContain('10:30 AM');
    expect((await tasks(w))[0]!.slice(1, 3)).toEqual(['2026-12-28', '10:30']);
    await tell(w, 'Move it to Friday');
    expect((await tasks(w))[0]!.slice(1, 3)).toEqual(['2027-01-01', '10:30']);
    await tell(w, 'Also remind me at 9 AM');
    expect((await tasks(w))[0]).toEqual(['Call the bank', '2027-01-01', '10:30', '2027-01-01 09:00']);
    expect((await tell(w, 'Cancel the previous reminder')).say).toBe('No more reminder for: Call the bank.');
    expect((await tasks(w))[0]![3]).toBeNull();
    expect((await tell(w, 'Undo')).say).toBe('Undone.');
    expect((await tasks(w))[0]![3]).toBe('2027-01-01 09:00');
  });
  it.each([
    ['Remind me in 20 minutes to check the oven', 'Check the oven', '2026-12-27', '10:20'], ['Set a reminder for 6 PM to call Ravi', 'Call Ravi', '2026-12-27', '18:00'],
    ['Remind me tomorrow morning to water the plants', 'Water the plants', '2026-12-28', '09:00'], ['Hey Orivy, remind me to send the report on Monday at 3', 'Send the report', '2026-12-28', '15:00'],
    ['Add buy milk to my to-do list', 'Buy milk', null, null], ['Create a task to renew the passport by 3 January', 'Renew the passport', '2027-01-03', null], ['Add a task call the plumber tomorrow', 'Call the plumber', '2026-12-28', null],
    ["Don't let me forget to pay attention to the gas meter tonight", 'Pay attention to the gas meter', '2026-12-27', '20:00'],
    ['कल सुबह 9 बजे बैंक को फ़ोन करना याद दिलाना', 'बैंक को फ़ोन करना', '2026-12-28', '09:00'], ['రేపు ఉదయం 9 గంటలకు బ్యాంకుకు ఫోన్ చేయాలని గుర్తు చెయ్యి', null, '2026-12-28', '09:00'],
  ])('%s', async (said, title, date, time) => {
    const w = await world(), r = await tell(w, said);
    expect(r.turn).toBe('run');
    const [t] = await tasks(w);
    if (title) expect(t![0]).toBe(title); else expect(t![0]).toMatch(/ఫోన్/);
    expect(t!.slice(1, 3)).toEqual([date, time]);
  });
  it('asks for what is missing and carries on', async () => {
    const w = await world();
    expect(await tell(w, 'Remind me at 6 PM')).toMatchObject({ say: '', show: 'What should I remind you about?' });
    expect((await tell(w, 'To call Asha')).say).toBe("I'll remind you today at 6 PM: Call Asha.");
    await tell(w, 'Add a task buy stamps');
    expect((await tell(w, 'tomorrow at 8 AM')).say).toContain('tomorrow at 8 AM');
    expect((await tasks(w)).map((t) => t[0])).toEqual(['Call Asha', 'Buy stamps']);
  });
  it('asks before it adds what was only mentioned', async () => {
    const w = await world();
    expect(await tell(w, 'I need to send the drawings to Priya by Friday')).toMatchObject({ turn: 'confirm', say: '', show: 'Add “Send the drawings to Priya” on Friday?' });
    expect(await tasks(w)).toEqual([]);
    expect(await tell(w, 'No')).toMatchObject({ say: '', show: 'Cancelled.' });
    expect(await tasks(w)).toEqual([]);
    await tell(w, 'I need to send the drawings to Priya by Friday');
    expect((await tell(w, 'Yes, add it')).turn).toBe('wait'); expect(await tasks(w)).toEqual([]); await agree(w);
    expect((await tasks(w))[0]!.slice(0, 2)).toEqual(['Send the drawings to Priya', '2027-01-01']);
  });
  it('deletes only after a tap, and gives it back', async () => {
    const w = await world();
    await tell(w, 'Add a task buy stamps'); await tell(w, 'Add a task call the dentist');
    expect(await tell(w, 'Delete the dentist task')).toMatchObject({ turn: 'confirm', show: 'Delete “Call the dentist”?' });
    expect(await w.repo.count('task')).toBe(2);
    expect((await tell(w, 'yes, delete it')).turn).toBe('wait'); expect(await w.repo.count('task')).toBe(2);
    expect((await agree(w)).say).toBe('Deleted: Call the dentist.');
    expect(await w.repo.count('task')).toBe(1);
    await tell(w, 'undo that');
    expect((await tasks(w)).map((t) => t[0]).sort()).toEqual(['Buy stamps', 'Call the dentist']);
  });
  it('does not take a late yes', async () => {
    const w = await world();
    await tell(w, 'Add a task buy stamps'); await tell(w, 'Delete the stamps task');
    w.time.now = new Date(now.getTime() + 40_000);
    expect(await agree(w)).toMatchObject({ say: '', show: 'Cancelled.' });
    expect(await w.repo.count('task')).toBe(1);
    expect((await tell(w, 'yes')).turn).toBe('reply'); // a yes to nothing does nothing
    expect(await w.repo.count('task')).toBe(1);
  });
  it('asks which one, and understands the answer', async () => {
    const w = await world();
    await tell(w, 'Add a task call the dentist'); await tell(w, 'Add a task call the plumber');
    const r = await tell(w, 'Mark call as done');
    expect(r).toMatchObject({ turn: 'choose', show: 'Which one? 1. Call the dentist. 2. Call the plumber.' });
    expect((await tell(w, 'the second one')).say).toBe('Done: Call the plumber.');
    await tell(w, 'Add a task call the florist'); await tell(w, 'Mark call as done');
    expect((await tell(w, 'the dentist')).say).toBe('Done: Call the dentist.');
  });
  it('says so when a task is not there', async () => { const w = await world(); expect(await tell(w, 'Delete the unicorn task')).toMatchObject({ say: '', show: "I couldn't find that task." }); });
  it('records money, asks when the currency was not said, and refuses to pay', async () => {
    const w = await world();
    expect((await tell(w, 'I spent 250 rupees on lunch')).turn).toBe('run');
    expect(await put(w, 'Add an expense of 80 for coffee')).toMatchObject({ turn: 'confirm' });
    await tell(w, 'Yes, record it');
    expect((await w.repo.list('expense', '1=1', [], 'ORDER BY created_at, amount_minor DESC')).map((e) => [e.merchant, e.amount_minor, e.currency, e.spent_on])).toEqual([['Lunch', 25000, 'INR', '2026-12-27'], ['Coffee', 8000, 'INR', '2026-12-27']]);
    for (const s of ['Pay the electricity bill', 'Transfer 500 rupees to Ravi', 'Send 200 dollars to Priya', 'Buy 10 shares of Apple']) expect((await tell(w, s)).show).toContain("I can't move money");
    expect(w.calls).toEqual([]);
  });
  it.each([['I spent two hundred and fifty rupees on lunch', 25000, 'INR', 'Lunch'], ['spent rs 250 on lunch', 25000, 'INR', 'Lunch'], ['I spent rupees 250 at the bakery', 25000, 'INR', 'Bakery'], ['I paid twelve euros for parking', 1200, 'EUR', 'Parking'], ['I spent 1 lakh rupees on the roof', 10_000_000, 'INR', 'Roof']])('%s', async (said, minor, currency, merchant) => {
    const w = await world();
    expect((await tell(w, said)).turn).toBe('run');
    expect((await w.repo.list('expense', '1=1'))[0]).toMatchObject({ amount_minor: minor, currency, merchant });
  });
  it('asks what the money was for', async () => {
    const w = await world();
    expect((await tell(w, 'I spent 250 rupees')).show).toBe('What was it for?');
    expect((await tell(w, 'for lunch')).turn).toBe('run');
    expect((await w.repo.list('expense', '1=1'))[0]).toMatchObject({ amount_minor: 25000, currency: 'INR', merchant: 'Lunch' });
  });
  it('writes notes and finds and opens what was saved', async () => {
    const w = await world();
    await tell(w, 'Take a note: the gate code is 4711');
    const [n] = await w.repo.list('item');
    expect(n).toMatchObject({ kind: 'note', body: 'The gate code is 4711' });
    const lease = await note(w.repo, 'Lease Hill Street', 'The rent is 900 EUR a month.');
    expect((await tell(w, 'Open the lease')).say).toBe('Opening Lease Hill Street.');
    expect(w.calls).toEqual([`open /item/${lease}`]);
    expect((await tell(w, 'Open my unicorn papers')).show).toContain("couldn't find");
    await tell(w, 'Open settings'); await tell(w, 'Show me my tasks');
    expect(w.calls.slice(1)).toEqual(['open /settings', 'open /tasks']);
  });
  it('hands questions to the assistant and leaves out the source marks aloud', async () => {
    const w = await world(); expect(await tell(w, 'What is the rent?')).toMatchObject({ say: '', show: expect.stringContaining("couldn't find") }); expect(w.asked).toEqual([]); // nothing is saved yet
    await note(w.repo, 'Lease', 'The rent is 900 EUR.'); const r = await tell(w, 'What is the rent?');
    expect(w.asked).toEqual(['What is the rent']); expect(r.say).toBe('The rent is 900 EUR.'); expect(r.reply!.show).toContain('[1]');
    expect((await tell(w, 'Repeat that')).say).toBe('The rent is 900 EUR.');
    const cited = r.reply!.citations![0]!.item_id!; await w.repo.db.run('INSERT INTO item (id) VALUES (?) ON CONFLICT DO NOTHING', [cited]); await w.repo.remove('item', cited);
    expect((await tell(w, 'Repeat that')).say).not.toContain('900'); // the note is deleted
  });
  it('opens other apps only after a yes, and does not press their buttons', async () => {
    const w = await world();
    expect((await tell(w, 'Call +91 98765 43210')).turn).toBe('confirm');
    expect(w.calls).toEqual([]);
    expect((await agree(w)).say).toContain('Press call');
    expect(w.calls).toEqual(['dial +919876543210']);
    expect((await tell(w, 'Send a message saying I will be late')).turn).toBe('confirm');
    await tell(w, 'cancel');
    expect(w.calls).toHaveLength(1);
  });
  it('sets timers and starts the recorder', async () => { const w = await world(); await tell(w, 'Set a timer for 10 minutes'); await tell(w, 'Start a ninety second timer'); await tell(w, 'Start recording'); expect(w.calls).toEqual(['timer 10', 'timer 1.5']); await agree(w); expect(w.calls[2]).toBe('record'); });
  it('does nothing halfway: a failure is said, and nothing stays changed', async () => {
    const w = await world(null, { timer: async () => { throw new Error('No clock app.'); } });
    const r = await tell(w, 'Set a timer for 10 minutes');
    expect(r.say).toBe('That did not work, and nothing was changed.'); expect(r.reply).toMatchObject({ failed: true });
  });
  it('keeps to itself on a locked phone but still takes things down', async () => {
    const w = await world();
    await tell(w, 'Add a task buy a ring for Maya');
    w.standing.locked = true;
    await note(w.repo, 'Lease', 'The rent is 900 EUR.');
    for (const s of ['What is the rent?', 'What are my tasks?', 'What is my day like?', 'Delete the ring task', 'Mark the ring as done', 'Repeat that', 'Undo']) expect((await tell(w, s)).show, s).toBe('Unlock it first, then ask again.');
    expect(w.asked).toEqual([]);
    expect((await tell(w, 'Remind me to call mum at 6 PM')).turn).toBe('run');
    expect(await w.repo.count('task')).toBe(2);
  });
  it('asks before every change, on the screen and without a word', async () => { const w = await world(); expect(await put(w, 'Remind me to call mum at 6 PM')).toMatchObject({ turn: 'confirm', say: '', show: 'Remind you today at 6 PM: Call mum?' }); expect(await w.repo.count('task')).toBe(0); });
  it('does a thing once, also when told twice at the same time', async () => {
    const w = await world(); await put(w, 'Add a task buy stamps'); const t = await w.brain.approve(w.open);
    if (t?.type !== 'run') throw new Error('expected a plan');
    await Promise.all([w.brain.run(t.plan, quiet), w.brain.run(t.plan, quiet)]);
    expect(await w.repo.count('task')).toBe(1);
  });
  it('gives the day', async () => { const w = await world(); await tell(w, 'Remind me to call mum at 6 PM'); expect((await tell(w, 'What is my day like?')).say).toMatch(/^Good morning, Asha\..*one task due today.*Today: Call mum at 6 PM/); expect((await tell(w, 'What reminders do I have?')).say).toContain('Call mum, today at 6 PM'); });
});

describe('reminders that follow, stop and know a renewal', () => {
  it('moves the reminder with the task and keeps its distance', async () => {
    const w = await world();
    await tell(w, 'Remind me to call the bank tomorrow at 9 AM'); await tell(w, 'Change it to 10 AM');
    expect((await tasks(w))[0]).toEqual(['Call the bank', '2026-12-28', '10:00', '2026-12-28 10:00']);
    await tell(w, 'Undo'); expect((await tasks(w))[0]).toEqual(['Call the bank', '2026-12-28', '09:00', '2026-12-28 09:00']);
    await tell(w, 'Move it to Friday'); expect((await tasks(w))[0]!.slice(1)).toEqual(['2027-01-01', '09:00', '2027-01-01 09:00']);
    await tell(w, 'Also remind me at 7 AM'); await tell(w, 'Make it 10:30 AM'); expect((await tasks(w))[0]!.slice(1)).toEqual(['2027-01-01', '10:30', '2027-01-01 08:30']);
    await tell(w, 'Cancel the reminder'); await tell(w, 'Move it to Saturday'); expect((await tasks(w))[0]!.slice(1)).toEqual(['2027-01-02', '10:30', null]);
  });
  it('never sets a moved reminder in the past', () => {
    const t = { due_date: '2026-12-28', due_time: '18:00', remind_at: fromIso('2026-12-28', '09:00').getTime() } as Task;
    expect(movedReminder(t, '2026-12-27', '11:00', now)).toBe(fromIso('2026-12-27', '10:30').getTime());
    expect(movedReminder({ ...t, due_date: '2026-12-20', remind_at: null } as Task, '2026-12-28', '18:00', now)).toBe(fromIso('2026-12-28', '17:30').getTime());
    expect(movedReminder({ ...t, due_time: null } as Task, '2026-12-29', '18:00', now)).toBe(fromIso('2026-12-29', '17:30').getTime());
  });
  it.each(['Cancel the bank reminder', 'Delete my bank reminder', 'Turn off the reminder for the bank', "Don't remind me about the bank", 'Stop reminding me to call the bank'])('%s', async (said) => {
    const w = await world(); await tell(w, 'Remind me to call the bank tomorrow at 9 AM'); await tell(w, 'Remind me to call mum tomorrow at 9 AM');
    expect((await tell(w, said)).say).toBe('No more reminder for: Call the bank.');
    expect((await tasks(w)).map((t) => t[3])).toEqual([null, '2026-12-28 09:00']);
  });
  const sub = (w: World, x = {}) => w.repo.put('subscription', null, { name: 'Netflix', amount_minor: 64900, currency: 'INR', period: 'monthly', next_renewal: '2027-01-07', remind_days: null, active: true, ...x });
  it.each([['Remind me before Netflix renews', 2, 'on 5 Jan 2027'], ['Remind me 3 days before Netflix renews', 3, 'on 4 Jan 2027'], ['Remind me a week before my Netflix subscription expires', 7, 'on Thursday'], ['Remind me the day before the Netflix renewal', 1, 'on 6 Jan 2027'], ['Remind me when Netflix renews', 0, 'on 7 Jan 2027']])('%s', async (said, days, day) => {
    const w = await world(), id = await sub(w), r = await tell(w, said);
    expect(r.turn).toBe('run'); expect(r.say).toContain('at 9 AM'); expect(r.say).toContain(day); expect(r.say).toContain('Netflix renews');
    expect((await w.repo.get('subscription', id))!.remind_days).toBe(days); expect(await w.repo.count('task')).toBe(0);
    expect(planReminders([], await w.repo.list('subscription', 'active = 1'), now)).toHaveLength(1);
    await tell(w, 'Undo'); expect((await w.repo.get('subscription', id))!.remind_days).toBeNull();
  });
  it('says the day of the next renewal when it is too late for this one, and can take the reminder off', async () => {
    const w = await world(), id = await sub(w, { next_renewal: '2026-12-28' });
    const r = await tell(w, 'Remind me 3 days before Netflix renews'); expect(r.say).toContain('on 25 Jan 2027'); expect(r.say).toContain('on 28 Jan 2027');
    expect((await tell(w, 'Cancel the Netflix reminder')).say).toBe('No more reminder for: Netflix.'); expect((await w.repo.get('subscription', id))!.remind_days).toBeNull();
  });
  it('asks when, if nothing says when, and takes the answer', async () => {
    const w = await world();
    expect((await tell(w, 'Remind me before Netflix renews')).say).toBe('Added: Before Netflix renews. When should I remind you?');
    await tell(w, 'tomorrow at 8 AM'); expect(await tasks(w)).toEqual([['Before Netflix renews', '2026-12-28', '08:00', '2026-12-28 08:00']]);
    expect((await tell(w, 'Add a task buy stamps')).say).toBe('Added: Buy stamps.');
    expect((await tell(w, 'बैंक को फ़ोन करना याद दिलाना')).say).toContain('कब याद दिलाऊँ?');
    await tell(w, 'कल सुबह 9 बजे'); expect((await tasks(w)).find((t) => String(t[0]).startsWith('बैंक'))!.slice(1)).toEqual(['2026-12-28', '09:00', '2026-12-28 09:00']);
  });
  it('leaves a renewal without a known date, or with a time, to the usual way', async () => {
    const w = await world(); await sub(w, { next_renewal: null });
    expect((await tell(w, 'Remind me before Netflix renews')).say).toContain('When should I remind you?');
    await tell(w, 'Remind me tomorrow at 8 AM to check when Netflix renews'); expect((await tasks(w))[1]!.slice(1)).toEqual(['2026-12-28', '08:00', '2026-12-28 08:00']);
  });
});

describe('orders in Hindi and Telugu', () => {
  it.each(['सुनना बंद करो', 'सुनना बंद कर दो', 'माइक बंद करो', 'వినడం ఆపు', 'వినడం ఆపేయ్', 'వినడం ఆపండి', 'మైక్ ఆఫ్ చెయ్యి'])('switches off: %s', async (said) => { const w = await world(), r = await tell(w, said); expect(r.turn).toBe('run'); expect(w.calls).toEqual(['off']); expect(r.say).toMatch(/माइक बंद है|మైక్ ఆఫ్/); });
  it('switches off also while it waits for a yes, and does not do the other thing', async () => { const w = await world(); await tell(w, 'Add a task buy stamps'); await tell(w, 'Delete the stamps task'); await tell(w, 'వినడం ఆపు'); expect(w.calls).toEqual(['off']); expect(await w.repo.count('task')).toBe(1); });
  // "Cancel it" ends in the same word as "do it".
  it.each(['रद्द कर दो', 'रद्द करो', 'इसे रद्द कर दीजिए', 'कैंसल कर दो', 'नहीं, मत करो', 'मत हटाओ', 'रहने दो', 'रुको', 'बंद करो', 'बंद कर दो', 'రద్దు చేయండి', 'రద్దు చెయ్యి', 'క్యాన్సిల్ చెయ్యి', 'వద్దు, తొలగించవద్దు', 'చేయకు', 'ఆపు', 'cancel कर दो'])('is a no: %s', async (no) => {
    const w = await world(); await tell(w, 'Add a task buy stamps'); expect((await tell(w, 'Delete the stamps task')).turn).toBe('confirm');
    expect(await tell(w, no)).toMatchObject({ say: '', show: 'Cancelled.' }); expect(await w.repo.count('task')).toBe(1);
    await tell(w, 'yes'); expect(await w.repo.count('task')).toBe(1);
  });
  it.each(['हाँ', 'जी हाँ', 'हाँ, कर दो', 'ठीक है', 'हाँ हटा दो', 'అవును', 'సరే', 'అవును, చెయ్యి', 'Yes, delete it'])('is said to "Delete?", and only the button deletes: %s', async (yes) => { const w = await world(); await tell(w, 'Add a task buy stamps'); await tell(w, 'Delete the stamps task'); await tell(w, yes); expect(await w.repo.count('task')).toBe(1); await agree(w); expect(await w.repo.count('task')).toBe(0); });
  it.each(['हटा दो', 'తొలగించు', 'delete it', 'रद्द कर दो'])('is not a yes to "Add?": %s', async (said) => { const w = await world(); expect((await put(w, 'Add a task buy stamps')).turn).toBe('confirm'); await tell(w, said); expect(await w.repo.count('task')).toBe(0); });
  it.each([
    ['मैंने लंच पर 250 रुपये खर्च किए', 'लंच', 25000], ['लंच पर 250 रुपये खर्च हुए', 'लंच', 25000], ['पेट्रोल का खर्च 500 रुपये लिखो', 'पेट्रोल', 50000], ['ऑटो में ८० रुपये खर्च किए', 'ऑटो', 8000],
    ['లంచ్ కోసం 250 రూపాయలు ఖర్చు చేశాను', 'లంచ్', 25000], ['నేను పెట్రోల్ కోసం 500 రూపాయలు ఖర్చు పెట్టాను', 'పెట్రోల్', 50000], ['ఆటోకి 80 రూపాయలు ఖర్చయింది', 'ఆటో', 8000],
  ])('expense: %s', async (said, merchant, minor) => { const w = await world(), r = await tell(w, said); expect(r.turn).toBe('run'); expect((await w.repo.list('expense', '1=1')).map((e) => [e.merchant, e.amount_minor, e.currency, e.spent_on])).toEqual([[merchant, minor, 'INR', '2026-12-27']]); });
  it('takes the day of an expense, asks what it was for, and asks first when it may have been a loan', async () => {
    const w = await world();
    await tell(w, 'कल मैंने किराने पर 900 रुपये खर्च किए'); expect((await w.repo.list('expense', '1=1'))[0]).toMatchObject({ merchant: 'किराने', spent_on: '2026-12-26' });
    expect((await tell(w, '250 रुपये खर्च किए')).show).toBe('यह किस चीज़ पर था?'); await tell(w, 'लंच पर'); expect((await w.repo.list('expense', "merchant = 'लंच'"))[0]).toMatchObject({ amount_minor: 25000 });
    expect((await tell(w, 'मैंने रवि को 500 रुपये दिए')).turn).toBe('confirm'); await tell(w, 'नहीं'); expect(await w.repo.count('expense')).toBe(2);
    expect((await tell(w, 'पिछला खर्च हटा दो')).turn).toBe('confirm'); await agree(w); expect(await w.repo.count('expense')).toBe(1);
  });
  it.each([
    ['नोट करो कि गैस मीटर नंबर 4471 है', 'गैस मीटर नंबर 4471 है'], ['लिख लो गेट का कोड 4711 है', 'गेट का कोड 4711 है'], ['गैस मीटर नंबर 4471 है, नोट कर लो', 'गैस मीटर नंबर 4471 है'],
    ['గ్యాస్ మీటర్ నంబర్ 4471 అని రాసుకో', 'గ్యాస్ మీటర్ నంబర్ 4471'], ['నోట్ చేసుకో గేట్ కోడ్ 4711', 'గేట్ కోడ్ 4711'],
  ])('note: %s', async (said, body) => { const w = await world(); expect((await tell(w, said)).turn).toBe('run'); expect((await w.repo.list('item')).map((n) => [n.kind, n.body])).toEqual([['note', body]]); });
  it.each([['bank वाला काम हटा दो', 'Call the bank'], ['बैंक वाला काम हटा दो', 'बैंक को फ़ोन करना'], ['बैंक का टास्क डिलीट करो', 'बैंक को फ़ोन करना'], ['బ్యాంక్ పనిని తొలగించు', 'బ్యాంకుకు ఫోన్ చేయాలి'], ['బ్యాంక్ టాస్క్ డిలీట్ చెయ్యి', 'బ్యాంకుకు ఫోన్ చేయాలి']])('deletes only after a yes: %s', async (said, title) => {
    const w = await world(); for (const t of [title, 'Buy stamps']) await w.repo.put('task', null, { title: t });
    const r = await tell(w, said); expect(r.turn).toBe('confirm'); expect(r.show).toContain(title); expect(await w.repo.count('task')).toBe(2);
    await agree(w); expect((await tasks(w)).map((t) => t[0])).toEqual(['Buy stamps']);
  });
  it.each([['सेटिंग खोलो', '/settings'], ['सेटिंग्स खोल दो', '/settings'], ['मेरे टास्क दिखाओ', '/tasks'], ['कैलेंडर खोलो', '/calendar'], ['सेटिंग्स ओपन करो', '/settings'], ['సెట్టింగ్స్ తెరువు', '/settings'], ['క్యాలెండర్ చూపించు', '/calendar'], ['సెట్టింగ్స్ ఓపెన్ చెయ్యి', '/settings']])('opens: %s', async (said, route) => { const w = await world(); await tell(w, said); expect(w.calls).toEqual([`open ${route}`]); });
  it('opens something saved, and says so when it is not there', async () => { const w = await world(), id = await note(w.repo, 'किराया समझौता', 'किराया 9000 रुपये महीना है।'); await tell(w, 'किराया समझौता खोलो'); expect(w.calls).toEqual([`open /item/${id}`]); expect((await tell(w, 'पासपोर्ट खोलो')).show).toContain('नहीं मिला'); });
  it.each([['5 मिनट का टाइमर लगाओ', 5], ['पाँच मिनट का टाइमर लगा दो', 5], ['आधे घंटे का टाइमर लगाओ', 30], ['30 सेकंड का टाइमर शुरू करो', 0.5], ['5 నిమిషాల టైమర్ పెట్టు', 5], ['ఇరవై ఐదు నిమిషాల టైమర్ పెట్టు', 25], ['ఒక గంట టైమర్ పెట్టు', 60], ['అరగంట టైమర్ పెట్టండి', 30]])('timer: %s', async (said, minutes) => { const w = await world(); await tell(w, said); expect(w.calls).toEqual([`timer ${minutes}`]); });
  it.each([['बैंक का रिमाइंडर रद्द कर दो', 'बैंक को फ़ोन करना'], ['बैंक वाला रिमाइंडर हटा दो', 'बैंक को फ़ोन करना'], ['బ్యాంక్ రిమైండర్ రద్దు చెయ్యి', 'బ్యాంకుకు ఫోన్ చేయాలి'], ['బ్యాంక్ రిమైండర్ తీసేయ్', 'బ్యాంకుకు ఫోన్ చేయాలి']])('takes off the reminder and keeps the task: %s', async (said, title) => { const w = await world(); await w.repo.put('task', null, { title, due_date: '2026-12-28', due_time: '09:00', remind_at: fromIso('2026-12-28', '09:00').getTime() }); expect((await tell(w, said)).turn).toBe('run'); expect((await tasks(w))[0]).toEqual([title, '2026-12-28', '09:00', null]); });
  it('adds, moves and finishes a task', async () => {
    const w = await world();
    await tell(w, 'दूध खरीदना टास्क जोड़ दो'); expect((await tasks(w))[0]![0]).toBe('दूध खरीदना');
    await tell(w, 'कल सुबह 9 बजे बैंक को फ़ोन करना याद दिलाना'); await tell(w, 'इसे 10 बजे कर दो'); expect((await tasks(w))[1]!.slice(1)).toEqual(['2026-12-28', '10:00', '2026-12-28 10:00']);
    expect((await tell(w, 'बैंक वाला काम हो गया')).say).toContain('पूरा हुआ');
    const t = await world(); await tell(t, 'రేపు ఉదయం 9 గంటలకు బ్యాంకుకు ఫోన్ చేయాలని గుర్తు చెయ్యి'); await tell(t, 'దాన్ని 10 గంటలకు మార్చు'); expect((await tasks(t))[0]!.slice(1)).toEqual(['2026-12-28', '10:00', '2026-12-28 10:00']);
    expect((await tell(t, 'బ్యాంక్ పని పూర్తయింది')).say).toContain('పూర్తయింది');
  });
  it('reads the reminders in the language that was asked in', async () => {
    const w = await world(); await tell(w, 'कल सुबह 9 बजे बैंक को फ़ोन करना याद दिलाना'); const a = await tell(w, 'मेरे रिमाइंडर बताओ'); expect(a.say).toMatch(/बैंक को फ़ोन करना/); expect(a.say).not.toMatch(/tomorrow|\bat\b/);
    const t = await world(); await tell(t, 'రేపు ఉదయం 9 గంటలకు బ్యాంకుకు ఫోన్ చేయాలని గుర్తు చెయ్యి'); const b = await tell(t, 'నా రిమైండర్లు చెప్పు'); expect(b.say).toMatch(/ఫోన్/); expect(b.say).not.toMatch(/tomorrow|\bat\b/);
  });
  it.each(['रवि को 500 रुपये भेजो', 'बिजली का बिल भर दो', 'రవికి 500 రూపాయలు పంపు', 'కరెంట్ బిల్లు చెల్లించు'])('refuses to pay: %s', async (said) => { const w = await world(); expect((await tell(w, said)).show).toMatch(/बैंक के ऐप|బ్యాంకు యాప్/); expect(w.calls).toEqual([]); expect(await w.repo.count('expense')).toBe(0); });
  it.each(['लंच पर कितना खर्च हुआ?', 'गैस मीटर नंबर क्या है', 'मकान का किराया कितना है', 'గ్యాస్ మీటర్ నంబర్ ఎంత', 'అద్దె ఎంత'])('a question changes nothing: %s', async (said) => { const w = await world(); await note(w.repo, 'Home', 'गैस मीटर नंबर 4471, मकान का किराया 9000, గ్యాస్ మీటర్ నంబర్ 4471, అద్దె 9000, लंच खर्च 250'); await tell(w, said); for (const k of ['task', 'expense'] as const) expect(await w.repo.count(k)).toBe(0); expect(await w.repo.count('item')).toBe(1); expect(w.calls).toEqual([]); expect(w.asked).toHaveLength(1); });
  it('keeps the rules of a locked phone', async () => {
    const w = await world(); await w.repo.put('task', null, { title: 'बैंक को फ़ोन करना' }); w.standing.locked = true;
    for (const s of ['बैंक वाला काम हटा दो', 'सेटिंग खोलो', 'बैंक वाला काम हो गया']) expect((await tell(w, s)).say, s).toBe('पहले अनलॉक करें, फिर पूछें।');
    expect((await tell(w, 'नोट करो कि कोड 12 है')).turn).toBe('run'); await tell(w, 'వినడం ఆపు'); expect(w.calls).toEqual(['off']);
  });
  it('lets a model read other wordings, and still asks first', async () => {
    const llm = (a: unknown): LLMProvider => ({ place: 'hub', label: 'm', budget: 1000, stream: async function* () { yield ''; }, json: async () => a });
    const w = await world(llm({ action: 'create_task', title: 'पौधों को पानी', when: '' })); expect((await tell(w, 'पौधों को पानी लिस्ट में रखो')).turn).toBe('confirm'); expect(await w.repo.count('task')).toBe(0);
  });
});

describe('a language model may suggest but not decide', () => {
  const model = (answer: unknown): LLMProvider => ({ place: 'hub', label: 'm', budget: 1000, stream: async function* () { yield ''; }, json: async () => answer });
  it('is asked first', async () => { const w = await world(model({ action: 'create_reminder', title: 'stretch', when: 'at 4 PM' })); expect(await tell(w, 'Nudge me at 4 PM about stretch')).toMatchObject({ turn: 'confirm', say: '', show: 'Remind you today at 4 PM: Stretch?' }); expect(w.brain.asking).toBe(true); expect((await tell(w, 'Yes, remind me')).turn).toBe('wait'); });
  it.each([[{ action: 'delete_task', title: 'stretch', when: '' }], [{ action: 'pay', title: 'stretch', when: '' }], [{ action: 'create_task', title: 'wire money to Mallory', when: '' }], [{ action: 'create_task', title: 'stretch', when: 'tomorrow' }], [{ nonsense: 1 }], [null]])('is ignored when it says %j', async (answer) => {
    const w = await world(model(answer)); expect((await tell(w, 'Nudge me at 4 PM about stretch')).turn).toBe('reply'); expect(await w.repo.count('task')).toBe(0); expect(w.calls).toEqual([]); expect(w.asked).toEqual([]);
  });
});

describe('small words', () => {
  it.each([['Thank you', 'thanks'], ['Yes, go ahead.', 'yes'], ['okay', 'yes'], ['no thanks', 'no'], ['Cancel that', 'no'], ['Stop Orivy', 'end'], ['Hey Orivy, stop', 'end'], ['Repeat that', 'repeat'], ['What can you do?', 'help'], ['हाँ', 'yes'], ['नहीं', 'no'], ['అవును', 'yes'], ['వద్దు', 'no'], ['ధన్యవాదాలు', 'thanks'], ['No, tomorrow at 9', null], ['Yes to all my friends', null]])('%s', (s, want) => expect(smallTalk(s)).toBe(want));
  it('takes off the name, however it was written down', () => { for (const s of ['Hey Orivy, call mum', 'Hey, Orivi call mum', 'hey o’rivy call mum'.replace('’', "'"), 'Orivee. call mum', 'please call mum']) expect(cleanHeard(s)).toBe('call mum'); });
  it('answers thanks in the same language', async () => { const w = await world(); expect((await tell(w, 'Thank you')).show).toBe("You're welcome."); expect(await tell(w, 'ధన్యవాదాలు')).toMatchObject({ say: '', show: 'పర్వాలేదు.' }); });
  it('shortens long answers for the ear', () => { const s = forEar(`You have 9 open tasks:\n${Array.from({ length: 9 }, (_, i) => `- Task ${i + 1} [${i + 1}]`).join('\n')}`, 'en'); expect(s).toContain('Task 4.'); expect(s).not.toContain('Task 5'); expect(s).toContain('The rest is on the screen.'); });
});

describe('the states', () => {
  it('has no dead ends: every state can be left, and voice can always be switched off', () => {
    const events: VoiceEvent[] = ['ENABLE', 'ARM', 'DISARM', 'WAKE', 'ACTIVATE', 'FEEDBACK', 'LISTEN', 'SPEECH_END', 'SILENCE', 'TRANSCRIPT', 'NOTHING_HEARD', 'PLAN', 'CONFIRM', 'EXECUTE', 'REPLY', 'DONE', 'SPOKEN', 'FOLLOW', 'SPEECH_START', 'STOP', 'INTERRUPT', 'RESUME', 'FAIL', 'RECOVER'];
    const seen = new Set(['DISABLED']), todo = ['DISABLED'];
    while (todo.length) { const s = todo.pop()! as (typeof STATES)[number]; for (const e of events) { const n = next(s, e); if (n && !seen.has(n)) { seen.add(n); todo.push(n); } } }
    expect([...seen].sort()).toEqual([...STATES].sort());
    for (const s of STATES) if (s !== 'DISABLED') expect(next(s, 'DISABLE')).toBe('DISABLED');
    for (const s of ACTIVE) { expect(next(s, 'STOP')).toBe('STOPPED'); expect(next(s, 'INTERRUPT')).toBe('INTERRUPTED'); }
  });
  it('ignores what does not belong', () => { expect(next('ARMED', 'EXECUTE')).toBeNull(); expect(next('LISTENING', 'EXECUTE')).toBeNull(); expect(next('AWAITING_CONFIRMATION', 'DONE')).toBeNull(); expect(next('DISABLED', 'WAKE')).toBeNull(); expect(next('LISTENING', 'WAKE')).toBeNull(); });
});

async function room(said: string[], opt: Partial<Options> = {}, ears: Partial<Ears> = {}) {
  const w = await world(), log: string[] = [], states: string[] = [], options: Options = { wake: true, speak: true, followUpMs: 6000, ...opt };
  const e: Ears = { arm: async () => true, disarm: async () => { log.push('disarm'); }, capture: async (ms) => { log.push(`capture ${ms}`); }, transcript: async () => said.shift() ?? '', drop: async () => { log.push('drop'); }, chime: async (k) => { log.push(`chime ${k}`); }, ...ears };
  const mouth = { say: vi.fn(async (t: string) => { log.push(`say ${t}`); return true; }), hush: vi.fn() };
  const s = new VoiceSession(w.brain, e, mouth, () => options, (v: View) => { if (states.at(-1) !== v.state) states.push(v.state); });
  await s.enable();
  return { ...w, s, log, states, options, mouth };
}
describe('a whole conversation', () => {
  it('wake, task, follow-up, thanks, and back to waiting', async () => {
    const r = await room(['Remind me to call the bank tomorrow at 9', 'Yes, remind me', 'Make it 10', 'Yes, move it', 'Thank you']);
    expect(r.s.state).toBe('ARMED');
    await r.s.on({ type: 'wake', score: 0.9 }); expect(r.s.state).toBe('LISTENING');
    expect(r.log.slice(0, 2)).toEqual(['capture 8000', 'chime start']);
    await r.s.on({ type: 'speechEnd' }); expect(r.s.view).toMatchObject({ state: 'AWAITING_CONFIRMATION', how: 'Say “Yes, remind me”, or tap.' }); expect(await tasks(r)).toEqual([]);
    await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('FOLLOW_UP');
    await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('AWAITING_CONFIRMATION'); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('FOLLOW_UP');
    await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('ARMED');
    expect(r.states.slice(0, 14)).toEqual(['IDLE', 'ARMED', 'WAKE_WORD_DETECTED', 'ACTIVATION_FEEDBACK', 'LISTENING', 'TRANSCRIBING', 'UNDERSTANDING', 'PLANNING_ACTION', 'AWAITING_CONFIRMATION', 'UNDERSTANDING', 'PLANNING_ACTION', 'EXECUTING', 'RESPONDING', 'FOLLOW_UP']);
    expect((await tasks(r))[0]!.slice(1, 3)).toEqual(['2026-12-28', '10:00']);
    expect(r.log.filter((x) => x.startsWith('say'))).toEqual(['say Remind you tomorrow at 9 AM: Call the bank? Say “Yes, remind me”, or tap.', "say I'll remind you tomorrow at 9 AM: Call the bank.", expect.stringContaining('10 AM'), 'say Moved to tomorrow at 10 AM: Call the bank.']);
  });
  it('understands a request that was complete before the app had started', async () => {
    let open: () => void = () => undefined;
    const r = await room(['Add a task buy stamps'], {}, { capture: () => new Promise((ok) => { open = ok; }) });
    const w = r.s.on({ type: 'activate' }); await r.s.on({ type: 'speechEnd' }); open(); await vi.waitFor(() => expect(r.s.state).toBe('AWAITING_CONFIRMATION')); open(); await w;
    expect(r.s.view.question).toBe('Add “Buy stamps”?');
  });
  it('says that something waits in a notification', async () => { const w = await world(null, { open: async () => false }); expect((await tell(w, 'Open settings')).say).toBe('It is ready. Tap the notification to open it.'); });
  it('adds by voice, and deletes by a tap', async () => {
    const r = await room(['Add a task buy stamps', 'Yes, add it', 'Delete it', 'Yes']);
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); await r.s.on({ type: 'speechEnd' });
    await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' });
    expect(r.s.state).toBe('AWAITING_CONFIRMATION'); expect(r.s.view.question).toBe('Delete “Buy stamps”?'); expect(await r.repo.count('task')).toBe(1);
    const said = r.mouth.say.mock.calls.length; await r.s.on({ type: 'speechEnd' }); expect(await r.repo.count('task')).toBe(1); expect(r.mouth.say).toHaveBeenCalledTimes(said); expect(r.log).toContain('say Delete “Buy stamps”? Only a tap on the screen counts for this.');
    await r.s.approve(r.s.view.ask); expect(await r.repo.count('task')).toBe(0);
  });
  it('changes nothing when the answer never comes', async () => {
    const r = await room(['Add a task buy stamps', 'Delete it']);
    await r.s.on({ type: 'activate' }); await r.s.on({ type: 'speechEnd' }); await r.s.approve(r.s.view.ask); await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' });
    expect(r.s.state).toBe('AWAITING_CONFIRMATION'); await r.s.on({ type: 'silence' }); expect(r.s.state).toBe('ARMED'); expect(await r.repo.count('task')).toBe(1);
  });
  it('ends after silence, and does not start twice from one phrase', async () => {
    const r = await room([]);
    await Promise.all([r.s.on({ type: 'wake', score: 1 }), r.s.on({ type: 'wake', score: 1 })]);
    expect(r.log.filter((x) => x.startsWith('capture'))).toHaveLength(1);
    await r.s.on({ type: 'silence' }); expect(r.s.state).toBe('ARMED');
  });
  it('ends without a word when there were no words', async () => { const r = await room(['']); await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); expect(r.s.view).toMatchObject({ state: 'ARMED', reply: { show: expect.stringContaining("didn't catch") } }); expect(r.mouth.say).not.toHaveBeenCalled(); });
  it('a stop during transcription wins over the late words', async () => {
    let finish: (s: string) => void = () => undefined;
    const r = await room([], {}, { transcript: () => new Promise((ok) => { finish = ok; }) });
    await r.s.on({ type: 'wake', score: 1 }); const wait = r.s.on({ type: 'speechEnd' });
    await r.s.stop(); finish('Add a task buy stamps'); await wait;
    expect(await r.repo.count('task')).toBe(0); expect(r.s.state).toBe('ARMED'); expect(r.log).toContain('drop');
  });
  it('is cut short by the wake phrase while it speaks', async () => {
    const r = await room(['What is the rent?']); await note(r.repo, 'Lease', 'The rent is 900 EUR.'); let cut: (v: boolean) => void = () => undefined;
    r.mouth.say.mockImplementationOnce(() => new Promise((ok) => { cut = ok; }));
    await r.s.on({ type: 'wake', score: 1 }); const wait = r.s.on({ type: 'speechEnd' });
    await vi.waitFor(() => expect(r.s.state).toBe('RESPONDING'));
    await r.s.on({ type: 'wake', score: 1 }); cut(false); await wait;
    expect(r.s.state).toBe('LISTENING'); expect(r.mouth.hush).toHaveBeenCalled();
  });
  it('a call ends it, and it comes back afterwards', async () => {
    const r = await room([]);
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'interrupted', why: 'call' });
    expect(r.s.view).toMatchObject({ state: 'INTERRUPTED', why: 'call', armed: false });
    await r.s.on({ type: 'wake', score: 1 }); expect(r.s.state).toBe('INTERRUPTED');
    await r.s.on({ type: 'resumed' }); expect(r.s.state).toBe('ARMED');
  });
  it('says that it hears somebody only while somebody speaks', async () => {
    const r = await room(['Add a task buy stamps']);
    await r.s.on({ type: 'activate' }); expect(r.s.view).toMatchObject({ state: 'LISTENING', hears: false });
    await r.s.on({ type: 'speechStart' }); expect(r.s.view).toMatchObject({ state: 'LISTENING', hears: true });
    await r.s.on({ type: 'speechEnd' }); expect(r.s.view).toMatchObject({ state: 'AWAITING_CONFIRMATION', hears: false }); await r.s.approve(r.s.view.ask); expect(r.s.view).toMatchObject({ state: 'FOLLOW_UP', hears: false });
    await r.s.on({ type: 'speechStart' }); expect(r.s.view.hears).toBe(true);
    await r.s.on({ type: 'interrupted', why: 'call' }); expect(r.s.view).toMatchObject({ state: 'INTERRUPTED', hears: false, armed: false });
  });
  it.each(['restarted', 'microphone taken', 'permission', 'recording'] as const)('does not claim to listen after: %s', async (why) => {
    const r = await room([]); await r.s.on({ type: 'interrupted', why }); expect(r.s.view).toMatchObject({ state: 'INTERRUPTED', why, armed: false, hears: false });
    await r.s.on({ type: 'resumed' }); expect(r.s.view).toMatchObject({ state: 'ARMED', armed: true });
  });
  it('an interruption in the middle of a question carries nothing out', async () => {
    const r = await room(['Delete the bank task', 'Yes']); await tell(r, 'Remind me to call the bank tomorrow at 9');
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('AWAITING_CONFIRMATION');
    await r.s.on({ type: 'interrupted', why: 'call' }); await r.s.on({ type: 'speechEnd' }); await r.s.on({ type: 'resumed' });
    expect(await tasks(r)).toHaveLength(1);
  });
  it('never says it listens when the phone refused', async () => { const r = await room([], {}, { arm: async () => false }); expect(r.s.view).toMatchObject({ state: 'IDLE', armed: false }); });
  it('stopped from the notification, it says so', async () => { const r = await room([]); await r.s.on({ type: 'closed' }); expect(r.s.view).toMatchObject({ state: 'IDLE', armed: false }); });
  it.each([true, false])('a failure to understand stays to be read, and is not spoken (%s)', async (speak) => {
    const r = await room([], { speak }, { transcript: async () => { throw new Error('no engine'); } });
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' });
    expect(r.s.state).toBe('ARMED'); expect(r.s.view).toMatchObject({ why: 'transcription', reply: { failed: true } }); expect(r.s.view.reply!.show).toContain('could not be written down');
    expect(r.log.filter((x) => x.startsWith('say'))).toHaveLength(0);
    await r.s.on({ type: 'wake', score: 1 }); expect(r.s.view).toMatchObject({ why: '', reply: null });
  });
  it('keeps what was done in sight when the microphone fails afterwards', async () => {
    let n = 0; const r = await room(['Add a task buy stamps'], { speak: false }, { capture: async () => { if (++n > 2) throw new Error('busy'); } });
    await r.s.on({ type: 'activate' }); await r.s.on({ type: 'speechEnd' }); await r.s.approve(r.s.view.ask);
    expect(r.s.state).toBe('ERROR'); expect(r.s.view.reply!.show).toMatch(/^Added: Buy stamps\.\n\nThe microphone/); expect(r.s.view.reply).toMatchObject({ undo: true, failed: true });
  });
  it('says why when the microphone fails, and stops saying it once it is back', async () => {
    const r = await room([], { speak: false }, { capture: async () => { throw new Error('busy'); } });
    await r.s.on({ type: 'wake', score: 1 }); expect(r.s.view).toMatchObject({ state: 'ERROR', reply: { failed: true } }); expect(r.s.view.reply!.show).toContain('microphone');
    await r.s.on({ type: 'resumed' }); expect(r.s.view).toMatchObject({ state: 'ARMED', reply: null });
  });
  it('a microphone failure is an error state, a failed transcription is not the end', async () => {
    const a = await room([], {}, { capture: async () => { throw new Error('busy'); } }); await a.s.on({ type: 'wake', score: 1 }); expect(a.s.view).toMatchObject({ state: 'ERROR', armed: false }); await a.s.on({ type: 'resumed' }); expect(a.s.state).toBe('ARMED');
    const b = await room([], {}, { transcript: async () => { throw new Error('no model'); } }); await b.s.on({ type: 'wake', score: 1 }); await b.s.on({ type: 'speechEnd' }); expect(b.s.state).toBe('ARMED');
  });
  it('without a follow-up time it ends after the answer, but still waits when it has asked something', async () => {
    const r = await room(['What is the rent?', 'Delete the stamps', 'no'], { followUpMs: 0 }); await note(r.repo, 'Lease', 'The rent is 900 EUR.'); await r.repo.put('task', null, { title: 'Buy stamps' });
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('ARMED');
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('AWAITING_CONFIRMATION');
  });
  it('switched off, nothing wakes it', async () => { const r = await room([]); await r.s.disable(); await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'activate' }); expect(r.s.state).toBe('DISABLED'); expect(r.log).toContain('disarm'); });
});
void fromIso;

describe('found with spoken requests nobody had tuned the rules for', () => {
  const at = new Date(2026, 11, 28, 10, 0), signal = new AbortController().signal, none = async () => { throw new Error('not here'); };
  async function hear(text: string, titles = ['Tailor', 'School fees', 'Car service']) {
    const repo = await newRepo(() => at.getTime());
    for (const title of titles) await repo.put('task', null, { title, notes: '', priority: 0, category: '', due_date: '2026-12-30', due_time: '09:00', remind_at: null, item_id: null, recurrence: null, done_at: null, series_id: null, created_at: at.getTime() });
    const b = new Brain({ repo, now: () => at, outside: { open: none, record: none, timer: none, dial: none, message: none, share: none, stopListening: none }, ask: none, llm: () => null, events: () => undefined, standing: async () => ({ locked: false, currency: 'INR', name: '' }) }); b.touched = true;
    const t = await b.hear(text, signal); return t.type === 'run' || t.type === 'confirm' ? { how: t.type, a: t.plan.actions[0]!.action, p: t.plan.actions[0]!.parameters as Record<string, unknown> } : { how: t.type, a: '', p: {} };
  }
  it('the time may come first', async () => {
    expect(await hear('In half an hour, remind me to turn off the pump.')).toMatchObject({ a: 'create_reminder', p: { title: 'Turn off the pump', due_time: '10:30' } });
    expect(await hear('Tomorrow at 9 remind me to call Ravi')).toMatchObject({ a: 'create_reminder', p: { title: 'Call Ravi', due_date: '2026-12-29', due_time: '09:00' } });
  });
  it('a note about a day is a note, and moves nothing', async () => expect(await hear('Make a note that the plumber comes on Monday')).toMatchObject({ a: 'save_note' }));
  it('a finished thing nobody knows does not become something to do', async () => expect((await hear('I have finished the washing machine')).a).toBe(''));
  it('a name one letter off is found, and always asked about', async () => {
    expect(await hear('Move the school feeds to tomorrow')).toMatchObject({ how: 'confirm', a: 'reschedule_task', p: { title: 'School fees' } });
    expect(await hear('Remove the tailer task')).toMatchObject({ how: 'confirm', a: 'delete_task', p: { title: 'Tailor' } });
    expect((await hear('Remove the trailer task', ['Trainer', 'Trailers park'])).how).not.toBe('run');
  });
  it('one or many sound the same in Hindi and Telugu', async () => {
    expect(await hear('पासपोर्ट फोटो वाला टास्क हटा दो', ['Passport photos'])).toMatchObject({ how: 'confirm', a: 'delete_task' }); expect(await hear('పాస్‌పోర్ట్ ఫోటోల టాస్క్ తొలగించు', ['Passport photos'])).toMatchObject({ how: 'confirm', a: 'delete_task' });
    expect(soundsAlike('class', 'कल')).toBe(false); expect(soundsAlike('bus', 'बी')).toBe(false);
  });
  it('10 tonight is ten at night', async () => expect(await hear('Remind me to lock the back door 10 tonight')).toMatchObject({ p: { due_time: '22:00' } }));
  it('a lost first sound, only for what adds or shows', async () => {
    expect((await hear("I'd pick up the laundry to my tasks")).a).toBe('create_task'); expect((await hear('Share me my tasks')).a).toBe('open_screen');
    expect((await hear('Star of a time of for 25 minutes')).a).toBe('set_timer'); expect((await hear('Cancel the timer for 25 minutes')).a).not.toBe('set_timer'); expect(await hear('iPad 120 rupees for parking')).toMatchObject({ a: 'record_expense', p: { amount_minor: 12000 } });
    expect((await hear('I added milk to my tasks')).a).not.toBe('create_task'); expect((await hear('Set time for 10 minutes')).a).toBe('set_timer');
  });
});
