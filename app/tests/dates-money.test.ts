import { describe, expect, it } from 'vitest';
import { addMonths, findDates, findRange, sayDate } from '../core/dates';
import { newRepo } from './helpers';
import { byMonth, currencyOf, expensesCsv, findMoney, repairCurrencies, formatMoney, nextRenewal, parseAmount, totals } from '../core/money';

const T = '2026-12-23'; // a Wednesday
const one = (s: string, o = {}) => { const d = findDates(s, T, o)[0]; return d && (d.time ? `${d.date} ${d.time}` : d.date); };

describe('dates', () => {
  it.each([
    ['due 2027-01-15', '2027-01-15'], ['by 15 January 2027.', '2027-01-15'], ['January 15, 2027', '2027-01-15'], ['the 3rd of March 2028', '2028-03-03'],
    ['on 5 Jan', '2027-01-05'], ['Dec 28th at 3pm', '2026-12-28 15:00'], ['tomorrow at 9:30', '2026-12-24 09:30'], ['by Friday', '2026-12-25'],
    ['next Friday', '2027-01-01'], ['next Monday', '2026-12-28'], ['in two weeks', '2027-01-06'], ['in 3 days', '2026-12-26'], ['end of the month', '2026-12-31'], ['next week', '2026-12-28'],
    ['meet on Wednesday', '2026-12-30'], ['last Monday', '2026-12-21'], ['15.01.2027', '2027-01-15'],
  ])('%s', (s, want) => expect(one(s)).toBe(want));
  it('respects day and month order, and corrects impossible ones', () => {
    expect(one('03/04/2027')).toBe('2027-04-03');
    expect(one('03/04/2027', { dayFirst: false })).toBe('2027-03-04');
    expect(one('12/25/2026')).toBe('2026-12-25');
  });
  it('does not see dates that are not there', () => {
    for (const s of ['31 February 2027', 'version 1.2.3', 'I may go', 'march forward', 'the sun sat low', 'call 555-0100', 'order 20270115']) expect(findDates(s, T)).toEqual([]);
  });
  it('clamps month ends', () => { expect(addMonths('2027-01-31', 1)).toBe('2027-02-28'); expect(addMonths('2027-02-28', 1, 31)).toBe('2027-03-31'); });
  it('reads spans in questions', () => {
    expect(findRange('invoice I saved last month', T)).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
    expect(findRange('in march', T)).toMatchObject({ from: '2026-03-01', to: '2026-03-31' });
    expect(findRange('this week', T)).toMatchObject({ from: '2026-12-21', to: '2026-12-27' });
  });
  it('says dates plainly', () => expect([T, '2026-12-24', '2026-12-26', '2027-02-01'].map((d) => sayDate(d, T))).toEqual(['today', 'tomorrow', 'Saturday', '1 Feb 2027']));
});

describe('money', () => {
  it.each([['1,234.50', 1234.5], ['1.234,50', 1234.5], ['1 234,50', 1234.5], ['1,23,456.00', 123456], ['1,000', 1000], ['12', 12], ['4.5', 4.5], ['abc', null], ['', null]])('%s', (s, n) => expect(parseAmount(s as string)).toBe(n));
  it('finds amounts with their currency', () => expect(findMoney('Total $701.00, deposit 1200 EUR, £4.50 and Rs. 2,500').map((m) => [m.amount, m.currency])).toEqual([[701, 'USD'], [1200, 'EUR'], [4.5, 'GBP'], [2500, 'INR']]));
  it.each([
    ['I paid $5 20 minutes ago', 5], ['Paid €9.99 24 December', 9.99], ['Total $12.50 10:32', 12.5], ['TOTAL ₹250 15/12/2026', 250], ['Total $12.50 24 Dec 2026', 12.5], ['You pay $13.99 12 times a year', 13.99],
    ['Lunch $5 2000 metres away', 5], ['₹1,250.50 100 g tea', 1250.5], ['15/12/2026 250 rupees', 250], ['2026-12-15 250 rupees', 250], ['at 10:32 250 rupees', 250], ['Rs.500 15.12.2026', 500],
  ])('takes no part of a date, a time or a count: %s', (s, n) => expect(findMoney(s).map((m) => m.amount)).toEqual([n]));
  it.each([
    ['Rs 1,23,456.00', 123456], ['1 234,50 €', 1234.5], ['€1 234,50', 1234.5], ['1\u00a0234\u00a0567,89 EUR', 1234567.89], ['€ 1.234,50', 1234.5], ['$1,234.50', 1234.5], ['CHF 12 500', 12500], ['Rs.2 500', 2500], ['₹99', 99], ['$1234567', 1234567], ['3,5 euros', 3.5],
  ])('still reads grouped numbers: %s', (s, n) => expect(findMoney(s).map((m) => m.amount)).toEqual([n]));
  it('does not run two numbers together', () => expect(['9.99 24', '5 20', '12.50 100', '1 23 456', '1 234 567,89', ' 12 '].map(parseAmount)).toEqual([null, null, null, null, 1234567.89, 12]));
  it('never adds different currencies', () => expect(totals([{ amount_minor: 100, currency: 'USD' }, { amount_minor: 50, currency: 'EUR' }, { amount_minor: 1, currency: 'USD' }])).toEqual([['USD', 101], ['EUR', 50]]));
  it('formats currencies without decimals', () => expect(formatMoney(1500, 'JPY', 'en-US')).toBe('¥1,500'));
  it('rolls renewals forward and keeps the billing day', () => {
    expect(nextRenewal({ next_renewal: '2026-01-31', period: 'monthly' }, '2026-02-10')).toBe('2026-02-28');
    expect(nextRenewal({ next_renewal: '2026-01-31', period: 'monthly' }, '2026-03-01')).toBe('2026-03-31');
  });
  it('exports csv that cannot run formulas', () => {
    const e = { id: '1', created_at: 0, item_id: null, merchant: '=HYPERLINK("x")', amount_minor: 450, currency: 'GBP', category: 'Food', spent_on: T, note: '' };
    expect(expensesCsv([e])).toContain(`"'=HYPERLINK(""x"")","Food",4.50,GBP`);
    expect(byMonth([e], 'GBP', '2026-12').at(-1)).toEqual({ month: '2026-12', total: 450 });
  });
});

describe('currencies written as words', () => {
  it('are codes, also when the engine gives no named groups', () => {
    expect(['rupees', 'रुपये', 'రూపాయలు', 'euro', 'euros', 'dollars', 'INR', '€', undefined].map(currencyOf)).toEqual(['INR', 'INR', 'INR', 'EUR', 'EUR', 'USD', undefined, undefined, undefined]);
    expect(['250 rupees', '3 euros', '1 dollar', '20 GBP', '₹99'].map((x) => findMoney(x)[0]!.currency)).toEqual(['INR', 'EUR', 'USD', 'GBP', 'INR']);
  });
  it('are corrected in records saved earlier, and nothing else is touched', async () => {
    const repo = await newRepo(), e = { merchant: 'Lunch', amount_minor: 25000, category: '', spent_on: '2026-12-27', note: '', item_id: null, created_at: 1 };
    const a = await repo.put('expense', null, { ...e, currency: 'rupees' }), b = await repo.put('expense', null, { ...e, currency: 'EUR' });
    const s = await repo.put('suggestion', null, { item_id: null, type: 'expense', payload: { merchant: 'Tea', amount_minor: 100, currency: 'euros', spent_on: null, category: '' }, quote: '', confidence: 1, origin: 'rules', state: 'pending', created_at: 1 } as never);
    expect(await repairCurrencies(repo)).toBe(2);
    expect([(await repo.get('expense', a))!.currency, (await repo.get('expense', b))!.currency, ((await repo.get('suggestion', s))!.payload as { currency: string }).currency]).toEqual(['INR', 'EUR', 'EUR']);
    expect(await repairCurrencies(repo)).toBe(0);
  });
});
