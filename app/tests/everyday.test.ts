/** Conversation memory, things said to the assistant, questions about one item, versions, topics, search filters, Home and diagnostics. */
import { describe, expect, it } from 'vitest';
import type { LLMProvider } from '../core/ai';
import { ask, converse, detectIntent, detectStatement, NOTHING, UNSURE, startConversation } from '../core/assistant';
import { briefing, helpfulFor } from '../core/briefing';
import { versionsOf } from '../core/compare';
import { fromIso, isoDate } from '../core/dates';
import { clearDiagnostics, problems, recordProblem, recordTime, redact, report, timings } from '../core/diagnostics';
import { expenseTopic } from '../core/money';
import { storeParsed } from '../core/pipeline';
import type { Repo } from '../core/repo';
import { findEntities, search } from '../core/search';
import { newRepo, note } from './helpers';

const now = new Date(2026, 11, 23, 9), T = isoDate(now), at = (d: string, time = '10:00') => fromIso(d, time).getTime();
const scripted = (text: string, spy?: (p: string) => void): LLMProvider => ({ place: 'hub', label: 'scripted', budget: 4000, json: async () => ({ answers: true }), async *stream(m) { spy?.(m.at(-1)!.content); yield text; } });
const none = { llm: null, embedder: null, now };
async function document(repo: Repo, title: string, text: string, created_at = now.getTime()): Promise<string> {
  const id = await repo.put('item', null, { kind: 'document', title, body: '', status: 'queued', created_at });
  await storeParsed(repo, (await repo.get('item', id))!, { segments: text.split('\n').map((x) => ({ text: x, page: 1, section: null, source: 'text' as const, confidence: null, t0: null, t1: null })), pages: 1, lang: null }, null);
  return id;
}
async function mention(repo: Repo, item: string, name: string, type: 'person' | 'org' = 'person'): Promise<string> {
  const e = await repo.put('entity', null, { name, type });
  await repo.put('mention', null, { item_id: item, entity_id: e, origin: 'llm' });
  return e;
}

describe('things said to the assistant', () => {
  const said = (q: string) => detectStatement(q, T).map((s) => (s.type === 'task' ? [s.payload.title, s.payload.due_date] : s.type === 'expense' ? [s.payload.merchant, s.payload.amount_minor, s.payload.currency, s.payload.spent_on, s.payload.category] : []));
  it('reads promises and spending', () => {
    expect(said('I need to send the drawings to Priya by Friday')).toEqual([['Send the drawings to Priya', '2026-12-25']]);
    expect(said('I need to call the bank tomorrow. I also have to buy stamps.')).toEqual([['Call the bank', '2026-12-24'], ['Buy stamps', null]]);
    expect(said('I spent 12.50 EUR on lunch today')).toEqual([['Lunch', 1250, 'EUR', T, '']]);
    expect(said('I paid $40 to the dentist yesterday')).toEqual([['Dentist', 4000, 'USD', '2026-12-22', 'health']]);
  });
  it.each(['What do I need to send to Priya?', 'I need the lease', 'I need to find the lease', 'I have a question about the rent', 'boiler code', 'Lisbon trip', 'Do I have to pay the deposit', 'I need to know when the passport expires', 'I spent a lot last month', 'Summarize what I must do for the internship', 'how much I spent on food'])('leaves "%s" a question', (q) => expect(said(q)).toEqual([]));
  it('proposes every task and adds none', async () => {
    const repo = await newRepo(), a = await ask('I need to call the bank tomorrow. I also have to buy stamps.', [], { repo, ...none });
    expect(a).toMatchObject({ state: 'action', content: 'Add these 2 tasks?' });
    expect(a.suggestionIds).toHaveLength(2);
    expect(await repo.count('task')).toBe(0);
  });
});

describe('conversation memory', () => {
  it.each([['What did I ask you about the lease?', 'recall'], ['Did I ask about the boiler before?', 'recall'], ['Show my earlier questions', 'recall'], ['What did I ask Marcus to do?', 'search'], ['What questions did the landlord have?', 'search']])('%s → %s', (q, t) => expect(detectIntent(q, T).type).toBe(t));
  it('repeats earlier questions with the answer of that time, and leaves out this conversation', async () => {
    const repo = await newRepo();
    await note(repo, 'Flat', 'The boiler code is 7731.');
    const first = await converse('What is the boiler code?', null, { repo, llm: scripted('The boiler code is 7731 [1].'), embedder: null, now });
    const { answer, conversation } = await converse('What did I ask you about the boiler?', null, { repo, ...none });
    expect(answer.content).toBe('You asked before:\n- “What is the boiler code?”, today. The answer then: The boiler code is 7731. [1]');
    expect(answer.citations).toMatchObject([{ n: 1, kind: 'conversation', id: first.conversation }, { n: 0, kind: 'item', item_id: first.answer.citations[0]!.item_id, quote: '' }]); // the second is not shown: it ties this answer to the note
    expect((await converse('What did I ask you about the passport?', conversation, { repo, ...none })).answer.content).toBe('I found no earlier question about that.');
  });
});

describe('a question about one item', () => {
  it('reads only that item, also when asked for a summary or when another item fits better', async () => {
    const repo = await newRepo(), a = await note(repo, 'Lease A', 'The rent is 900 EUR.\n\nThe deposit is 1800 EUR.'), b = await note(repo, 'Lease B', 'The rent is 1200 EUR.');
    let prompt = '';
    const llm = scripted('The rent is 900 EUR [1].', (p) => { prompt = p; }), conversation = await startConversation(repo, 'x', a);
    expect((await converse('How much is the rent?', conversation, { repo, llm, embedder: null, now })).answer).toMatchObject({ state: 'grounded', citations: [{ item_id: a }] });
    expect(prompt).not.toContain('1200');
    await converse('What is this about?', conversation, { repo, llm, embedder: null, now });
    expect(prompt).toContain('deposit');
    expect(prompt).not.toContain('1200');
    expect((await ask('Tasks due today?', [], { repo, ...none, about: b })).state).toBe('no_evidence');
    await repo.remove('conversation', conversation);
    expect(await repo.kv(`about:${conversation}`)).toBeNull();
  });
  it('says so when the item does not answer', async () => {
    const repo = await newRepo(), a = await note(repo, 'Lease A', 'The rent is 900 EUR.');
    expect((await ask('Who is the plumber?', [], { repo, llm: { ...scripted('The plumber is Joe.'), json: async () => ({ answers: false }) }, embedder: null, now, about: a })).content).toBe(`${UNSURE}\n- “The rent is 900 EUR.” [1]`);
    expect((await ask('Who is the plumber?', [], { repo, llm: { ...scripted('The plumber is Joe.'), json: async () => ({}) }, embedder: null, now, about: a })).content).toBe(NOTHING);
  });
});

describe('versions of a document', () => {
  const text = (rent: number) => `This lease is made between Tom Becker and the tenant.\nThe monthly rent is ${rent} EUR and is due on the first.\nEither side can end the lease with three months notice.\nSmall repairs are paid by the tenant.\nPets are allowed after written approval.`;
  it('finds the changed copy and tells which one is newer', async () => {
    const repo = await newRepo(), old = await document(repo, 'Lease', text(900), at('2026-01-10')), next = await document(repo, 'Lease signed', text(950), at('2026-02-10'));
    await document(repo, 'Invoice', 'Invoice for paper and ink from the corner shop.\nThe total for this order is 30 EUR.\nPlease pay within fourteen days of receipt.');
    expect(await versionsOf(repo, old)).toMatchObject([{ id: next, newer: true, same: false, changed: 1 }]);
    expect(await versionsOf(repo, next)).toMatchObject([{ id: old, newer: false }]);
  });
  it('recognises the same text saved twice and ignores notes', async () => {
    const repo = await newRepo(), a = await document(repo, 'A', text(900), at('2026-01-10'));
    await document(repo, 'B', text(900), at('2026-01-11'));
    expect(await versionsOf(repo, a)).toMatchObject([{ title: 'B', same: true, changed: 0 }]);
    expect(await versionsOf(repo, await note(repo, 'n', text(900)))).toEqual([]);
  });
});

describe('spending topics', () => {
  it('uses the earlier choice, then the shop, then what was bought, and otherwise nothing', () => {
    expect(expenseTopic('Blue Door', 'Flat white coffee 3.20', [{ merchant: 'blue door', category: 'work' }])).toBe('work');
    expect(expenseTopic('Riverside Pharmacy', 'milk 2.00')).toBe('health');
    expect(expenseTopic('Hartmann', 'Milk 1.20\nBread 2.10\nEspresso 2.00')).toBe('groceries');
    expect(expenseTopic('Barclays', 'Transfer')).toBe('');
  });
  it('fills it in on a receipt, as a suggestion', async () => {
    const repo = await newRepo();
    await document(repo, 'r', 'CORNER GROCERY\nMilk 1.20\nBread 2.10\n12.12.2026\nTOTAL EUR 3.30');
    expect((await repo.list('suggestion', "type = 'expense'")).map((s) => s.payload)).toMatchObject([{ category: 'groceries', amount_minor: 330 }]);
    expect(await repo.count('expense')).toBe(0);
  });
});

describe('search filters', () => {
  const range = { from: '2026-12-01', to: '2026-12-31', label: '' };
  it('finds what was typed in by hand within a time span, by its own date', async () => {
    const repo = await newRepo(), item = await note(repo, 'Paint plans', 'Paint colours for the hall.', at('2026-03-01'));
    const due = await repo.put('task', null, { title: 'Buy paint', due_date: '2026-12-20', created_at: at('2026-06-01') });
    await repo.put('task', null, { title: 'Paint the fence', due_date: '2027-05-01', created_at: at('2026-12-05') });
    const undated = await repo.put('task', null, { title: 'Paint samples', created_at: at('2026-12-05') });
    const cost = await repo.put('expense', null, { merchant: 'Paint shop', amount_minor: 1, currency: 'EUR', spent_on: '2026-12-02', item_id: item });
    expect((await search(repo, 'paint', { range })).map((h) => h.id).sort()).toEqual([due, undated, cost].sort());
  });
  it('filters by topic across items, tasks and money', async () => {
    const repo = await newRepo(), a = await note(repo, 'Paint', 'Paint the hall.');
    await repo.put('item', a, { category: 'home' });
    await note(repo, 'Paint course', 'Learn to paint.');
    const t = await repo.put('task', null, { title: 'Buy paint', category: 'home' });
    await repo.put('task', null, { title: 'Paint report', category: 'work' });
    expect([...new Set((await search(repo, 'paint', { category: 'home' })).map((h) => h.item_id ?? h.id))].sort()).toEqual([a, t].sort());
  });
  it('still keeps loose tasks out when only one kind of item is wanted', async () => {
    const repo = await newRepo();
    await repo.put('task', null, { title: 'Buy paint', due_date: '2026-12-20' });
    expect(await search(repo, 'paint', { itemKinds: ['voice'], range })).toEqual([]);
  });
  it('finds people by the start of their name, the most mentioned first, and not those of deleted items', async () => {
    const repo = await newRepo(), a = await note(repo, 'a', 'x y'), b = await note(repo, 'b', 'x y'), gone = await note(repo, 'c', 'x y');
    const priya = await mention(repo, a, 'Priya Nair');
    await repo.put('mention', null, { item_id: b, entity_id: priya, origin: 'llm' });
    await mention(repo, a, 'Prime Studio', 'org'); await mention(repo, gone, 'Pringle');
    await repo.remove('item', gone);
    expect((await findEntities(repo, 'pri')).map((e) => [e.name, e.n])).toEqual([['Priya Nair', 2], ['Prime Studio', 1]]);
    expect(await findEntities(repo, 'iya')).toEqual([]);
  });
});

describe('Home', () => {
  it('shows the next reminder, what is still open, and items that fit a task', async () => {
    const repo = await newRepo(), item = await note(repo, 'Tiles', 'Priya picks the tiles.'), source = await note(repo, 'Letter', 'Something else.');
    await mention(repo, item, 'Priya');
    await repo.put('task', null, { title: 'Call Priya', due_date: T, due_time: '15:00', remind_at: at(T, '14:30') });
    await repo.put('task', null, { title: 'Answer the letter', due_date: '2026-12-24', item_id: source });
    await repo.put('task', null, { title: 'Wash the car', due_date: '2026-12-24' });
    await repo.put('task', null, { title: 'Old idea', created_at: at('2026-11-01') });
    await repo.put('task', null, { title: 'New idea', created_at: now.getTime() });
    await repo.put('task', null, { title: 'Urgent', priority: 2, created_at: now.getTime() });
    const b = await briefing(repo, now);
    expect(b.reminder?.title).toBe('Call Priya');
    expect(b.waiting.map((t) => t.title)).toEqual(['Urgent', 'Old idea']);
    expect(b.helpful.map((h) => [h.task.title, h.item.title])).toEqual([['Call Priya', 'Tiles'], ['Answer the letter', 'Letter']]);
  });
  it('recommends nothing when nothing fits', async () => {
    const repo = await newRepo();
    await note(repo, 'Garden', 'Planting tulips in the garden.');
    await repo.put('task', null, { title: 'Pay the garden hose bill', due_date: T });
    expect(await helpfulFor(repo, await repo.list('task'))).toEqual([]);
  });
});

describe('diagnostics', () => {
  it('keeps the technical part and drops everything personal', () => {
    expect(redact('Cannot read property \'length\' of undefined')).toBe('Cannot read property … of undefined');
    for (const m of ['Unexpected token “My diary” at 12', 'no such file /data/user/0/app/files/Passport.pdf', 'fetch https://my.hub/x?token=abc failed', 'mail ana@example.com failed', 'amount 1,240.00 EUR', 'C:\\Users\\Ana\\x.txt missing']) expect(redact(m), m).not.toMatch(/diary|Passport|hub|ana|240|abc/i);
  });
  it('groups repeats, stays small, measures, and can be cleared', async () => {
    const repo = await newRepo();
    for (let i = 0; i < 3; i++) await recordProblem(repo, 'home', new TypeError('x is undefined'), i);
    expect(await problems(repo)).toMatchObject([{ where: 'home', type: 'TypeError', times: 3, at: 2 }]);
    for (let i = 0; i < 40; i++) await recordProblem(repo, `s${i}`, 'odd');
    expect(await problems(repo)).toHaveLength(30);
    await Promise.all([recordTime(repo, 'Search', 10), recordTime(repo, 'Search', 30)]);
    expect((await timings(repo)).Search).toEqual({ n: 2, total: 40, max: 30, last: 30 });
    expect(await report(repo, { Version: '1' })).toContain('Search: 20 ms, 30 ms, 2');
    await clearDiagnostics(repo);
    expect([await problems(repo), await timings(repo)]).toEqual([[], {}]);
  });
});
