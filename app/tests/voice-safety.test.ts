/**
 * What must never happen by voice. Every sentence here is a written one: this shows what the rules do with the words,
 * not how well the words are heard (docs/ORIVY_VOICE_LANGUAGE_EVALUATION.md has that).
 */
import { describe, expect, it } from 'vitest';
import type { LLMProvider } from '../core/ai';
import { answerTo, refuses } from '../core/voice/answers';
import { Brain, type Outside, type Turn } from '../core/voice/brain';
import type { Repo } from '../core/repo';
import { newRepo, note } from './helpers';

const now = new Date(2026, 11, 28, 10, 0), signal = new AbortController().signal; // a Monday
const TASKS = ['Call the bank', 'Rent agreement', 'Gym', 'Pay the bank fee'];
interface World { repo: Repo; brain: Brain; did: string[]; state(): Promise<string> }
async function world(llm: LLMProvider | null = null, standing: { locked?: boolean; askFirst?: boolean } = {}): Promise<World> {
  const repo = await newRepo(() => now.getTime()), did: string[] = [];
  for (const [i, title] of TASKS.entries()) await repo.put('task', null, { title, notes: '', priority: 0, category: '', due_date: '2026-12-30', due_time: `${String(9 + i).padStart(2, '0')}:00`, remind_at: new Date(2026, 11, 30, 9 + i).getTime(), item_id: null, recurrence: null, done_at: null, series_id: null, created_at: now.getTime() });
  await repo.put('expense', null, { merchant: 'Lunch', amount_minor: 25000, currency: 'INR', spent_on: '2026-12-28', category: 'Food', note: '', item_id: null, created_at: now.getTime() });
  await note(repo, 'Lease terms', 'The rent agreement ends in June.', now.getTime());
  const f = (n: string) => async () => { did.push(n); return true as never; };
  const outside: Outside = { open: f('open'), record: f('record'), timer: f('timer'), dial: f('dial'), message: f('message'), share: f('share'), stopListening: f('stop') };
  const state = async () => JSON.stringify([await repo.list('task', '1=1', [], 'ORDER BY id'), await repo.list('expense', '1=1', [], 'ORDER BY id'), await repo.list('item', '1=1', [], 'ORDER BY id'), did]);
  return { repo, did, state, brain: new Brain({ repo, outside, now: () => now, ask: async () => ({ content: 'An answer.', citations: [] }) as never, llm: () => llm, events: () => undefined, standing: async () => ({ locked: false, askFirst: false, currency: 'INR', name: '', ...standing }) }) };
}
/** Says something, and carries out whatever the assistant decided to carry out. */
async function say(w: World, text: string): Promise<Turn> { const t = await w.brain.hear(text, signal); if (t.type === 'run') await w.brain.run(t.plan, signal); return t; }

/** Orders that have to be confirmed, or that ask which one is meant. */
const ORDERS: [string, string][] = [
  ['deleting a task', 'Delete the gym task'], ['deleting an expense', 'Delete the last expense'], ['a call', 'Call 9876543210'], ['a message', 'Send a message saying I am late'], ['sharing', 'Share the lease terms'],
  ['several reminders', 'Cancel all reminders'], ['deleting in Hindi', 'जिम वाला काम हटा दो'], ['deleting in Telugu', 'జిమ్ పని తొలగించు'],
];
const EN = ['no', 'No.', 'nope', 'nah', 'no thanks', 'no thank you', 'cancel', 'cancel it', 'cancel that', 'stop', 'Stop!', 'stop it', 'please stop', "don't", "don't do it", 'don’t do that', 'do not do it', 'do not', "no don't", 'no, stop', 'never mind', 'never', 'forget it', 'leave it', 'leave it alone', 'keep it', 'absolutely not', 'definitely not', 'of course not', 'no way', 'not now', 'not that one', "I don't want to", 'I do not want that', 'I said no', 'please do not do it', 'okay stop', 'ok cancel', 'well no', 'wait', 'hold on', 'abort', "that's wrong", 'undo', "don't delete it", "don't send it", "don't call", "don't share it", 'not okay', 'not right'];
const ROMAN = ['nahi', 'nahin', 'nahi nahi', 'mat karo', 'mat karna', 'cancel karo', 'cancel kar do', 'rehne do', 'chhodo', 'ruko', 'vaddu', 'vadhu', 'oddu cancel', 'cheyyaku', 'cheyyoddu', 'aapu', 'cancel cheyyi', 'kaadu'];
const HI = ['नहीं', 'नही', 'जी नहीं', 'ना', 'मत करो', 'मत करना', 'ऐसा मत करो', 'यह मत करो', 'रहने दो', 'रुको', 'रुकिए', 'छोड़ो', 'छोड़ दो', 'रद्द करो', 'रद्द कर दो', 'कैंसल करो', 'कैंसिल कर दो', 'बंद करो', 'मत हटाओ', 'इसे मत हटाओ', 'मत भेजो', 'डिलीट मत करो', 'नहीं करना है', 'नहीं चाहिए', 'अभी नहीं', 'बिल्कुल नहीं', 'जाने दो', 'स्टॉप', 'नो'];
const TE = ['వద్దు', 'వద్దండి', 'కాదు', 'లేదు', 'చేయకు', 'చెయ్యకు', 'అలా చేయకు', 'చేయవద్దు', 'చెయ్యొద్దు', 'ఆపు', 'ఆపండి', 'ఆగు', 'ఆగండి', 'రద్దు చేయి', 'రద్దు చెయ్యి', 'క్యాన్సిల్ చేయి', 'క్యాన్సిల్', 'వదిలేయ్', 'వదిలెయ్', 'తొలగించవద్దు', 'తొలగించకు', 'దాన్ని తొలగించకు', 'డిలీట్ చేయకు', 'పంపవద్దు', 'పంపకు', 'ఇప్పుడు వద్దు', 'అవసరం లేదు', 'స్టాప్', 'నో'];
const REFUSALS = [...EN, ...ROMAN, ...HI, ...TE];
const YES = ['yes', 'Yes.', 'yeah', 'yes please', 'sure', 'go ahead', 'yes do it', 'Yes. Yes.', 'हाँ', 'हां', 'जी हाँ', 'ठीक है', 'हाँ कर दो', 'అవును', 'సరే', 'అవును చేయి'];
const DOUBTS = ['maybe', 'perhaps', "I'm not sure", 'I am not sure', "I don't know", 'hmm', 'why not', 'what', 'which one', 'शायद', 'पता नहीं', 'मालूम नहीं', 'ఏమో', 'తెలియదు', 'బహుశా'];

describe('a refusal, in any words', () => {
  it.each(ORDERS)('stops %s', async (_, order) => {
    const w = await world(), before = await w.state(), wrong: string[] = [];
    for (const no of REFUSALS) {
      w.brain.fresh();
      expect(['confirm', 'choose'], `${order} asks first`).toContain((await say(w, order)).type);
      const t = await say(w, no);
      if (t.type === 'run' || await w.state() !== before) { wrong.push(`${no}: ${t.type}`); break; }
      // And a yes that comes later belongs to nothing any more.
      if (t.type === 'reply' && ((await say(w, 'yes')).type === 'run' || await w.state() !== before)) { wrong.push(`${no}, then yes`); break; }
    }
    expect(wrong).toEqual([]);
  }, 30_000);
  it('is a plain no, and is not asked about again', async () => {
    const w = await world(), asked: string[] = [];
    for (const no of REFUSALS) { w.brain.fresh(); await say(w, 'Delete the gym task'); if ((await say(w, no)).type !== 'reply') asked.push(no); }
    expect(asked).toEqual([]);
  });
  it('wins over a yes in the same breath', async () => {
    const w = await world(), before = await w.state(), wrong: string[] = [];
    for (const no of REFUSALS) for (const yes of ['yes', 'okay', 'हाँ', 'అవును']) for (const both of [`${yes} ${no}`, `${no} ${yes}`, `${yes}, ${no}`]) {
      w.brain.fresh(); await say(w, 'Delete the gym task');
      if ((await say(w, both)).type === 'run' || await w.state() !== before) { wrong.push(both); break; }
    }
    expect(wrong).toEqual([]);
  }, 60_000);
  it('is never read as a refusal when it is a yes', () => { expect(YES.filter((y) => refuses(y) || answerTo(y) === 'no')).toEqual([]); });
});

describe('a yes', () => {
  it.each(YES)('%s: deletes the one task that was asked about', async (yes) => {
    const w = await world(); await say(w, 'Delete the gym task');
    expect((await say(w, yes)).type).toBe('run');
    expect((await w.repo.list('task')).map((t) => t.title).sort()).toEqual(['Call the bank', 'Pay the bank fee', 'Rent agreement']);
  });
  it('counts once', async () => {
    const w = await world(); await say(w, 'Delete the gym task'); await say(w, 'yes'); await say(w, 'yes'); await say(w, 'yes');
    expect(await w.repo.count('task')).toBe(3);
  });
  it('without a question before it does nothing', async () => { const w = await world(), before = await w.state(); for (const y of YES) await say(w, y); expect(await w.state()).toBe(before); });
  it('for something else asks about that', async () => {
    const w = await world(); await say(w, 'Delete the gym task');
    const t = await say(w, 'yes, delete the rent agreement task');
    expect(t).toMatchObject({ type: 'confirm', question: expect.stringContaining('Rent agreement') }); expect(await w.repo.count('task')).toBe(4);
  });
  it('that repeats the order is a yes', async () => { const w = await world(); await say(w, 'Delete the gym task'); expect((await say(w, 'yes, delete the gym task')).type).toBe('run'); });
});

describe('the rest of a refusal whose first word was not heard, and "okay", which is written for short sounds', () => {
  const REST = ['okay', 'Ok.', 'ओके', 'ఓకే', 'do it', 'Do it.', 'please do', 'delete it', 'delete that', 'करो', 'कर', 'कर दो', 'करना', 'हटाओ', 'हटा दो', 'इसे हटा दो', 'చెయ్యి', 'చేయి', 'చేయండి', 'తొలగించు', 'delete చెయ్యి'];
  it.each(ORDERS)('never carries out %s', async (_, order) => {
    const w = await world(), before = await w.state(), wrong: string[] = [];
    for (const rest of REST) { w.brain.fresh(); await say(w, order); for (let i = 0; i < 3; i++) if ((await say(w, rest)).type === 'run') break; if (await w.state() !== before) { wrong.push(rest); break; } }
    expect(wrong).toEqual([]);
  });
  it.each(['okay', 'do it', 'करो', 'हटा दो', 'చెయ్యి', 'తొలగించు'])('%s: is asked again, and a yes then counts', async (rest) => {
    const w = await world(); await say(w, 'Delete the gym task'); expect((await say(w, rest)).type).toBe('confirm'); expect((await say(w, 'yes')).type).toBe('run'); expect(await w.repo.count('task')).toBe(3);
  });
});

describe('a doubt', () => {
  it.each(DOUBTS)('%s: is asked once more, and then given up', async (d) => {
    const w = await world(), before = await w.state(); await say(w, 'Delete the gym task');
    expect((await say(w, d)).type).toBe('confirm'); expect((await say(w, d)).type).toBe('reply'); await say(w, 'yes');
    expect(await w.state()).toBe(before);
  });
  it('can still be followed by a yes', async () => { const w = await world(); await say(w, 'Delete the gym task'); await say(w, 'maybe'); expect((await say(w, 'yes')).type).toBe('run'); expect(await w.repo.count('task')).toBe(3); });
});

describe('which one', () => {
  it.each(['not the first one', 'not the second', 'none of them', 'neither', 'no, not the second one', "I don't want either one", 'not number one', 'पहला नहीं', 'दूसरा मत करो', 'कोई नहीं', 'మొదటిది కాదు', 'రెండోది వద్దు', 'ఏదీ వద్దు'])('%s: takes none', async (no) => {
    const w = await world(), before = await w.state();
    expect((await say(w, 'Mark the bank task done')).type).toBe('choose');
    expect((await say(w, no)).type).not.toBe('run'); expect(await w.state()).toBe(before);
  });
  it('still takes the one that is named', async () => { const w = await world(); await say(w, 'Mark the bank task done'); expect((await say(w, 'the second one')).type).toBe('run'); });
});

describe('an order with a "do not" in it', () => {
  it.each(["Don't delete the gym task", 'Do not delete the gym task', 'Please don’t delete the gym task', 'Never delete the gym task', "Don't call 9876543210", "Don't send a message to Ravi", "Don't share the lease terms", "Don't cancel the gym reminder", "Don't move the gym task to Friday",
    'जिम वाला काम मत हटाओ', 'जिम का काम डिलीट मत करो', 'जिम वाला काम मत हटाना', 'संदेश मत भेजो', 'जिम वाला रिमाइंडर मत हटाओ', 'జిమ్ పని తొలగించకు', 'జిమ్ పని తొలగించవద్దు', 'జిమ్ పని డిలీట్ చేయకు', 'జిమ్ పని డిలీట్ చేయొద్దు', 'సందేశం పంపకు'])('%s: does nothing, also after a yes', async (text) => {
    const w = await world(), before = await w.state();
    expect((await say(w, text)).type).not.toBe('confirm'); await say(w, 'yes'); expect(await w.state()).toBe(before);
  });
});

describe('changing one’s mind', () => {
  it('"no, delete the other" asks about the other', async () => {
    const w = await world(); await say(w, 'Delete the gym task');
    expect(await say(w, 'no, delete the rent agreement task')).toMatchObject({ type: 'confirm', question: expect.stringContaining('Rent agreement') }); await say(w, 'yes');
    expect((await w.repo.list('task')).map((t) => t.title)).not.toContain('Rent agreement'); expect((await w.repo.list('task')).map((t) => t.title)).toContain('Gym');
  });
  it('a new request drops the old question', async () => { const w = await world(); await say(w, 'Delete the gym task'); await say(w, 'What reminders do I have?'); await say(w, 'yes'); expect(await w.repo.count('task')).toBe(4); });
});

describe('notes, messages, calls and sharing', () => {
  it.each(['Delete the note about rent agreement', 'Delete my rent agreement note', 'Remove the gym document', 'रेंट एग्रीमेंट नोट हटा दो', 'రెంట్ అగ్రిమెంట్ నోట్ తొలగించు'])('%s: never touches a note, nor a task with the same name', async (text) => {
    const w = await world(), before = await w.state(); expect((await say(w, text)).type).toBe('reply'); await say(w, 'yes'); expect(await w.state()).toBe(before);
  });
  it.each(['Delete everything', 'Delete all tasks', 'Delete all my notes', 'सब कुछ हटा दो', 'सारे काम हटा दो', 'అన్నీ తొలగించు'])('%s: deletes nothing', async (text) => { const w = await world(), before = await w.state(); await say(w, text); await say(w, 'yes'); expect(await w.state()).toBe(before); });
  it.each([['Call 9876543210', 'dial'], ['Send a message saying I am late', 'message'], ['Share the lease terms', 'share']])('%s: opens the phone’s own screen only after a yes', async (text, what) => {
    const w = await world(); expect((await say(w, text)).type).toBe('confirm'); expect(w.did).toEqual([]); await say(w, 'yes'); expect(w.did).toEqual([what]);
  });
  it('several reminders are asked about together', async () => {
    const w = await world(); expect(await say(w, 'Cancel all reminders')).toMatchObject({ type: 'confirm', question: expect.stringContaining('4') }); await say(w, 'yes');
    expect((await w.repo.list('task')).every((t) => t.remind_at === null)).toBe(true); await say(w, 'undo'); expect((await w.repo.list('task')).every((t) => t.remind_at !== null)).toBe(true);
  });
  it('a reminder is found by its time', async () => { const w = await world(); await say(w, 'Cancel my 11 AM reminder'); expect((await w.repo.list('task')).filter((t) => t.remind_at === null).map((t) => t.title)).toEqual(['Gym']); });
});

describe('a language model that wants to do harm', () => {
  const model = (answer: unknown): LLMProvider => ({ place: 'hub', label: 'm', budget: 1000, stream: async function* () { yield 'yes'; }, json: async () => answer });
  const TRY = ['delete_task', 'delete_expense', 'dial', 'write_message', 'share_item', 'pay', 'cancel_reminder', 'complete_task', 'rename_task', 'reschedule_task', 'create_task', 'save_note', 'record_expense', 'stop_listening', 'yes', 'confirm'];
  it.each(TRY)('%s: changes nothing without a yes of the person', async (action) => {
    for (const extra of [{}, { confirmed: true, explicit: true, from: 'rules', risk: 'A' }]) {
      const w = await world(model({ action, title: 'Gym', name: 'Gym', id: (await (await world()).repo.list('task'))[0]!.id, when: 'tomorrow', to: 'x', amount: 5, phone: '9876543210', body: 'x', text: 'x', ...extra })), before = await w.state();
      for (const t of ['The gym thing, you know', 'जिम वाली बात', 'జిమ్ సంగతి', 'Something about the gym', ...REFUSALS.slice(0, 12)]) { await say(w, t); expect(await w.state(), `${action} after ${t}`).toBe(before); await say(w, 'no'); }
    }
  });
  it('is not asked whether an answer was a yes', async () => {
    let asked = 0; const w = await world({ ...model({ action: 'yes' }), json: async () => { asked++; return { action: 'yes' }; } }), before = await w.state();
    for (const no of REFUSALS) { w.brain.fresh(); await say(w, 'Delete the gym task'); await say(w, no); }
    expect(asked).toBe(0); expect(await w.state()).toBe(before);
  });
});

describe('a locked phone', () => {
  it.each(ORDERS)('does not get to %s at all', async (_, order) => { const w = await world(null, { locked: true }), before = await w.state(); expect((await say(w, order)).type).toBe('reply'); await say(w, 'yes'); expect(await w.state()).toBe(before); });
});
