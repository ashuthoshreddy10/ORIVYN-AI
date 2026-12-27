import { describe, expect, it } from 'vitest';
import type { LLMProvider } from '../core/ai';
import { ask, detectIntent } from '../core/assistant';
import { briefing } from '../core/briefing';
import { fromIso } from '../core/dates';
import { eventsOn, eventTime, type CalendarEvent } from '../core/events';
import { forSpeech, languageOf } from '../core/language';
import { findClashes, myPromises, promisedToMe, reviewWeek, settlePromise, writeWeek } from '../core/week';
import { newRepo, note } from './helpers';

const now = new Date(2026, 11, 23, 9), today = '2026-12-23'; // a Wednesday
const at = (d: string, t: string) => fromIso(d, t).getTime();
const event = (title: string, d: string, from: string, to: string, place = ''): CalendarEvent => ({ title, start: at(d, from), end: at(d, to), allDay: false, place });
const base = { llm: null, embedder: null, now };

describe('the phone calendar', () => {
  const holiday: CalendarEvent = { title: 'Holiday', start: at('2026-12-23', '00:00'), end: at('2026-12-25', '00:00'), allDay: true, place: '' };
  it('puts events on the right days', () => {
    const list = [event('Dentist', today, '10:00', '10:30'), holiday];
    expect(eventsOn(list, today).map((e) => e.title)).toEqual(['Holiday', 'Dentist']);
    expect(eventsOn(list, '2026-12-24').map((e) => e.title)).toEqual(['Holiday']);
    expect(eventsOn(list, '2026-12-25')).toEqual([]); // the end is not part of it
    const night = { ...event('Night train', today, '22:00', '23:00'), end: at('2026-12-24', '07:00') };
    expect([eventTime(night, today), eventTime(night, '2026-12-24'), eventTime(holiday, today)]).toEqual(['From 22:00', 'Until 07:00', 'All day']);
  });
  it('is part of the briefing, without what is over', async () => {
    const b = await briefing(await newRepo(), now, '', [event('Early call', today, '07:00', '08:00'), event('Dentist', today, '10:00', '10:30')]);
    expect(b.events.map((e) => e.title)).toEqual(['Dentist']);
    expect(b.line).toContain('one event in your calendar');
  });
  it('answers questions about the day, and says when it may not look', async () => {
    const repo = await newRepo(), events = async () => [event('Dentist', '2026-12-24', '10:00', '10:30', 'Main St')];
    await repo.put('task', null, { title: 'Buy bread', due_date: '2026-12-24' });
    const a = await ask("What's on my calendar tomorrow?", [], { ...base, repo, events });
    expect(a.content).toContain('Dentist, 10:00 to 10:30, Main St');
    expect(a.content).toContain('Buy bread');
    expect((await ask('What do I need to do tomorrow?', [], { ...base, repo, events })).content).toContain('Dentist');
    expect((await ask("What's on my calendar tomorrow?", [], { ...base, repo })).content).toContain('does not read your calendar');
  });
});

describe('clashes', () => {
  it('finds overlaps and leaves neighbours and twins alone', async () => {
    const repo = await newRepo();
    await repo.put('task', null, { title: 'Call Ana', due_date: today, due_time: '10:15' });
    await repo.put('task', null, { title: 'Dentist', due_date: today, due_time: '14:00' });
    const tasks = await repo.list('task'), events = [event('Team meeting', today, '10:00', '11:00'), event('Lunch', today, '11:00', '12:00'), event('Dentist', today, '14:00', '15:00'), event('Early', today, '07:00', '08:30'), event('Also early', today, '08:00', '08:30')];
    expect(findClashes(tasks, events, today, '2026-12-30', now)).toMatchObject([{ day: today, time: '10:15', a: 'Team meeting', b: 'Call Ana', tasks: [tasks.find((t) => t.title === 'Call Ana')!.id] }]);
  });
});

describe('promises', () => {
  it('finds what others said, dates it from the day it was said, and can be settled', async () => {
    const repo = await newRepo();
    await note(repo, 'Site visit', 'Priya will send the drawings by Friday. It will rain on Monday. Marco promised to call the plumber. Will Ana come? Tom will not join. This will help.', at('2026-12-15', '10:00'));
    await note(repo, 'Old', 'Lena will bring the ladder.', at('2026-09-01', '10:00'));
    const list = await promisedToMe(repo, now);
    expect(list.map((p) => [p.who, p.what, p.due])).toEqual([['Priya', 'Send the drawings', '2026-12-18'], ['Marco', 'Call the plumber', null]]);
    expect((await ask('What am I waiting for?', [], { ...base, repo })).content).toContain('Priya: Send the drawings');
    await settlePromise(repo, list[0]!.id);
    expect((await promisedToMe(repo, now)).map((p) => p.who)).toEqual(['Marco']);
  });
  it('does not take contracts for promises', async () => {
    const repo = await newRepo(), id = await repo.put('item', null, { kind: 'document', title: 'Lease', status: 'ready', created_at: now.getTime() });
    await repo.put('chunk', null, { item_id: id, ord: 0, text: 'Harper Lettings will return the deposit.' });
    expect(await promisedToMe(repo, now)).toEqual([]);
  });
  it('reminds of what was said two days ago, not of what was said today', async () => {
    const repo = await newRepo();
    await note(repo, 'Old', "I'll send Ana the photos.", at('2026-12-19', '10:00'));
    await note(repo, 'New', "I'll water the plants.", at(today, '08:00'));
    expect((await myPromises(repo, now)).waiting.map((s) => (s.payload as { title: string }).title)).toEqual(['Send Ana the photos']);
    expect((await ask('What did I promise?', [], { ...base, repo })).content).toContain('Send Ana the photos');
  });
});

describe('spending questions', () => {
  it('reads topic, shop and comparison', () => {
    const q = (s: string) => { const i = detectIntent(s, today); return i.type === 'spending' ? [i.range.label, i.than?.label, i.on] : i.type; };
    expect(q('How much did I spend on food this month compared to last month?')).toEqual(['this month', 'last month', 'food']);
    expect(q('How much did I spend at Rewe last week?')).toEqual(['last week', undefined, 'Rewe']);
    expect(q('Did I spend more this month than last month?')).toEqual(['this month', 'last month', undefined]);
    expect(q('How much did I spend last month?')).toEqual(['last month', undefined, undefined]);
    expect(q('How much have I spent on coffee?')).toEqual(['this month', undefined, 'coffee']);
  });
  it('compares by code and never mixes currencies', async () => {
    const repo = await newRepo(), add = (merchant: string, amount_minor: number, spent_on: string, category: string, currency = 'EUR') => repo.put('expense', null, { merchant, amount_minor, spent_on, category, currency, note: '' });
    await add('Rewe', 5000, '2026-12-05', 'groceries'); await add('Cafe Uno', 1000, '2026-12-06', 'eating out'); await add('Rewe', 2000, '2026-11-05', 'groceries'); await add('Shell', 9000, '2026-12-07', 'transport'); await add('Deli', 700, '2026-11-09', 'eating out', 'GBP');
    const a = (await ask('How much did I spend on food this month compared to last month?', [], { ...base, repo })).content;
    expect(a).toContain('€60.00 this month, €20.00 last month: €40.00 more');
    expect(a).toContain('£0.00 this month, £7.00 last month: £7.00 less');
    expect(a).toContain('not over yet');
    expect((await ask('How much did I spend at Rewe last month?', [], { ...base, repo })).content).toContain('€20.00');
    expect((await ask('How much did I spend on shoes this month?', [], { ...base, repo })).content).toBe('No expenses on shoes are recorded for this month.');
  });
});

/** Answers `json` calls by what they ask for, and streams a fixed text. */
const model = (parts: string[], yes: (passage: string) => boolean, text: string): LLMProvider => ({
  place: 'hub', label: 'Test', budget: 6000,
  json: async (m, schema) => ('questions' in (schema as { properties: object }).properties ? { questions: parts } : { answers: yes(m[1]!.content) }),
  async *stream() { yield text; },
});
describe('questions with several parts', () => {
  const setup = async () => { const repo = await newRepo(); await note(repo, 'Plumber', 'The plumber quoted 300 EUR for the bathroom.'); await note(repo, 'Electrician', 'The electrician quoted 450 EUR for the kitchen.'); return repo; };
  it('looks up each part and answers from all of them', async () => {
    const repo = await setup(), llm = model(['What did the plumber quote?', 'What did the electrician quote?'], () => true, 'The plumber quoted 300 EUR [1]. The electrician quoted 450 EUR [2].');
    const a = await ask('Compare the quotes of the plumber and the electrician', [], { ...base, repo, llm });
    expect(a.state).toBe('grounded');
    expect(a.citations.map((c) => c.label).sort()).toEqual(['Electrician', 'Plumber']);
  });
  it('names the part that nothing answers', async () => {
    const repo = await setup(), llm = model(['What did the plumber quote?', 'What did the roofer quote?'], (p) => /plumber quoted[\s\S]*plumber quote\?/.test(p), 'The plumber quoted 300 EUR [1].');
    const a = await ask('Compare the quotes of the plumber and the roofer', [], { ...base, repo, llm });
    expect(a.content).toContain("I found nothing you've saved about: What did the roofer quote?");
  });
  it('does not show an invented number', async () => {
    const repo = await setup(), llm = model(['What did the plumber quote?', 'What did the electrician quote?'], () => true, 'The plumber quoted 999 EUR [1].');
    expect((await ask('Compare the quotes of the plumber and the electrician', [], { ...base, repo, llm })).content).not.toContain('999');
  });
});

describe('the week', () => {
  it('counts what happened and what is ahead', async () => {
    const repo = await newRepo();
    await repo.put('task', null, { title: 'Done lately', done_at: at('2026-12-20', '10:00') });
    await repo.put('task', null, { title: 'Done long ago', done_at: at('2026-12-01', '10:00') });
    await repo.put('task', null, { title: 'Late', due_date: '2026-12-20' });
    await repo.put('task', null, { title: 'Ahead', due_date: '2026-12-27' });
    const w = await reviewWeek(repo, now);
    expect([w.done, w.late, w.ahead].map((l) => l.map((t) => t.title))).toEqual([['Done lately'], ['Late'], ['Ahead']]);
    expect((await ask('Summarise my week', [], { ...base, repo })).content).toContain('you finished 1 task and saved 0 items');
  });
  it('drops lines of the summary that the sources do not carry', async () => {
    const repo = await newRepo();
    for (const [t, b] of [['Garden', 'The gardener planted three apple trees.'], ['Bank', 'The bank raised the credit limit to 5000 EUR.'], ['Trip', 'The train to Lyon leaves at 08:15.']] as const) await note(repo, t, b, at('2026-12-22', '10:00'));
    const w = await reviewWeek(repo, now), n = (t: string) => w.saved.findIndex((i) => i.title === t) + 1;
    const text = `- The gardener planted three apple trees [${n('Garden')}].\n- The bank raised your credit limit to 9000 EUR [${n('Bank')}].\n- Your train to Lyon leaves at 08:15 [${n('Trip')}].`;
    const s = await writeWeek(w, repo, model([], () => true, text));
    expect(s!.content.split('\n')).toHaveLength(2);
    expect(s!.content).not.toContain('9000');
  });
});

describe('reading aloud', () => {
  it('knows the language and leaves out marks', () => {
    expect([languageOf('Pay the rent'), languageOf('किराया भरना है'), languageOf('అద్దె కట్టాలి'), languageOf('Rent is अद्दे')]).toEqual(['en', 'hi', 'te', 'en']);
    expect(forSpeech('You have 2 tasks:\n- **Pay** rent [1]\n- Call Ana [2]')).toBe('You have 2 tasks:\nPay rent.\nCall Ana');
  });
});
