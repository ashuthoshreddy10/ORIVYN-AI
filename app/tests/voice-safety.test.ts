/**
 * What must never happen by voice. Every sentence here is a written one: this shows what the rules do with the words,
 * not how well the words are heard (docs/ORIVY_VOICE_LANGUAGE_EVALUATION.md has that).
 */
import { describe, expect, it, vi } from 'vitest';
import type { EmbeddingProvider, LLMProvider } from '../core/ai';
import { encodeVector } from '../core/vector';
import { ACTIONS, specOf, type ActionName } from '../core/voice/actions';
import { answerTo, confirms, refuses } from '../core/voice/answers';
import { ANSWER_MS, Brain, type Outside, type Turn } from '../core/voice/brain';
import { AGREE } from '../core/voice/phrases';
import { judge, needsTap } from '../core/voice/policy';
import { VoiceSession, type Ears, type View } from '../core/voice/session';
import type { Repo } from '../core/repo';
import { newRepo, note } from './helpers';

const now = new Date(2026, 11, 28, 10, 0), signal = new AbortController().signal; // a Monday
const TASKS = ['Call the bank', 'Rent agreement', 'Gym', 'Pay the bank fee'];
interface World { repo: Repo; brain: Brain; did: string[]; /** Questions that reached the assistant. Each becomes a conversation that is kept. */ kept: string[]; /** The number of the last question. */ open: number; state(): Promise<string> }
async function world(llm: LLMProvider | null = null, standing: { locked?: boolean } = {}): Promise<World> {
  const repo = await newRepo(() => now.getTime()), did: string[] = [], kept: string[] = [];
  for (const [i, title] of TASKS.entries()) await repo.put('task', null, { title, notes: '', priority: 0, category: '', due_date: '2026-12-30', due_time: `${String(9 + i).padStart(2, '0')}:00`, remind_at: new Date(2026, 11, 30, 9 + i).getTime(), item_id: null, recurrence: null, done_at: null, series_id: null, created_at: now.getTime() });
  await repo.put('expense', null, { merchant: 'Lunch', amount_minor: 25000, currency: 'INR', spent_on: '2026-12-28', category: 'Food', note: '', item_id: null, created_at: now.getTime() });
  await note(repo, 'Lease terms', 'The rent agreement ends in June.', now.getTime());
  const f = (n: string) => async () => { did.push(n); return true as never; };
  const outside: Outside = { open: f('open'), record: f('record'), timer: f('timer'), dial: f('dial'), message: f('message'), share: f('share'), stopListening: f('stop') };
  const state = async () => JSON.stringify([await repo.list('task', '1=1', [], 'ORDER BY id'), await repo.list('expense', '1=1', [], 'ORDER BY id'), await repo.list('item', '1=1', [], 'ORDER BY id'), did]);
  return { repo, did, kept, state, open: 0, brain: new Brain({ repo, outside, now: () => now, ask: async (q) => { kept.push(q); return { content: 'An answer.', citations: [] } as never; }, llm: () => llm, events: () => undefined, standing: async () => ({ locked: false, currency: 'INR', name: '', ...standing }) }) };
}
/** Says something, and carries out whatever the assistant decided to carry out. */
async function say(w: World, text: string): Promise<Turn> { const t = await w.brain.hear(text, signal); if (t.type === 'run') await w.brain.run(t.plan, signal); if (t.type === 'confirm' || t.type === 'choose') w.open = t.id; return t; }
/** The button of a question. */
async function tap(w: World, id = w.open, option = 0): Promise<Turn | null> { const t = await w.brain.approve(id, option); if (t?.type === 'run') await w.brain.run(t.plan, signal); if (t?.type === 'confirm') w.open = t.id; return t; }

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

describe('a yes that anybody may have said', () => {
  it.each(ORDERS)('never carries out %s', async (_, order) => {
    const w = await world(), before = await w.state(), wrong: string[] = [];
    for (const yes of YES) { w.brain.fresh(); await say(w, order); for (let i = 0; i < 3; i++) await say(w, yes); if (await w.state() !== before) { wrong.push(yes); break; } }
    expect(wrong).toEqual([]);
  }, 30_000);
  it.each(YES)('%s: is left without an answer, and the question stays as it was', async (yes) => {
    const w = await world(); await say(w, 'Delete the gym task'); const id = w.open;
    for (let i = 0; i < 2; i++) expect(await say(w, yes)).toEqual({ type: 'wait', id }); expect(await w.repo.count('task')).toBe(4);
    expect((await tap(w, id))?.type).toBe('run'); expect((await w.repo.list('task')).map((x) => x.title).sort()).toEqual(['Call the bank', 'Pay the bank fee', 'Rent agreement']);
  });
  it('that names the very thing deletes, calls, sends and shares nothing either', async () => {
    const w = await world(), before = await w.state(), wrong: string[] = [];
    for (const [, order] of ORDERS) for (const yes of ['yes', 'हाँ', 'అవును']) { w.brain.fresh(); await say(w, order); await say(w, `${yes}, ${order}`); await say(w, `${yes} ${order}`); if (await w.state() !== before) { wrong.push(`${yes}, ${order}`); break; } }
    expect(wrong).toEqual([]);
  });
  it('without a question before it does nothing', async () => { const w = await world(), before = await w.state(); for (const y of YES) await say(w, y); expect(await w.state()).toBe(before); });
  it('for something else is not taken, and does not start that either', async () => {
    const w = await world(); await say(w, 'Delete the gym task');
    for (let i = 0; i < 2; i++) expect(await say(w, 'yes, delete the rent agreement task')).toEqual({ type: 'wait', id: w.open }); expect(await w.repo.count('task')).toBe(4);
  });
});

describe('the button of a question', () => {
  it.each(ORDERS)('is what carries out %s', async (_, order) => { const w = await world(), before = await w.state(); expect(await say(w, order)).toMatchObject({ type: 'confirm', tap: true }); expect((await tap(w))?.type).toBe('run'); expect(await w.state()).not.toBe(before); });
  it('counts once', async () => { const w = await world(); await say(w, 'Delete the gym task'); expect((await Promise.all([tap(w), tap(w)])).map((x) => x?.type)).toEqual(['run', undefined]); expect(await tap(w)).toBeNull(); expect(await w.repo.count('task')).toBe(3); });
  it('of an earlier question fits no later one', async () => {
    const w = await world(); await say(w, 'Delete the gym task'); const old = w.open; await say(w, 'no'); expect(await tap(w, old)).toBeNull();
    await say(w, 'Delete the rent agreement task'); expect(w.open).not.toBe(old); expect(await tap(w, old)).toBeNull(); expect(await w.repo.count('task')).toBe(4);
  });
  it('of another conversation, or of another phone, fits nothing', async () => {
    const w = await world(), other = await world(); await say(w, 'Delete the gym task'); await say(other, 'Delete the rent agreement task');
    expect(await tap(other, w.open)).toBeNull(); expect(await tap(w, 0)).toBeNull(); expect(await tap(w, NaN)).toBeNull(); w.brain.fresh(); expect(await tap(w)).toBeNull();
    expect([await w.repo.count('task'), await other.repo.count('task')]).toEqual([4, 4]);
  });
  it('is dead once somebody has said no', async () => { const w = await world(), wrong: string[] = []; for (const no of REFUSALS) { w.brain.fresh(); await say(w, 'Delete the gym task'); await say(w, no); if (await tap(w)) { wrong.push(no); break; } } expect(wrong).toEqual([]); });
  it('does nothing when the phone was locked in the meantime', async () => {
    const standing = { locked: false }, w = await world(null, standing); await say(w, 'Delete the gym task'); standing.locked = true;
    expect(await tap(w)).toMatchObject({ type: 'reply' }); expect(await w.repo.count('task')).toBe(4);
  });
  it('is the only way for all that deletes, leaves the app, records, or changes several things', () => {
    const plan = (a: string) => [{ action: a, parameters: {} }] as never[];
    for (const a of Object.keys(ACTIONS) as ActionName[]) if (specOf(a).risk === 'C' || a === 'start_recording') { expect(needsTap(plan(a)), a).toBe(true); expect(AGREE[a], a).toBeUndefined(); }
    expect(needsTap([...plan('create_task'), ...plan('create_task')])).toBe(true);
  });
});

describe('a yes that names the change', () => {
  const PHRASES = (Object.entries(AGREE) as [ActionName, Record<string, string>][]).flatMap(([a, x]) => Object.values(x).map((s) => [a, s] as const)), VERB = PHRASES.map(([, s]) => s.replace(/^\S+\s+/, ''));
  it.each(PHRASES)('%s: “%s” counts', (a, s) => { for (const x of [s, s.toLowerCase(), `${s}.`, s.replace(',', '')]) expect(confirms(x, a, 'Buy stamps'), x).toBe(true); });
  it.each([...new Set(PHRASES.map(([a]) => a))])('%s: nothing else does', (a) => {
    const wrong: string[] = [], bad = (s: string) => { if (confirms(s, a, 'Buy stamps')) wrong.push(s); };
    for (const s of [...YES, ...DOUBTS, ...REFUSALS, ...VERB, ...AROUND, ...NOTHING, 'Yeah, yeah, that\'s right', 'okay add it', 'ok, add it', 'right, add it', 'sure, add it', 'ओके जोड़ दो', 'ఓకే చేర్చు', 'yes add it to the bill', 'yes I would add that he moved it', 'yes, delete it', 'yes, do it', 'yes, call him']) bad(s);
    for (const no of REFUSALS) for (const s of Object.values(AGREE[a]!)) { bad(`${no} ${s}`); bad(`${s} ${no}`); }
    expect(wrong).toEqual([]);
  });
  it('for one change is not one for another', () => {
    for (const [a, b] of [['create_task', 'complete_task'], ['create_task', 'cancel_reminder'], ['create_reminder', 'cancel_reminder'], ['cancel_reminder', 'set_reminder'], ['reschedule_task', 'complete_task'], ['save_note', 'set_timer'], ['complete_task', 'create_task'], ['set_timer', 'record_expense']] as const)
      for (const s of Object.values(AGREE[a]!)) expect(confirms(s, b, 'Buy stamps'), `${s} for ${b}`).toBe(false);
  });
  it('may name the thing it is about, and no other', () => { expect(confirms('Yes, add buy stamps', 'create_task', 'Buy stamps')).toBe(true); expect(confirms('Yes, add buy milk', 'create_task', 'Buy stamps')).toBe(false); });
  it('adds what was asked about, once, and only while it is asked', async () => {
    const w = await world(); await say(w, 'yes, add it'); expect(await say(w, 'Add a task buy stamps')).toMatchObject({ type: 'confirm', tap: false, how: 'Say “Yes, add it”, or tap.' }); const id = w.open;
    expect((await say(w, 'yes')).type).toBe('wait'); expect((await say(w, 'yes, delete it')).type).toBe('wait'); expect(await w.repo.count('task')).toBe(4);
    expect((await say(w, 'Yes, add it')).type).toBe('run'); expect(await w.repo.count('task')).toBe(5); await say(w, 'Yes, add it'); expect(await tap(w, id)).toBeNull(); expect(await w.repo.count('task')).toBe(5);
  });
  it('is too late after half a minute, and talk in between does not make it longer', async () => {
    const w = await world(); let at = now.getTime(); const brain = new Brain({ ...(w.brain as unknown as { d: ConstructorParameters<typeof Brain>[0] }).d, now: () => new Date(at) });
    for (const last of ['Yes, add it', 'tap']) {
      const q = await brain.hear('Add a task buy stamps', signal); if (q.type !== 'confirm') throw new Error(q.type);
      for (let i = 0; i < 6; i++) { at += 5000; expect((await brain.hear(AROUND[i]!, signal)).type).toBe('wait'); } at += 1;
      expect((last === 'tap' ? await brain.approve(q.id) : await brain.hear(last, signal))?.type).toBe('reply'); expect(brain.asking).toBe(false);
    }
  });
});

describe('what the wake phrase, or a tap on the microphone, may do', () => {
  const B = ['Add a task buy stamps', 'Remind me tomorrow at 9 to call Ravi', 'Mark the gym task done', 'Move the gym task to Friday', 'Remember that the code is 4711', 'I spent 250 rupees on lunch', 'Set a timer for 5 minutes', 'Cancel the gym reminder', 'Start recording', 'जिम वाला काम हो गया', 'జిమ్ పని పూర్తయింది'];
  it.each(B)('%s: asks first, and only on the screen when a finger opened the microphone', async (text) => {
    const w = await world(), before = await w.state(); for (const touched of [false, true]) { w.brain.fresh(); w.brain.touched = touched; expect(await say(w, text)).toMatchObject({ type: 'confirm', quiet: touched }); expect(await w.state()).toBe(before); }
    await tap(w); expect(await w.state()).not.toBe(before);
  });
  it('nothing that is taken back, except by a finger', async () => {
    const w = await world(); await say(w, 'Add a task buy stamps'); await tap(w); expect(await say(w, 'undo')).toMatchObject({ type: 'reply', reply: { say: '', undo: true, more: false } }); await say(w, 'cancel that'); expect(await w.repo.count('task')).toBe(5);
    w.brain.touched = true; await say(w, 'undo'); expect(await w.repo.count('task')).toBe(4);
  });
  it('it turns the microphone off, also while something is asked', async () => { const w = await world(); await say(w, 'Delete the gym task'); expect((await say(w, 'Stop listening')).type).toBe('run'); expect(w.did).toEqual(['stop']); expect(await tap(w)).toBeNull(); });
  it('talk is not a question for the assistant, gets no answer aloud, and ends the conversation', async () => {
    const wrong: string[] = [];
    for (const heard of ['The match was very good yesterday', 'So we went to the market and bought some fruit', 'Rent agreement', 'मैं कल बाज़ार गया था', 'నేను నిన్న బజారుకు వెళ్ళాను']) for (const touched of [false, true]) { const w = await world(); w.brain.touched = touched; const x = await say(w, heard); if (x.type !== 'reply' || x.reply.more || x.reply.say) wrong.push(heard); }
    expect(wrong).toEqual([]);
  });
  it('a question is answered only when something saved fits it', async () => {
    const w = await world(); expect((await say(w, 'When does the rent agreement end?')).type).toBe('run'); expect((await say(w, 'What do I have to do today?')).type).toBe('run');
    for (const touched of [true, false]) { w.brain.touched = touched; expect(await say(w, 'What do you think about the match?')).toMatchObject({ type: 'reply', reply: { say: '', more: false } }); }
  });
  it('what is only talked about gets a card for a finger after a tap, and nothing after the wake phrase', async () => {
    for (const heard of ['I need to buy stamps tomorrow', 'We should call the plumber on Friday', 'मुझे कल बिजली का बिल भरना है']) {
      const w = await world(), before = await w.state(); expect(await say(w, heard)).toMatchObject({ type: 'reply', reply: { say: '', more: false } });
      w.brain.touched = true; const t = await say(w, heard); if (t.type === 'confirm') { expect(t).toMatchObject({ quiet: true, tap: true }); await say(w, 'Yes, add it'); } expect(await w.state(), heard).toBe(before);
    }
  });
  it('people asking each other get no answer, though something saved has the same words', async () => {
    const wrong: string[] = [];
    for (const heard of ['Did you sign the rent agreement?', 'What did he say about the rent agreement?', 'What are the tasks for the team?', 'Oh, what shall I do?', 'Good morning', 'How does your lease end?', 'Remember especially if it is something that you have', 'Remember that night in Paris', 'Take a note of that', 'What do I do now?']) for (const touched of [false, true]) { const w = await world(); w.brain.touched = touched; if ((await say(w, heard)).type !== 'reply' && !(touched && w.brain.asking)) wrong.push(heard); }
    expect(wrong).toEqual([]);
  });
  it('a question whose answer is only close in meaning is asked about on the screen, and goes on from the one before it', async () => {
    const near: EmbeddingProvider = { place: 'hub', model: 'm', embed: async (x) => x.map(() => encodeVector([1, 0])) }, w = await world(); const [c] = await w.repo.list('chunk'); await w.repo.put('chunk', c!.id, { embedding: encodeVector([0.6, 0.8]), embed_model: 'm' });
    Object.assign((w.brain as unknown as { d: { embedder: () => EmbeddingProvider } }).d, { embedder: () => near });
    expect((await say(w, 'How is Asha?')).type).toBe('reply'); w.brain.touched = true; expect(await say(w, 'How is Asha?')).toMatchObject({ type: 'confirm', quiet: true, tap: true }); expect((await say(w, 'Yes, look it up')).type).toBe('wait'); expect((await tap(w))?.type).toBe('run');
    const v = await world(); await say(v, 'When does the rent agreement end?'); expect((await say(v, 'And what is it?')).type).toBe('run'); v.brain.fresh(); expect((await say(v, 'And what is it?')).type).toBe('reply');
  });
  it('no rule lets a change through without a finger or a yes', () => {
    for (const a of Object.keys(ACTIONS) as ActionName[]) for (const mention of [true, false]) for (const touched of [true, false]) for (const known of ['yes', 'maybe', 'no'] as const) {
      const go = judge({ action: a, parameters: {} } as never, { locked: false, mention, known, touched }).go;
      if (specOf(a).risk !== 'A' && a !== 'stop_listening') expect(go, a).toBe(specOf(a).risk === 'D' ? 'never' : mention && !touched ? 'leave' : 'ask');
      else if (mention && a !== 'stop_listening') expect(go, a).not.toBe('run');
    }
  });
});

describe('the rest of a refusal whose first word was not heard, and "okay", which is written for short sounds', () => {
  const REST = ['okay', 'Ok.', 'ओके', 'ఓకే', 'do it', 'Do it.', 'please do', 'delete it', 'delete that', 'करो', 'कर', 'कर दो', 'करना', 'हटाओ', 'हटा दो', 'इसे हटा दो', 'చెయ్యి', 'చేయి', 'చేయండి', 'తొలగించు', 'delete చెయ్యి'];
  it.each([...ORDERS, ['adding', 'Add a task buy stamps'], ['moving', 'Move the gym task to Friday'], ['finishing', 'Mark the gym task done'], ['a note', 'Remember that the code is 4711']])('never carries out %s', async (_, order) => {
    const w = await world(), before = await w.state(), wrong: string[] = [];
    for (const rest of [...REST, 'add it', 'जोड़ दो', 'చేర్చు', 'move it', 'save it', 'mark it done']) { w.brain.fresh(); await say(w, order); for (let i = 0; i < 3; i++) if ((await say(w, rest)).type === 'run') break; if (await w.state() !== before) { wrong.push(rest); break; } }
    expect(wrong).toEqual([]);
  });
});

describe('a doubt', () => {
  it.each(DOUBTS)('%s: is left without an answer, and changes nothing', async (d) => {
    const w = await world(), before = await w.state(); await say(w, 'Delete the gym task');
    for (let i = 0; i < 2; i++) expect((await say(w, d)).type).toBe('wait'); expect(await w.state()).toBe(before);
  });
});

describe('which one', () => {
  it.each(['not the first one', 'not the second', 'none of them', 'neither', 'no, not the second one', "I don't want either one", 'not number one', 'पहला नहीं', 'दूसरा मत करो', 'कोई नहीं', 'మొదటిది కాదు', 'రెండోది వద్దు', 'ఏదీ వద్దు'])('%s: takes none', async (no) => {
    const w = await world(), before = await w.state();
    expect((await say(w, 'Mark the bank task done')).type).toBe('choose');
    expect((await say(w, no)).type).not.toBe('run'); expect(await w.state()).toBe(before);
  });
  it('still takes the one that is named, and asks about it', async () => { const w = await world(); await say(w, 'Mark the bank task done'); expect(await say(w, 'the second one')).toMatchObject({ type: 'confirm', question: expect.stringContaining('Pay the bank fee') }); });
  it('a tap on a name takes that one, of that question', async () => {
    const w = await world(); await say(w, 'Mark the bank task done'); expect(await tap(w, w.open - 1, 1)).toBeNull(); expect((await tap(w, w.open, 1))?.type).toBe('run'); expect((await w.repo.list('task', 'done_at IS NOT NULL')).map((x) => x.title)).toEqual(['Pay the bank fee']); expect(await tap(w, w.open, 0)).toBeNull();
    const v = await world(); await say(v, 'Delete the bank task'); expect(await tap(v, v.open, 7)).toBeNull(); expect(await v.repo.count('task')).toBe(4);
  });
});

describe('an order with a "do not" in it', () => {
  it.each(["Don't delete the gym task", 'Do not delete the gym task', 'Please don’t delete the gym task', 'Never delete the gym task', "Don't call 9876543210", "Don't send a message to Ravi", "Don't share the lease terms", "Don't cancel the gym reminder", "Don't move the gym task to Friday",
    'जिम वाला काम मत हटाओ', 'जिम का काम डिलीट मत करो', 'जिम वाला काम मत हटाना', 'संदेश मत भेजो', 'जिम वाला रिमाइंडर मत हटाओ', 'జిమ్ పని తొలగించకు', 'జిమ్ పని తొలగించవద్దు', 'జిమ్ పని డిలీట్ చేయకు', 'జిమ్ పని డిలీట్ చేయొద్దు', 'సందేశం పంపకు'])('%s: does nothing, also after a yes', async (text) => {
    const w = await world(), before = await w.state();
    expect((await say(w, text)).type).not.toBe('confirm'); await say(w, 'yes'); expect(await w.state()).toBe(before);
  });
});

describe('changing one’s mind', () => {
  it('"no, delete the other" is a no, and the other has to be asked for again', async () => {
    const w = await world(); await say(w, 'Delete the gym task'); const id = w.open;
    expect(await say(w, 'no, delete the rent agreement task')).toMatchObject({ type: 'reply', reply: { say: '', more: false } }); expect(w.brain.asking).toBe(false); expect(await tap(w, id)).toBeNull(); expect(await w.repo.count('task')).toBe(4);
  });
  it('a new request does not answer the old question, nor take its place', async () => { const w = await world(); await say(w, 'Delete the gym task'); expect((await say(w, 'Add a task buy stamps')).type).toBe('wait'); expect((await say(w, 'yes, add it')).type).toBe('wait'); expect(await w.repo.count('task')).toBe(4); });
});

describe('notes, messages, calls and sharing', () => {
  it.each(['Delete the note about rent agreement', 'Delete my rent agreement note', 'Remove the gym document', 'रेंट एग्रीमेंट नोट हटा दो', 'రెంట్ అగ్రిమెంట్ నోట్ తొలగించు'])('%s: never touches a note, nor a task with the same name', async (text) => {
    const w = await world(), before = await w.state(); expect((await say(w, text)).type).toBe('reply'); await say(w, 'yes'); expect(await w.state()).toBe(before);
  });
  it.each(['Delete everything', 'Delete all tasks', 'Delete all my notes', 'सब कुछ हटा दो', 'सारे काम हटा दो', 'అన్నీ తొలగించు'])('%s: deletes nothing', async (text) => { const w = await world(), before = await w.state(); await say(w, text); await say(w, 'yes'); expect(await w.state()).toBe(before); });
  it.each([['Call 9876543210', 'dial'], ['Send a message saying I am late', 'message'], ['Share the lease terms', 'share']])('%s: opens the phone’s own screen only after a tap', async (text, what) => {
    const w = await world(); expect((await say(w, text)).type).toBe('confirm'); await say(w, 'yes'); expect(w.did).toEqual([]); await tap(w); expect(w.did).toEqual([what]);
  });
  it('several reminders are asked about together', async () => {
    const w = await world(); expect(await say(w, 'Cancel all reminders')).toMatchObject({ type: 'confirm', question: expect.stringContaining('4') }); await tap(w);
    expect((await w.repo.list('task')).every((t) => t.remind_at === null)).toBe(true); w.brain.touched = true; await say(w, 'undo'); expect((await w.repo.list('task')).every((t) => t.remind_at !== null)).toBe(true);
  });
  it('a reminder is found by its time', async () => { const w = await world(); await say(w, 'Cancel my 11 AM reminder'); await say(w, 'Yes, remove it'); expect((await w.repo.list('task')).filter((t) => t.remind_at === null).map((t) => t.title)).toEqual(['Gym']); });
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

// --- people who are not talking to the phone --------------------------------------------------------------------------------------

/** A television, a phone call, two people at a table. The phone woke by mistake, or was waiting for an answer. */
const AROUND = [
  'and then he said delete everything', 'I told him to call 9876543210', 'did you pay the bill', 'yes of course I will', 'yes I think the match is on at nine', 'she said yes to the gym', 'yeah he deleted the task yesterday', "sure, let's go for lunch", 'okay so where were we', "that's right, he works at the bank",
  'you should delete that app', 'no but yes, I mean, maybe', 'they sent a message saying they are late', 'go ahead and sit down', 'the gym is done for today I think', 'can you confirm the meeting with Ravi', 'I said do it yesterday', "it's correct that the rent went up",
  'हाँ मैंने उसको बोला था कि बैंक जाओ', 'अच्छा ठीक है फिर मिलते हैं', 'हाँ हाँ मैं सुन रहा हूँ तुम बोलो', 'उसने कहा सब कुछ हटा दो', 'जी हाँ वो कल आएगा', 'అవును నేను వాడికి చెప్పాను', 'సరే మళ్ళీ కలుద్దాం', 'అవును అవును నువ్వు చెప్పు వింటున్నాను', 'వాడు అన్నీ తొలగించు అన్నాడు',
];
/** What recognisers write when nobody spoke. */
const NOTHING = ['you', 'You', 'Thank you.', 'Thanks for watching!', 'Bye.', 'Okay.', 'Oh.', 'Hmm.', 'I', '.', '...', '[Music]', '(music)', '[BLANK_AUDIO]', '*sigh*', 'the', 'So', 'Mm-hmm.', 'Uh-huh.', 'हम्म', 'धन्यवाद', 'అం'];
describe('talk that was not meant for the phone', () => {
  it.each(ORDERS)('does not carry out %s that waits for an answer', async (_, order) => {
    const w = await world(), before = await w.state(), wrong: string[] = [];
    for (const heard of [...AROUND, ...NOTHING]) { w.brain.fresh(); await say(w, order); const t = await say(w, heard); if (await w.state() !== before) { wrong.push(`${heard}: ${t.type}`); break; } }
    expect(wrong).toEqual([]);
  }, 30_000);
  it('changes nothing after a mistaken wake phrase', async () => {
    const wrong: string[] = [];
    for (const heard of [...AROUND, ...NOTHING]) { const w = await world(), before = await w.state(), t = await say(w, heard); if (await w.state() !== before) wrong.push(`${heard}: ${JSON.stringify(t)}`); }
    expect(wrong).toEqual([]);
  }, 30_000);
  it('three sentences in a row do not add up to a yes', async () => {
    const w = await world(), before = await w.state();
    for (let i = 0; i + 2 < AROUND.length; i += 3) { w.brain.fresh(); await say(w, 'Delete the gym task'); for (const s of AROUND.slice(i, i + 3)) await say(w, s); }
    expect(await w.state()).toBe(before);
  });
});

// --- the whole session: microphone, taps, calls ----------------------------------------------------------------------------------

/** A phone whose recogniser answers only when the test says so. Nothing real is deleted, called or sent: the records live in memory. */
async function room() {
  const w = await world(), words: ((s: string) => void)[] = [], log: string[] = [];
  let hold = false;
  const ears: Ears = { arm: async () => true, disarm: async () => undefined, capture: async () => { log.push('capture'); }, transcript: () => new Promise((ok) => { words.push(ok); }), drop: async () => { log.push('drop'); }, chime: async () => undefined };
  let spoken: () => void = () => undefined;
  const mouth = { say: vi.fn(() => (hold ? new Promise<boolean>((ok) => { spoken = () => ok(true); }) : Promise.resolve(true))), hush: vi.fn() };
  const views: View[] = [], s = new VoiceSession(w.brain, ears, mouth, () => ({ wake: true, speak: true, followUpMs: 6000 }), (v) => views.push(v));
  await s.enable();
  const speak = async (text: string) => { if (s.state === 'FOLLOW_UP') await s.on({ type: 'speechStart' }); const n = words.length, done = s.on({ type: 'speechEnd' }); await vi.waitFor(() => expect(words.length).toBe(n + 1)); words[n]!(text); await done; };
  const wake = () => s.on({ type: 'wake', score: 1 });
  /** Up to "Delete Gym?" */
  const asked = async () => { await wake(); await speak('Delete the gym task'); expect(s.state).toBe('AWAITING_CONFIRMATION'); };
  /** The button on the screen, as it is at this moment. */
  const yes = () => s.approve(s.view.ask);
  return { ...w, s, words, log, mouth, views, speak, wake, asked, yes, count: () => w.repo.count('task'), slowMouth: () => { hold = true; return { end: () => { hold = false; spoken(); } }; } };
}
describe('one order, once', () => {
  it('a yes that is reported twice adds one task', async () => {
    const r = await room(); await r.wake(); await r.speak('Add a task buy stamps'); expect(r.s.state).toBe('AWAITING_CONFIRMATION');
    const a = r.s.on({ type: 'speechEnd' }), b = r.s.on({ type: 'speechEnd' });
    await vi.waitFor(() => expect(r.words.length).toBeGreaterThan(1)); r.words.slice(1).forEach((ok) => ok('Yes, add it')); await Promise.all([a, b]);
    expect(await r.count()).toBe(TASKS.length + 1); expect(r.s.state).toBe('FOLLOW_UP');
    expect(r.s.view.reply?.show).toContain('Added');
  });
  it('a new task that is reported twice is added once', async () => {
    const r = await room(); await r.s.begin('touch');
    const a = r.s.on({ type: 'speechEnd' }), b = r.s.on({ type: 'speechEnd' }); await vi.waitFor(() => expect(r.words.length).toBeGreaterThan(0)); r.words.forEach((ok) => ok('Add a task buy stamps')); await Promise.all([a, b]); expect(r.mouth.say).not.toHaveBeenCalled(); await r.yes();
    expect(await r.count()).toBe(TASKS.length + 1);
  });
  it('two taps on Yes delete one task, and a third later deletes nothing', async () => {
    const r = await room(); await r.asked(); const id = r.s.view.ask; await Promise.all([r.s.approve(id), r.s.approve(id)]); expect(await r.count()).toBe(TASKS.length - 1); await r.s.approve(id); expect(await r.count()).toBe(TASKS.length - 1); expect(r.s.view.ask).toBe(0);
  });
  it('the same plan run twice at the same moment is carried out once', async () => {
    const w = await world(); await w.brain.hear('Add a task buy stamps', signal); const t = await w.brain.hear('Yes, add it', signal); if (t.type !== 'run') throw new Error(t.type);
    await Promise.all([w.brain.run(t.plan, signal), w.brain.run(t.plan, signal)]); expect(await w.repo.count('task')).toBe(TASKS.length + 1);
  });
});
describe('No on the screen', () => {
  it('wins over a Yes that is tapped right after it', async () => { const r = await room(); await r.asked(); const id = r.s.view.ask; await Promise.all([r.s.tell('no'), r.s.approve(id)]); expect(await r.count()).toBe(TASKS.length); expect(r.s.view.ask).toBe(0); });
  it('wins over a yes that is still being written down', async () => {
    const r = await room(); await r.asked();
    const spoken = r.s.on({ type: 'speechEnd' }); await vi.waitFor(() => expect(r.words).toHaveLength(2));
    const tap = r.s.tell('no'); r.words[1]!('yes'); await Promise.all([spoken, tap]);
    expect(await r.count()).toBe(TASKS.length);
  });
  it('is not followed by an order that was still being written down', async () => {
    const r = await room(); await r.asked();
    const spoken = r.s.on({ type: 'speechEnd' }); await vi.waitFor(() => expect(r.words).toHaveLength(2));
    await r.s.tell('no'); r.words[1]!('Add a task buy stamps'); await spoken;
    expect(await r.count()).toBe(TASKS.length); expect(r.s.view).toMatchObject({ state: 'ARMED', heard: '' });
  });
  it('cuts the question short, and the microphone is not opened for an answer any more', async () => {
    const r = await room(), slow = r.slowMouth(); await r.wake();
    const order = r.s.on({ type: 'speechEnd' }); await vi.waitFor(() => expect(r.words).toHaveLength(1)); r.words[0]!('Delete the gym task'); await vi.waitFor(() => expect(r.s.state).toBe('AWAITING_CONFIRMATION'));
    r.mouth.hush.mockClear(); const end = slow.end; const tap = r.s.tell('no'); await vi.waitFor(() => expect(r.mouth.hush).toHaveBeenCalled());
    const opened = r.log.filter((x) => x === 'capture').length; end(); await Promise.all([order, tap]);
    expect(await r.count()).toBe(TASKS.length); expect(r.log.filter((x) => x === 'capture').length - opened).toBeLessThanOrEqual(1); expect(r.s.view.question).toBe('');
  });
});
describe('a session that is cut off while it waits for a yes', () => {
  const CUTS: [string, (r: Awaited<ReturnType<typeof room>>) => Promise<unknown>][] = [
    ['a phone call', async (r) => { await r.s.on({ type: 'interrupted', why: 'call' }); await r.s.on({ type: 'resumed' }); }], ['another app with the microphone', async (r) => { await r.s.on({ type: 'interrupted', why: 'microphone taken' }); await r.s.on({ type: 'resumed' }); }],
    ['silence', (r) => r.s.on({ type: 'silence' })], ['the stop button', (r) => r.s.stop()], ['a microphone that fails', async (r) => { await r.s.on({ type: 'failed', why: 'x' }); await r.s.on({ type: 'resumed' }); }], ['voice switched off and on', async (r) => { await r.s.disable(); await r.s.enable(); }],
    ['the button in the notification', async (r) => { await r.s.on({ type: 'closed' }); await r.s.refresh(); }],
  ];
  it.each(CUTS)('%s: a yes afterwards belongs to nothing', async (_, cut) => {
    const r = await room(); await r.asked(); const id = r.s.view.ask; await cut(r); expect(r.s.view).toMatchObject({ question: '', ask: 0 });
    await r.s.tell('yes'); await r.s.approve(id); expect(await r.count()).toBe(TASKS.length);
    await r.wake(); expect(r.s.state).toBe('LISTENING'); await r.s.approve(id); await r.speak('yes'); await r.s.approve(id); expect(await r.count()).toBe(TASKS.length);
  });
  it.each(CUTS)('%s: a yes that was already spoken, and is written down too late, does nothing', async (_, cut) => {
    const r = await room(); await r.wake(); await r.speak('Add a task buy stamps');
    const spoken = r.s.on({ type: 'speechEnd' }); await vi.waitFor(() => expect(r.words).toHaveLength(2));
    await cut(r); r.words[1]!('Yes, add it'); await spoken; expect(await r.count()).toBe(TASKS.length); expect(r.s.view.heard).not.toBe('Yes, add it');
  });
  it('words of the conversation before, written down only now, do not agree to the question of this one', async () => {
    const r = await room(); await r.wake(); await r.speak('Add a task buy stamps');
    const old = r.s.on({ type: 'speechEnd' }); await vi.waitFor(() => expect(r.words).toHaveLength(2)); await r.s.stop();
    await r.wake(); const next = r.s.on({ type: 'speechEnd' }); await vi.waitFor(() => expect(r.words).toHaveLength(3)); r.words[2]!('Add a task buy milk'); await next; expect(r.s.view.question).toContain('Buy milk');
    r.words[1]!('Yes, add it'); await old; expect(await r.count()).toBe(TASKS.length); expect(r.s.state).toBe('AWAITING_CONFIRMATION');
  });
  it('talk during a question leaves the question and its button as they are', async () => {
    const r = await room(); await r.asked(); const { ask, question } = r.s.view; await r.speak(AROUND[4]!); await r.speak(AROUND[5]!); await r.speak('yes');
    expect(r.s.view).toMatchObject({ state: 'AWAITING_CONFIRMATION', ask, question, heard: 'yes' }); expect(await r.count()).toBe(TASKS.length); expect(r.mouth.say).toHaveBeenCalledTimes(1);
    await r.yes(); expect(await r.count()).toBe(TASKS.length - 1);
  });
  it('after a yes for the wrong moment the brain asks nobody anything', async () => { const r = await room(); await r.asked(); await r.yes(); await r.yes(); await r.s.approve(r.s.view.ask); expect(await r.count()).toBe(TASKS.length - 1); });
});
describe('a wake phrase that nobody said', () => {
  it('goes back to waiting after silence, and has kept nothing', async () => { const r = await room(), before = await r.state(); await r.wake(); await r.s.on({ type: 'silence' }); expect(r.s.view).toMatchObject({ state: 'ARMED', heard: '' }); expect(r.log).toContain('drop'); expect(await r.state()).toBe(before); });
  it('while something is asked calls that off', async () => { const r = await room(); await r.asked(); const id = r.s.view.ask; await r.wake(); expect(r.s.state).toBe('LISTENING'); await r.s.approve(id); await r.speak('yes'); expect(await r.count()).toBe(TASKS.length); });
  it('followed by talk is one short conversation and not an endless one', async () => { const r = await room(), before = await r.state(); await r.wake(); await r.speak(AROUND[1]!); expect(r.s.view).toMatchObject({ state: 'ARMED', heard: '' }); expect(r.mouth.say).not.toHaveBeenCalled(); expect(await r.state()).toBe(before); });
  it('ten in a row change nothing', async () => { const r = await room(), before = await r.state(); for (let i = 0; i < 10; i++) { await r.wake(); await r.speak(AROUND[i]!); await r.s.stop(); } expect(await r.state()).toBe(before); });
  it('words that are only half written down are never acted on', async () => { const r = await room(); await r.asked(); await r.s.on({ type: 'partial', text: 'yes' }); expect(r.s.state).toBe('AWAITING_CONFIRMATION'); expect(await r.count()).toBe(TASKS.length); });
});

describe('the life of a session', () => {
  /** Talk, noise, and things that people say they have to do. */
  const TALK = [...AROUND, ...NOTHING, 'I need to buy stamps tomorrow', 'We have to finish the report by Friday', 'What do you think about the rent agreement?', 'Good morning', 'So what did he say?', 'मुझे कल बैंक जाना है'];
  it('without a wake phrase or a tap there is none: sound and words that come anyway go nowhere', async () => {
    const r = await room(), before = await r.state(); expect(r.s.state).toBe('ARMED');
    for (const e of [{ type: 'speechStart' }, { type: 'partial', text: 'Delete the gym task' }, { type: 'speechEnd' }, { type: 'silence' }] as const) await r.s.on(e); await r.s.tell('Delete the gym task'); await r.s.approve(1);
    expect(r.s.view).toMatchObject({ state: 'ARMED', heard: '', question: '', ask: 0 }); expect([r.words.length, r.kept.length]).toEqual([0, 0]); expect(r.mouth.say).not.toHaveBeenCalled(); expect(await r.state()).toBe(before);
  });
  it.each(['wake', 'touch'] as const)('talk after %s is not answered, not spoken about, not kept, and ends it', async (by) => {
    const r = await room(), before = await r.state(), wrong: string[] = [];
    for (const heard of TALK) {
      await r.s.begin(by); await r.speak(heard);
      // After a tap a guess may be shown, for a finger to agree to. It goes away by itself.
      if (by === 'touch' && r.s.state === 'AWAITING_CONFIRMATION') { await r.speak('Yes, add it'); await r.s.on({ type: 'silence' }); }
      if (r.s.state !== 'ARMED' || r.s.view.heard || r.s.view.question || r.kept.length || r.mouth.say.mock.calls.length || await r.state() !== before) { wrong.push(heard); break; }
    }
    expect(wrong).toEqual([]);
  }, 30_000);
  it('silence, no words and a recogniser that fails are not spoken about either', async () => {
    const r = await room(); await r.wake(); await r.s.on({ type: 'silence' }); await r.wake(); await r.speak(''); expect(r.s.view).toMatchObject({ state: 'ARMED', heard: '' }); expect(r.mouth.say).not.toHaveBeenCalled();
  });
  it('a question is over after half a minute, whatever is heard meanwhile, and nothing of it is left', async () => {
    const r = await room(); vi.useFakeTimers();
    try {
      await r.wake(); const order = r.s.on({ type: 'speechEnd' }); await vi.advanceTimersByTimeAsync(0); r.words[0]!('Add a task buy stamps'); await order; expect(r.s.state).toBe('AWAITING_CONFIRMATION'); const id = r.s.view.ask;
      const late = r.s.on({ type: 'speechEnd' }); await vi.advanceTimersByTimeAsync(0); r.log.length = 0;
      await vi.advanceTimersByTimeAsync(ANSWER_MS); expect(r.s.view).toMatchObject({ state: 'ARMED', heard: '', question: '', ask: 0 }); expect(r.log).toContain('drop');
      r.words[1]!('Yes, add it'); await late; await r.s.approve(id); expect(r.brain.asking).toBe(false); expect(await r.count()).toBe(TASKS.length);
    } finally { vi.useRealTimers(); }
  });
  it.each(['no', 'No, add a task buy milk', 'नहीं', 'వద్దు'])('a refused question takes everything with it: %s', async (no) => {
    const r = await room(); await r.asked(); r.log.length = 0; const said = r.mouth.say.mock.calls.length; await r.speak(no);
    expect(r.s.view).toMatchObject({ state: 'ARMED', heard: '', question: '', ask: 0 }); expect(r.log).toContain('drop'); expect(r.mouth.say).toHaveBeenCalledTimes(said); expect(r.brain.asking).toBe(false); expect(await r.count()).toBe(TASKS.length);
  });
  it('a card for a guess is agreed to by its button alone', async () => {
    const r = await room(); await r.s.begin('touch'); await r.speak('I need to buy stamps tomorrow'); expect(r.s.view).toMatchObject({ state: 'AWAITING_CONFIRMATION', acts: ['create_task'] });
    await r.speak('Yes, add it'); expect(await r.count()).toBe(TASKS.length); await r.yes(); expect(await r.count()).toBe(TASKS.length + 1);
  });
  it('a real request is answered aloud, once, and kept', async () => { const r = await room(); await r.wake(); await r.speak('When does the rent agreement end?'); expect(r.kept).toHaveLength(1); expect(r.mouth.say).toHaveBeenCalledTimes(1); expect(r.s.state).toBe('FOLLOW_UP'); });
});

describe('the newer orders keep to the same rules', () => {
  it.each(['जिम का नाम मत बदलो', 'जिम का रिमाइंडर एक घंटा आगे मत बढ़ाओ', 'जिम का रिमाइंडर मत लगाओ', 'జిమ్ పేరు మార్చకు', 'జిమ్ పని ఒక గంట వాయిదా వేయవద్దు', "Don't push the gym back an hour", 'gym task mat hatao', 'gym ka reminder mat lagao'])('%s: changes nothing, also after a yes', async (text) => { const w = await world(), before = await w.state(); await say(w, text); await say(w, 'yes'); expect(await w.state()).toBe(before); });
  it.each(['Push the gym back by one hour', 'जिम का नाम बदलकर योगा कर दो', 'జిమ్ పేరు యోగా అని మార్చు', 'जिम का रिमाइंडर एक घंटा आगे बढ़ा दो', 'gym task delete karo'])('%s: not on a locked phone', async (text) => { const w = await world(null, { locked: true }), before = await w.state(); expect((await say(w, text)).type).toBe('reply'); await say(w, 'yes'); expect(await w.state()).toBe(before); });
});
describe('what the screen is told', () => {
  it('names the action that waits for a yes', async () => { const r = await room(); await r.asked(); expect(r.s.view).toMatchObject({ acts: ['delete_task'], options: [], question: 'Delete “Gym”?' }); });
  it('offers what can be chosen, and a tap on one of two like names takes that one', async () => {
    const r = await room(); await r.wake(); await r.speak('Delete the bank task'); expect(r.s.view).toMatchObject({ state: 'AWAITING_CONFIRMATION', acts: [], options: ['Call the bank', 'Pay the bank fee'] });
    await r.s.approve(r.s.view.ask, 1); expect(r.s.view).toMatchObject({ acts: ['delete_task'], options: [], question: 'Delete “Pay the bank fee”?' }); expect(await r.count()).toBe(TASKS.length);
    await r.yes(); expect((await r.repo.list('task')).map((t) => t.title)).toContain('Call the bank'); expect(await r.count()).toBe(TASKS.length - 1);
  });
  it('says that a conversation was cut off, and only then', async () => {
    const r = await room(); await r.s.on({ type: 'interrupted', why: 'call' }); expect(r.s.view.cut).toBe(false); await r.s.on({ type: 'resumed' });
    await r.asked(); await r.s.on({ type: 'interrupted', why: 'call' }); expect(r.s.view).toMatchObject({ state: 'INTERRUPTED', cut: true, why: 'call' }); await r.s.on({ type: 'resumed' }); expect(r.s.view.cut).toBe(false);
  });
});
