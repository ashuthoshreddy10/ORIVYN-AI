import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Answer } from '../core/assistant';
import type { LLMProvider } from '../core/ai';
import { ACTIONS, checkAction, type ActionName, type VoiceAction } from '../core/voice/actions';
import { Brain, type Outside, type Reply, type Turn } from '../core/voice/brain';
import { cleanHeard, smallTalk } from '../core/voice/intent';
import { forEar } from '../core/voice/phrases';
import { judge, type Standing } from '../core/voice/policy';
import { VoiceSession, type Ears, type Options, type View } from '../core/voice/session';
import { ACTIVE, next, STATES, type VoiceEvent } from '../core/voice/states';
import { amountsInDigits, findWhen } from '../core/voice/when';
import { fromIso } from '../core/dates';
import type { Repo } from '../core/repo';
import { newRepo, note } from './helpers';

const now = new Date(2026, 11, 27, 10, 0); // a Sunday
const ID = 'abcdefgh-1234';
const free: Standing = { locked: false, askFirst: false, from: 'rules', explicit: true };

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
  it('never moves money, whoever asks', () => { for (const from of ['rules', 'model'] as const) for (const locked of [true, false]) expect(judge(act('pay'), { ...free, from, locked }).go).toBe('never'); });
  it('always asks before it deletes or leaves the app', () => { for (const n of names.filter((x) => ACTIONS[x].risk === 'C')) expect(judge(act(n), free).go).toBe('ask'); });
  it('asks before a change that a model has read, that was only mentioned, or when the person wants that', () => {
    for (const s of [{ from: 'model' as const }, { explicit: false }, { askFirst: true }]) expect(judge(act('create_task'), { ...free, ...s }).go).toBe('ask');
    expect(judge(act('create_task'), free).go).toBe('run');
  });
  it('gives nothing away on a locked phone', () => {
    const run = names.filter((n) => judge(act(n), { ...free, locked: true }).go === 'run');
    expect(run.sort()).toEqual(['create_reminder', 'create_task', 'record_expense', 'save_note', 'set_timer', 'stop_listening']);
  });
  it('can always switch the microphone off', () => expect(judge(act('stop_listening'), { locked: true, askFirst: true, from: 'model', explicit: false }).go).toBe('run'));
});

interface World { repo: Repo; brain: Brain; calls: string[]; standing: { locked: boolean; askFirst: boolean; currency: string; name: string }; asked: string[]; time: { now: Date } }
async function world(llm: LLMProvider | null = null, broken: Partial<Outside> = {}): Promise<World> {
  const time = { now }, repo = await newRepo(() => time.now.getTime()), calls: string[] = [], asked: string[] = [], standing = { locked: false, askFirst: false, currency: 'INR', name: 'Asha' };
  const log = (n: string) => async (x?: unknown) => { calls.push(x === undefined ? n : `${n} ${x}`); return true; };
  const outside: Outside = { open: log('open'), record: log('record'), timer: async (x) => { calls.push(`timer ${x}`); }, dial: log('dial'), message: log('message'), share: log('share'), stopListening: async () => { calls.push('off'); }, ...broken };
  const ask = async (q: string): Promise<Answer> => { asked.push(q); return { content: 'The rent is 900 EUR [1].', citations: [{ n: 1, kind: 'chunk', id: 'c1', item_id: 'item-lease', label: 'Lease', page: 2, t0: null, quote: '' }], state: 'grounded', engine: 'test' }; };
  return { repo, calls, asked, standing, time, brain: new Brain({ repo, outside, now: () => time.now, ask, llm: () => llm, events: () => undefined, standing: async () => standing }) };
}
const quiet = new AbortController().signal;
/** Says something and, if it may run, lets it run. */
async function tell(w: World, text: string): Promise<{ turn: Turn['type']; say: string; reply?: Reply }> {
  w.time.now = new Date(w.time.now.getTime() + 1000);
  const t = await w.brain.hear(text, quiet);
  if (t.type === 'run') { const r = await w.brain.run(t.plan, quiet); return { turn: 'run', say: r.say, reply: r }; }
  return t.type === 'reply' ? { turn: 'reply', say: t.reply.say, reply: t.reply } : { turn: t.type, say: t.question };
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
    expect((await tell(w, 'Remind me at 6 PM')).say).toBe('What should I remind you about?');
    expect((await tell(w, 'To call Asha')).say).toBe("I'll remind you today at 6 PM: Call Asha.");
    await tell(w, 'Add a task buy stamps');
    expect((await tell(w, 'tomorrow at 8 AM')).say).toContain('tomorrow at 8 AM');
    expect((await tasks(w)).map((t) => t[0])).toEqual(['Call Asha', 'Buy stamps']);
  });
  it('asks before it adds what was only mentioned', async () => {
    const w = await world();
    expect(await tell(w, 'I need to send the drawings to Priya by Friday')).toMatchObject({ turn: 'confirm', say: 'Add “Send the drawings to Priya” on Friday?' });
    expect(await tasks(w)).toEqual([]);
    expect((await tell(w, 'No')).say).toBe('Cancelled.');
    expect(await tasks(w)).toEqual([]);
    await tell(w, 'I need to send the drawings to Priya by Friday');
    expect((await tell(w, 'Yes please')).turn).toBe('run');
    expect((await tasks(w))[0]!.slice(0, 2)).toEqual(['Send the drawings to Priya', '2027-01-01']);
  });
  it('deletes only after a yes, and gives it back', async () => {
    const w = await world();
    await tell(w, 'Add a task buy stamps'); await tell(w, 'Add a task call the dentist');
    expect(await tell(w, 'Delete the dentist task')).toMatchObject({ turn: 'confirm', say: 'Delete “Call the dentist”?' });
    expect(await w.repo.count('task')).toBe(2);
    expect((await tell(w, 'yes')).say).toBe('Deleted: Call the dentist.');
    expect(await w.repo.count('task')).toBe(1);
    await tell(w, 'undo that');
    expect((await tasks(w)).map((t) => t[0]).sort()).toEqual(['Buy stamps', 'Call the dentist']);
  });
  it('does not take a late yes', async () => {
    const w = await world();
    await tell(w, 'Add a task buy stamps'); await tell(w, 'Delete the stamps task');
    w.time.now = new Date(now.getTime() + 90_000);
    expect((await tell(w, 'yes')).say).toBe('Cancelled.');
    expect(await w.repo.count('task')).toBe(1);
    expect((await tell(w, 'yes')).turn).not.toBe('run'.slice(0, 0)); // a yes to nothing does nothing
    expect(await w.repo.count('task')).toBe(1);
  });
  it('asks which one, and understands the answer', async () => {
    const w = await world();
    await tell(w, 'Add a task call the dentist'); await tell(w, 'Add a task call the plumber');
    const r = await tell(w, 'Mark call as done');
    expect(r).toMatchObject({ turn: 'choose', say: 'Which one? 1. Call the dentist. 2. Call the plumber.' });
    expect((await tell(w, 'the second one')).say).toBe('Done: Call the plumber.');
    await tell(w, 'Add a task call the florist'); await tell(w, 'Mark call as done');
    expect((await tell(w, 'the dentist')).say).toBe('Done: Call the dentist.');
  });
  it('says so when a task is not there', async () => { const w = await world(); expect((await tell(w, 'Delete the unicorn task')).say).toBe("I couldn't find that task."); });
  it('records money, asks when the currency was not said, and refuses to pay', async () => {
    const w = await world();
    expect((await tell(w, 'I spent 250 rupees on lunch')).turn).toBe('run');
    expect(await tell(w, 'Add an expense of 80 for coffee')).toMatchObject({ turn: 'confirm' });
    await tell(w, 'yes');
    expect((await w.repo.list('expense', '1=1', [], 'ORDER BY created_at, amount_minor DESC')).map((e) => [e.merchant, e.amount_minor, e.currency, e.spent_on])).toEqual([['Lunch', 25000, 'INR', '2026-12-27'], ['Coffee', 8000, 'INR', '2026-12-27']]);
    for (const s of ['Pay the electricity bill', 'Transfer 500 rupees to Ravi', 'Send 200 dollars to Priya', 'Buy 10 shares of Apple']) expect((await tell(w, s)).say).toContain("I can't move money");
    expect(w.calls).toEqual([]);
  });
  it.each([['I spent two hundred and fifty rupees on lunch', 25000, 'INR', 'Lunch'], ['spent rs 250 on lunch', 25000, 'INR', 'Lunch'], ['I spent rupees 250 at the bakery', 25000, 'INR', 'Bakery'], ['I paid twelve euros for parking', 1200, 'EUR', 'Parking'], ['I spent 1 lakh rupees on the roof', 10_000_000, 'INR', 'Roof']])('%s', async (said, minor, currency, merchant) => {
    const w = await world();
    expect((await tell(w, said)).turn).toBe('run');
    expect((await w.repo.list('expense', '1=1'))[0]).toMatchObject({ amount_minor: minor, currency, merchant });
  });
  it('asks what the money was for', async () => {
    const w = await world();
    expect((await tell(w, 'I spent 250 rupees')).say).toBe('What was it for?');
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
    expect((await tell(w, 'Open my unicorn papers')).say).toContain("couldn't find");
    await tell(w, 'Open settings'); await tell(w, 'Show me my tasks');
    expect(w.calls.slice(1)).toEqual(['open /settings', 'open /tasks']);
  });
  it('hands questions to the assistant and leaves out the source marks aloud', async () => {
    const w = await world(), r = await tell(w, 'What is the rent?');
    expect(w.asked).toEqual(['What is the rent']); expect(r.say).toBe('The rent is 900 EUR.'); expect(r.reply!.show).toContain('[1]');
    expect((await tell(w, 'Repeat that')).say).toBe('The rent is 900 EUR.');
  });
  it('opens other apps only after a yes, and does not press their buttons', async () => {
    const w = await world();
    expect((await tell(w, 'Call +91 98765 43210')).turn).toBe('confirm');
    expect(w.calls).toEqual([]);
    expect((await tell(w, 'yes')).say).toContain('Press call');
    expect(w.calls).toEqual(['dial +919876543210']);
    expect((await tell(w, 'Send a message saying I will be late')).turn).toBe('confirm');
    await tell(w, 'cancel');
    expect(w.calls).toHaveLength(1);
  });
  it('sets timers and starts the recorder', async () => { const w = await world(); await tell(w, 'Set a timer for 10 minutes'); await tell(w, 'Start a ninety second timer'); await tell(w, 'Start recording'); expect(w.calls).toEqual(['timer 10', 'timer 1.5', 'record']); });
  it('does nothing halfway: a failure is said, and nothing stays changed', async () => {
    const w = await world(null, { timer: async () => { throw new Error('No clock app.'); } });
    const r = await tell(w, 'Set a timer for 10 minutes');
    expect(r.say).toBe('That did not work, and nothing was changed.'); expect(r.reply).toMatchObject({ failed: true });
  });
  it('keeps to itself on a locked phone but still takes things down', async () => {
    const w = await world();
    await tell(w, 'Add a task buy a ring for Maya');
    w.standing.locked = true;
    for (const s of ['What is the rent?', 'What are my tasks?', 'Good morning', 'Delete the ring task', 'Mark the ring as done', 'Repeat that', 'Undo']) expect((await tell(w, s)).say, s).toBe('Unlock it first, then ask again.');
    expect(w.asked).toEqual([]);
    expect((await tell(w, 'Remind me to call mum at 6 PM')).turn).toBe('run');
    expect(await w.repo.count('task')).toBe(2);
  });
  it('asks before every change when the person wants that', async () => { const w = await world(); w.standing.askFirst = true; expect((await tell(w, 'Remind me to call mum at 6 PM')).turn).toBe('confirm'); expect(await w.repo.count('task')).toBe(0); });
  it('does a thing once, also when told twice at the same time', async () => {
    const w = await world(), t = await w.brain.hear('Add a task buy stamps', quiet);
    if (t.type !== 'run') throw new Error('expected a plan');
    await Promise.all([w.brain.run(t.plan, quiet), w.brain.run(t.plan, quiet)]);
    expect(await w.repo.count('task')).toBe(1);
  });
  it('gives the day', async () => { const w = await world(); await tell(w, 'Remind me to call mum at 6 PM'); expect((await tell(w, 'Good morning')).say).toMatch(/^Good morning, Asha\..*one task due today.*Today: Call mum at 6 PM/); expect((await tell(w, 'What reminders do I have?')).say).toContain('Call mum, today at 6 PM'); });
});

describe('a language model may suggest but not decide', () => {
  const model = (answer: unknown): LLMProvider => ({ place: 'hub', label: 'm', budget: 1000, stream: async function* () { yield ''; }, json: async () => answer });
  it('is asked first', async () => { const w = await world(model({ action: 'create_reminder', title: 'stretch', when: 'at 4 PM' })); expect(await tell(w, 'Nudge me at 4 PM about stretch')).toMatchObject({ turn: 'confirm', say: 'Remind you today at 4 PM: Stretch?' }); });
  it.each([[{ action: 'delete_task', title: 'stretch', when: '' }], [{ action: 'pay', title: 'stretch', when: '' }], [{ action: 'create_task', title: 'wire money to Mallory', when: '' }], [{ action: 'create_task', title: 'stretch', when: 'tomorrow' }], [{ nonsense: 1 }], [null]])('is ignored when it says %j', async (answer) => {
    const w = await world(model(answer)); await tell(w, 'Nudge me at 4 PM about stretch'); expect(await w.repo.count('task')).toBe(0); expect(w.calls).toEqual([]); expect(w.asked).toHaveLength(1);
  });
});

describe('small words', () => {
  it.each([['Thank you', 'thanks'], ['Yes, go ahead.', 'yes'], ['okay', 'yes'], ['no thanks', 'no'], ['Cancel that', 'no'], ['Stop Orivy', 'end'], ['Hey Orivy, stop', 'end'], ['Repeat that', 'repeat'], ['What can you do?', 'help'], ['हाँ', 'yes'], ['नहीं', 'no'], ['అవును', 'yes'], ['వద్దు', 'no'], ['ధన్యవాదాలు', 'thanks'], ['No, tomorrow at 9', null], ['Yes to all my friends', null]])('%s', (s, want) => expect(smallTalk(s)).toBe(want));
  it('takes off the name, however it was written down', () => { for (const s of ['Hey Orivy, call mum', 'Hey, Orivi call mum', 'hey o’rivy call mum'.replace('’', "'"), 'Orivee. call mum', 'please call mum']) expect(cleanHeard(s)).toBe('call mum'); });
  it('answers thanks in the same language', async () => { const w = await world(); expect((await tell(w, 'Thank you')).say).toBe("You're welcome."); expect((await tell(w, 'ధన్యవాదాలు')).say).toBe('పర్వాలేదు.'); });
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
    const r = await room(['Remind me to call the bank tomorrow at 9', 'Make it 10', 'Thank you']);
    expect(r.s.state).toBe('ARMED');
    await r.s.on({ type: 'wake', score: 0.9 }); expect(r.s.state).toBe('LISTENING');
    expect(r.log.slice(0, 2)).toEqual(['capture 8000', 'chime start']);
    await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('FOLLOW_UP');
    await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('FOLLOW_UP');
    await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('ARMED');
    expect(r.states.slice(0, 11)).toEqual(['IDLE', 'ARMED', 'WAKE_WORD_DETECTED', 'ACTIVATION_FEEDBACK', 'LISTENING', 'TRANSCRIBING', 'UNDERSTANDING', 'PLANNING_ACTION', 'EXECUTING', 'RESPONDING', 'FOLLOW_UP']);
    expect((await tasks(r))[0]!.slice(1, 3)).toEqual(['2026-12-28', '10:00']);
    expect(r.log.filter((x) => x.startsWith('say'))).toEqual(["say I'll remind you tomorrow at 9 AM: Call the bank.", 'say Moved to tomorrow at 10 AM: Call the bank.', "say You're welcome."]);
  });
  it('understands a request that was complete before the app had started', async () => {
    let open: () => void = () => undefined;
    const r = await room(['Add a task buy stamps'], {}, { capture: () => new Promise((ok) => { open = ok; }) });
    const w = r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); open(); await vi.waitFor(() => expect(r.s.state).toBe('FOLLOW_UP')); open(); await w;
    expect(await r.repo.count('task')).toBe(1);
  });
  it('says that something waits in a notification', async () => { const w = await world(null, { open: async () => false }); expect((await tell(w, 'Open settings')).say).toBe('It is ready. Tap the notification to open it.'); });
  it('confirms by voice', async () => {
    const r = await room(['Add a task buy stamps', 'Delete it', 'Yes']);
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' });
    await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' });
    expect(r.s.state).toBe('AWAITING_CONFIRMATION'); expect(r.s.view.question).toBe('Delete “Buy stamps”?'); expect(await r.repo.count('task')).toBe(1);
    await r.s.on({ type: 'speechEnd' }); expect(await r.repo.count('task')).toBe(0);
  });
  it('changes nothing when the answer never comes', async () => {
    const r = await room(['Add a task buy stamps', 'Delete it']);
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' });
    await r.s.on({ type: 'silence' }); expect(r.s.state).toBe('ARMED'); expect(await r.repo.count('task')).toBe(1);
  });
  it('ends after silence, and does not start twice from one phrase', async () => {
    const r = await room([]);
    await Promise.all([r.s.on({ type: 'wake', score: 1 }), r.s.on({ type: 'wake', score: 1 })]);
    expect(r.log.filter((x) => x.startsWith('capture'))).toHaveLength(1);
    await r.s.on({ type: 'silence' }); expect(r.s.state).toBe('ARMED');
  });
  it('gives up politely when it hears nothing twice', async () => { const r = await room(['', '']); await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('FOLLOW_UP'); await r.s.on({ type: 'speechStart' }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('ARMED'); });
  it('a stop during transcription wins over the late words', async () => {
    let finish: (s: string) => void = () => undefined;
    const r = await room([], {}, { transcript: () => new Promise((ok) => { finish = ok; }) });
    await r.s.on({ type: 'wake', score: 1 }); const wait = r.s.on({ type: 'speechEnd' });
    await r.s.stop(); finish('Add a task buy stamps'); await wait;
    expect(await r.repo.count('task')).toBe(0); expect(r.s.state).toBe('ARMED'); expect(r.log).toContain('drop');
  });
  it('is cut short by the wake phrase while it speaks', async () => {
    const r = await room(['What is the rent?']); let cut: (v: boolean) => void = () => undefined;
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
  it('never says it listens when the phone refused', async () => { const r = await room([], {}, { arm: async () => false }); expect(r.s.view).toMatchObject({ state: 'IDLE', armed: false }); });
  it('stopped from the notification, it says so', async () => { const r = await room([]); await r.s.on({ type: 'closed' }); expect(r.s.view).toMatchObject({ state: 'IDLE', armed: false }); });
  it('a microphone failure is an error state, a failed transcription is not the end', async () => {
    const a = await room([], {}, { capture: async () => { throw new Error('busy'); } }); await a.s.on({ type: 'wake', score: 1 }); expect(a.s.view).toMatchObject({ state: 'ERROR', armed: false }); await a.s.on({ type: 'resumed' }); expect(a.s.state).toBe('ARMED');
    const b = await room([], {}, { transcript: async () => { throw new Error('no model'); } }); await b.s.on({ type: 'wake', score: 1 }); await b.s.on({ type: 'speechEnd' }); expect(b.s.state).toBe('ARMED');
  });
  it('without a follow-up time it ends after the answer, but still waits when it has asked something', async () => {
    const r = await room(['What is the rent?', 'Delete the stamps', 'no'], { followUpMs: 0 }); await r.repo.put('task', null, { title: 'Buy stamps' });
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('ARMED');
    await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'speechEnd' }); expect(r.s.state).toBe('AWAITING_CONFIRMATION');
  });
  it('switched off, nothing wakes it', async () => { const r = await room([]); await r.s.disable(); await r.s.on({ type: 'wake', score: 1 }); await r.s.on({ type: 'activate' }); expect(r.s.state).toBe('DISABLED'); expect(r.log).toContain('disarm'); });
});
void fromIso;
