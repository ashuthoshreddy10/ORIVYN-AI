import { FRESH, FRESH_NONE, HELD_NONE, HELD_NOTES, HELD_QUESTIONS, LAST_NONE, LAST_NOTES, LAST_QUESTIONS, NEW_NONE, NEW_NOTES, NEW_QUESTIONS, NOTES, QUESTIONS, UNANSWERABLE } from './data';

type Q = { q: string; notes: string[] };
const all = { ...NOTES, ...HELD_NOTES, ...NEW_NOTES, ...LAST_NOTES }, notes = Object.entries(all).map(([id, n]) => ({ id, title: n.title, text: n.text }));
/** All English questions, over all English notes at once, which is harder than each set by itself. */
export const DEV_SETS = [{ label: 'English', notes, questions: ([...QUESTIONS, ...FRESH, ...HELD_QUESTIONS, ...NEW_QUESTIONS, ...LAST_QUESTIONS] as Q[]).map((x) => ({ q: x.q, ok: x.notes })), none: [...UNANSWERABLE, ...FRESH_NONE, ...HELD_NONE, ...NEW_NONE, ...LAST_NONE] }];
