import { describe, expect, it } from 'vitest';
import type { LLMProvider } from '../core/ai';
import { ask, converse, converseAloud, detectIntent, NOTHING, reattribute, swappedName, UNSURE, verify, type Evidence } from '../core/assistant';
import { isoDate } from '../core/dates';
import { groupByItem, search } from '../core/search';
import { newRepo, note } from './helpers';

const now = new Date(2026, 11, 23, 9), T = isoDate(now);
/** Stands in for a model so the checks around it can be tested. Real models are exercised in e2e.test.ts and eval.ts. */
const scripted = (text: string, spy?: (p: string) => void): LLMProvider => ({
  place: 'device', label: 'scripted', budget: 4000, json: async () => ({ answers: true }),
  async *stream(m) { spy?.(m.at(-1)!.content); yield text; },
});

describe('intent', () => {
  it.each([
    ['What did I need to complete today?', 'tasks'], ["What's overdue?", 'tasks'], ['show my tasks', 'tasks'], ['What do I have to do this week?', 'tasks'],
    ['What subscriptions do I have?', 'subscriptions'], ['How much did I spend last month?', 'spending'], ['Remind me to call Ana tomorrow', 'create'],
    ['What was the deadline mentioned in that document?', 'search'], ['Find the invoice I saved last month', 'search'], ['What did I discuss in my last meeting?', 'search'], ['What should I do differently in my next race?', 'search'], ['What should I do today?', 'tasks'], ['What did I promise Sam?', 'search'],
  ])('%s → %s', (q, t) => expect(detectIntent(q, T).type).toBe(t));
});

describe('answers from records', () => {
  it('lists exactly what is due, and what is late', async () => {
    const repo = await newRepo();
    await repo.put('task', null, { title: 'File taxes', due_date: T, due_time: '17:00' });
    await repo.put('task', null, { title: 'Old thing', due_date: '2026-12-20' });
    await repo.put('task', null, { title: 'Later', due_date: '2027-02-01' });
    const a = await ask('What do I need to do today?', [], { repo, llm: null, embedder: null, now });
    expect(a.content).toBe('You have 1 task due today:\n- File taxes at 17:00 [1]\n\nStill open from before:\n- Old thing, was due 20 Dec [2]');
    expect(a.citations.map((c) => c.label)).toEqual(['File taxes', 'Old thing']);
  });
  it('totals spending per currency and lists subscriptions', async () => {
    const repo = await newRepo();
    await repo.put('expense', null, { merchant: 'Cafe', amount_minor: 450, currency: 'GBP', spent_on: '2026-11-02' });
    await repo.put('expense', null, { merchant: 'Hotel', amount_minor: 12000, currency: 'EUR', spent_on: '2026-11-30' });
    await repo.put('expense', null, { merchant: 'Other month', amount_minor: 99, currency: 'EUR', spent_on: '2026-12-01' });
    expect((await ask('How much did I spend last month?', [], { repo, llm: null, embedder: null, now })).content).toContain('€120.00 + £4.50 across 2 entries');
    expect((await ask('What subscriptions do I have?', [], { repo, llm: null, embedder: null, now })).content).toBe('You have no subscriptions recorded.');
  });
  it('proposes a task instead of creating it', async () => {
    const repo = await newRepo(), a = await ask('Remind me to call Ana tomorrow at 3pm', [], { repo, llm: null, embedder: null, now });
    expect(a.state).toBe('action');
    expect(await repo.count('task')).toBe(0);
    expect((await repo.get('suggestion', a.suggestionIds![0]!))!.payload).toEqual({ title: 'Call Ana', due_date: '2026-12-24', due_time: '15:00' });
  });
});

describe('answers from saved text', () => {
  it('never asks the model when nothing relevant is saved', async () => {
    const repo = await newRepo();
    await note(repo, 'Bread', 'Mix flour and water, rest overnight.');
    let called = false;
    const a = await ask("What is my sister's passport number?", [], { repo, llm: scripted('It is 12345 [1]', () => { called = true; }), embedder: null, now });
    expect([a.content, a.state, called]).toEqual([NOTHING, 'no_evidence', false]);
  });
  it('sends only matching passages and returns their citation', async () => {
    const repo = await newRepo();
    const id = await note(repo, 'Flat', 'The boiler code is 7731 and the meter is under the stairs.');
    await note(repo, 'Diary', 'Something very private about work.');
    let prompt = '';
    const a = await ask('What is the boiler code?', [], { repo, llm: scripted('The boiler code is 7731 [1].', (p) => { prompt = p; }), embedder: null, now });
    expect(a).toMatchObject({ state: 'grounded', citations: [{ n: 1, item_id: id, label: 'Flat' }] });
    expect(prompt).not.toContain('private');
  });
  it('shows the passages when no model is available or it fails', async () => {
    const repo = await newRepo();
    await note(repo, 'Flat', 'The boiler code is 7731.');
    const broken: LLMProvider = { ...scripted(''), async *stream() { yield 'The'; throw new Error('out of memory'); } };
    for (const llm of [null, broken]) expect(await ask('boiler code', [], { repo, llm, embedder: null, now })).toMatchObject({ state: 'data', content: expect.stringContaining('7731'), citations: [{ label: 'Flat' }] });
  });
  it('takes a second look when the source lacks a word of the question', async () => {
    const repo = await newRepo();
    await note(repo, 'Piano', 'The tuner came for an hour and charged 95 EUR.');
    const looks: string[] = [], says = (answers: unknown): LLMProvider => ({ ...scripted('The charge was 95 EUR [1].'), place: 'hub', json: async (m) => { looks.push(m.at(-1)!.content); if (answers instanceof Error) throw answers; return { answers }; } });
    const about = (q: string, r: unknown) => ask(q, [], { repo, llm: says(r), embedder: null, now });
    const other = await about('What did the plumber charge for an hour?', false);
    expect([other.state, other.content.startsWith(UNSURE), other.content.includes('The tuner came'), other.citations.length]).toEqual(['data', true, true, 1]);
    expect(looks[0]).toMatch(/Piano[\s\S]*95 EUR[\s\S]*Question: What did the plumber charge for an hour\?/);
    expect((await about('What did the plumber charge for an hour?', true)).state).toBe('grounded');
    expect((await about('What did the plumber charge for an hour?', new Error('gone'))).state).toBe('unverified');
    expect((await about('What did the plumber charge for an hour?', {})).state).toBe('unverified');
    looks.length = 0;
    expect((await about('What did the tuner charge for an hour?', false)).state).toBe('grounded');
    expect(looks).toEqual([]);
  });
  it('understands a follow-up question', async () => {
    const repo = await newRepo();
    await note(repo, 'Internship', 'Internship application at Northwind needs a CV and two references. The deadline is 9 January 2027.');
    let prompt = '';
    const d = { repo, llm: scripted('It is due on 9 January 2027 [1].', (p) => { prompt = p; }), embedder: null, now };
    const cut = new AbortController(); cut.abort(); const kept = async () => [await d.repo.count('conversation'), await d.repo.count('message')], none = await kept();
    await converseAloud('What does the internship application need?', null, { ...d, signal: cut.signal }).catch(() => undefined); expect(await kept(), 'a spoken question that is cut off').toEqual(none);
    const { conversation } = await converseAloud('What does the internship application need?', null, d), one = await kept(); expect(one).not.toEqual(none);
    await converseAloud('And the fee?', conversation, { ...d, signal: cut.signal }).catch(() => undefined); expect(await kept(), 'only what was cut off goes').toEqual(one);
    const { answer } = await converse('and when is it due?', conversation, d);
    expect(prompt).toContain('9 January 2027');
    expect(answer.state).toBe('grounded');
    expect((await repo.list('message', '1=1', [], 'ORDER BY created_at')).map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  });
});

describe('verification', () => {
  const ev = (text: string, n = 1): Evidence => ({ text, date: '2026-12-01', citation: { n, kind: 'chunk', id: `${n}`, item_id: 'i', label: 'Doc', page: 1, t0: null, quote: text } });
  it('notices a name that the source does not have', () => {
    const aunt = [ev('She is moving to a smaller flat in Harwick in March.')];
    expect(swappedName('When is Birgit moving?', 'Birgit is moving in March [1].', aunt)).toBe(true);
    expect(swappedName('When is my aunt moving to Harwick?', 'She moves to Harwick in March [1].', aunt)).toBe(false);
    expect(swappedName('What did Birgit say?', 'Birgit lends out her wheelbarrow [1].', [ev("Birgit's wheelbarrow is lent out")])).toBe(false);
  });
  it('removes citations to sources that do not exist', () => expect(verify('Rent is 950 EUR [1][7].', [ev('Rent is 950 EUR')])).toMatchObject({ content: 'Rent is 950 EUR [1].', state: 'grounded' }));
  it('flags wrong numbers, missing citations and unrelated claims', () => {
    expect(verify('Rent is 990 EUR [1].', [ev('Rent is 950 EUR')]).state).toBe('unverified');
    expect(verify('Rent is 990 EUR [1].', [ev('Rent is 950 EUR')]).invented).toBe(true);
    expect(verify('Rent is 950 EUR.', [ev('Rent is 950 EUR')]).invented).toBe(false);
    expect(verify('Rent is 950 EUR.', [ev('Rent is 950 EUR')]).state).toBe('unverified');
    expect(verify('Bananas grow in tropical climates worldwide [1].', [ev('Rent is 950 EUR')]).state).toBe('unverified');
  });
  it('strips hidden reasoning and recognises a refusal', () => expect(verify("<think>hmm [1]</think>I couldn't find anything you've saved about that.", [ev('x')])).toMatchObject({ state: 'no_evidence', used: [] }));
});

describe('search', () => {
  it('matches word forms, accents and prefixes, and filters', async () => {
    const repo = await newRepo();
    const a = await note(repo, 'Résumé tips', 'Applying for internships in spring.', new Date(2026, 10, 3).getTime());
    const b = await note(repo, 'Garden', 'Planting tulips.', now.getTime());
    const ids = async (q: string, f = {}) => (await groupByItem(repo, await search(repo, q, f))).map((r) => r.item.id);
    expect(await ids('internship')).toEqual([a]);
    expect(await ids('resume')).toEqual([a]);
    expect(await ids('tul')).toEqual([b]);
    expect(await ids('planting internships', { range: { from: '2026-11-01', to: '2026-11-30', label: '' } })).toEqual([a]);
  });
  it('treats query syntax as plain text', async () => {
    const repo = await newRepo();
    await note(repo, 'x', 'hello world');
    for (const q of ['"', 'hello" OR *', 'NEAR(', 'a AND', "'; DROP TABLE item; --", '***', '']) await expect(search(repo, q)).resolves.toBeInstanceOf(Array);
    expect(await repo.count('item')).toBe(1);
  });
  it('stays fast with thousands of items', async () => {
    const repo = await newRepo();
    await repo.tx(async (t) => { for (let i = 0; i < 3000; i++) await t.put('chunk', null, { item_id: `i${i % 500}`, ord: 0, text: `note ${i} about topic${i % 97} and budget planning`, source: 'text', embedding: Buffer.from(Int8Array.from({ length: 384 }, (_, j) => ((i * 31 + j * 17) % 255) - 127).buffer).toString('base64') }); });
    const embedder = { place: 'device' as const, model: 'm', embed: async () => [Buffer.from(new Int8Array(384).fill(5).buffer).toString('base64')] };
    await search(repo, 'topic5 budget', {}, embedder);
    const t0 = performance.now();
    await search(repo, 'topic5 budget', {}, embedder);
    expect(performance.now() - t0).toBeLessThan(150);
  });
});

describe('citations point at the source that says it', () => {
  const ev = (n: number, text: string): Evidence => ({ citation: { n, kind: 'chunk', id: `c${n}`, item_id: 'i', label: 'Contract', page: n, t0: null, quote: '' }, text, date: '' });
  const sources = [ev(1, 'Invoice total 701 dollars, payable by 15 January.'), ev(2, 'Work is delivered within thirty days after the deposit is received.')];
  it('moves a wrong marker, keeps right ones and leaves unsupported ones alone', () => {
    expect(reattribute('The work is delivered within thirty days of the deposit [1].', sources)).toBe('The work is delivered within thirty days of the deposit [2].');
    expect(reattribute('The invoice total is 701 dollars [1]. Work is delivered within thirty days after the deposit [2].', sources)).toBe('The invoice total is 701 dollars [1]. Work is delivered within thirty days after the deposit [2].');
    expect(reattribute('Bananas grow on tall purple trees [1].', sources)).toBe('Bananas grow on tall purple trees [1].');
  });
  it('answers short questions with "how much" by words alone, on a phone without any model', async () => {
    const repo = await newRepo();
    await note(repo, 'Brightwell Studio', 'Invoice INV-2041. Design work, three days. Total due: 701.00 USD by 15 January.');
    const a = await ask('How much is the invoice?', [], { repo, llm: null, embedder: null, now });
    expect(a.state).toBe('data'); expect(a.content).toContain('701.00'); expect(a.citations).toHaveLength(1);
    expect((await ask('How much was the plumber?', [], { repo, llm: null, embedder: null, now })).content).toBe(NOTHING);
  });
  it('shows the closest passages when the small phone model gives up, but trusts a hub model', async () => {
    const repo = await newRepo();
    await note(repo, 'Boiler', 'The boiler is serviced every October by Heatwise.');
    const phone = await ask('Who services the boiler?', [], { repo, llm: scripted(NOTHING), embedder: null, now });
    expect(phone.content).toContain('no clear answer'); expect(phone.content).toContain('Heatwise'); expect(phone.citations).toHaveLength(1);
    const hub = (answers: boolean) => ask('Who services the boiler?', [], { repo, llm: { ...scripted(NOTHING), place: 'hub', json: async () => ({ answers }) }, embedder: null, now });
    expect((await hub(false)).state).toBe('no_evidence');
    expect(await hub(true)).toMatchObject({ state: 'data', citations: [{ n: 1 }] });
  });
});
