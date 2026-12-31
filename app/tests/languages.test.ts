import { describe, expect, it } from 'vitest';
import { ask, detectIntent } from '../core/assistant';
import { findDates, findRange } from '../core/dates';
import { migrate } from '../core/db';
import { groundExtraction, numbersSupported, rulesExtract, sentences, words } from '../core/extract';
import { plainDigits } from '../core/indic';
import { findMoney } from '../core/money';
import { search } from '../core/search';
import { newRepo, nodeDb, note } from './helpers';

const today = '2026-12-23', now = new Date(2026, 11, 23, 9); // a Wednesday
const dates = (s: string) => findDates(s, today).map((d) => (d.time ? `${d.date} ${d.time}` : d.date));
const tasks = (s: string) => rulesExtract(s, today).suggestions.map((x) => (x.type === 'task' ? [x.payload.title, x.payload.due_date, x.payload.due_time] : x.type));

describe('Hindi and Telugu words', () => {
  it('keeps vowel signs with their word, and treats spellings alike', () => {
    expect(words('किराया भरना')).toEqual(['किराया', 'भरना']);
    expect(words('అద్దె కట్టాలి')).toEqual(['అద్దె', 'కట్టాలి']);
    expect(words('ज़मीन माँ')).toEqual(words('जमीन मां'));
    expect(plainDigits('१२३ ౪౫౬')).toBe('123 456');
    expect(sentences('पहला वाक्य। दूसरा वाक्य है। రూ. 500 కట్టాలి. రెండోది.')).toEqual(['पहला वाक्य।', 'दूसरा वाक्य है।', 'రూ. 500 కట్టాలి.', 'రెండోది.']);
  });
});

describe('dates', () => {
  it.each([
    ['15 जनवरी 2027 को मिलना है', ['2027-01-15']], ['१५ जनवरी', ['2027-01-15']], ['शुक्रवार तक', ['2026-12-25']], ['अगले शुक्रवार', ['2027-01-01']],
    ['कल सुबह 10 बजे', ['2026-12-24 10:00']], ['कल शाम साढ़े 5 बजे', ['2026-12-24 17:30']], ['मैं कल बाज़ार गया था', ['2026-12-22']], ['परसों', ['2026-12-25']], ['दो हफ्ते में', ['2027-01-06']],
    ['జనవరి 15', ['2027-01-15']], ['15 జనవరి 2027', ['2027-01-15']], ['౧౫ జనవరి', ['2027-01-15']], ['శుక్రవారం లోపు', ['2026-12-25']], ['సోమవారానికి', ['2026-12-28']],
    ['రేపు ఉదయం 10 గంటలకు', ['2026-12-24 10:00']], ['ఎల్లుండి సాయంత్రం 6 గంటలకు', ['2026-12-25 18:00']], ['నిన్న', ['2026-12-22']], ['మూడు రోజుల్లో', ['2026-12-26']], ['రాత్రి 9 గంటలకు రేపు', ['2026-12-24 21:00']],
    ['कलम खरीदी', []], ['మేము వెళ్ళాం', []], // "pen" holds the word for tomorrow, "we" the word for May
  ])('%s', (s, want) => { expect(dates(s)).toEqual(want); });
  it('reads spans in questions', () => {
    expect([findRange('पिछले महीने कितना खर्च हुआ?', today)?.from, findRange('ఈ వారం ఏమి చెయ్యాలి?', today)?.from, findRange('కిందటి నెల', today)?.to, findRange('कल क्या करना है?', today)?.label]).toEqual(['2026-11-01', '2026-12-21', '2026-11-30', 'tomorrow']);
  });
});

describe('money', () => {
  it.each([['कुल ₹1,23,456.50', 123456.5], ['रु. 500 दिए', 500], ['500 रुपये', 500], ['५०० रुपए', 500], ['రూ. 1,500', 1500], ['1500 రూపాయలు', 1500], ['మొత్తం ౫౦౦ రూపాయలు', 500], ['500 rupees', 500]])('%s', (s, amount) => {
    expect(findMoney(s)).toMatchObject([{ amount, currency: 'INR' }]);
  });
  it('checks numbers across scripts', () => {
    expect(numbersSupported('The rent is 500 rupees', 'किराया ५०० रुपये है')).toBe(true);
    expect(numbersSupported('అద్దె 900 రూపాయలు', 'అద్దె ౫౦౦ రూపాయలు')).toBe(false);
  });
});

describe('tasks', () => {
  it.each([
    ['मुझे शुक्रवार तक किराया भरना है।', [['किराया भरना', '2026-12-25', null]]], ['कल सुबह 10 बजे डॉक्टर को फोन करना है', [['डॉक्टर को फोन करना', '2026-12-24', '10:00']]], ['दूध लाना मत भूलना', [['दूध लाना', null, null]]],
    ['मैं प्रिया को सोमवार को फोटो भेजूँगा।', [['प्रिया को फोटो भेजूँगा', '2026-12-28', null]]],
    ['శుక్రవారం లోపు అద్దె కట్టాలి.', [['అద్దె కట్టాలి', '2026-12-25', null]]], ['రేపు ఉదయం 10 గంటలకు డాక్టర్‌కి ఫోన్ చెయ్యాలి', [['డాక్టర్‌కి ఫోన్ చెయ్యాలి', '2026-12-24', '10:00']]], ['నేను ప్రియకు ఫోటోలు పంపిస్తాను.', [['ప్రియకు ఫోటోలు పంపిస్తాను', null, null]]],
    ['यह घर अपना है', []], ['क्या मुझे किराया भरना है?', []], ['मुझे यह नहीं करना है', []], ['నాకు నీళ్ళు కావాలి', []], ['ఏమి చెయ్యాలి?', []], ['అక్కడికి వెళ్ళకూడదు', []], ['रोज़ खाना बनाती है', []],
  ])('%s', (s, want) => { expect(tasks(s)).toEqual(want); });
  it('keeps what a model found in the text', () => {
    const text = 'मीटिंग: प्रिया को 15 जनवरी तक ₹2,000 भेजने हैं।';
    const d = groundExtraction({ tasks: [{ title: 'प्रिया को ₹2,000 भेजना', quote: 'प्रिया को 15 जनवरी तक ₹2,000 भेजने हैं', due: '2027-01-15' }], entities: [{ name: 'प्रिया', type: 'person' }], facts: [] }, text, today);
    expect(d.suggestions).toMatchObject([{ payload: { due_date: '2027-01-15' } }]);
    expect(d.entities).toEqual([{ name: 'प्रिया', type: 'person' }]);
  });
});

describe('questions', () => {
  it('knows what the records answer', () => {
    const t = (s: string) => { const i = detectIntent(s, today); return i.type === 'tasks' ? `${i.type} ${i.view} ${i.range?.label ?? ''}`.trim() : i.type; };
    expect(['इस हफ्ते क्या करना है?', 'ఈ వారం ఏమి చెయ్యాలి?', 'इस महीने कितना खर्च हुआ?', 'ఈ నెల ఎంత ఖర్చు అయింది?', 'कल माँ को फोन करना याद दिलाना', 'అద్దె ఎప్పుడు కట్టాలి?', 'किराया कब देना है?', 'వాహనం మరమ్మత్తుకు ఎంత ఖర్చు అయింది?'].map(t))
      .toEqual(['tasks range this week', 'tasks range this week', 'spending', 'spending', 'create', 'search', 'search', 'search']);
  });
  it('finds notes by words, in other forms too', async () => {
    const repo = await newRepo();
    await note(repo, 'అద్దె', 'ఇంటి అద్దె నెలకు 12,000 రూపాయలు. యజమాని పేరు రమేష్.'); await note(repo, 'दवा', 'डॉक्टर ने दवाइयाँ सुबह और रात को लेने को कहा।'); await note(repo, 'Lease', 'The rent is due on the first.');
    const top = async (q: string) => { const [h] = await search(repo, q, { kinds: ['item', 'chunk'] }); return h ? (await repo.get('item', h.item_id!))!.title : null; };
    expect([await top('ఇంటి అద్దె ఎంత?'), await top('అద్దెను ఎవరికి ఇవ్వాలి'), await top('दवाई कब लेनी है?'), await top('rent')]).toEqual(['అద్దె', 'అద్దె', 'दवा', 'Lease']);
    expect((await ask('ఇంటి అద్దె ఎంత?', [], { repo, llm: null, embedder: null, now })).content).toContain('12,000');
  });
  it('moves an old index over without losing anything', async () => {
    const db = nodeDb();
    await migrate(db);
    await db.exec(`DROP TABLE search; CREATE VIRTUAL TABLE search USING fts5(title, body, tokenize="porter unicode61 remove_diacritics 2"); PRAGMA user_version = 1;`);
    await db.run("INSERT INTO search(rowid, title, body) VALUES (7, 'माँ', 'किराया भरना है'), (8, 'Trips', 'Running to Zürich')");
    await migrate(db);
    const find = (q: string) => db.all<{ rowid: number }>('SELECT rowid FROM search WHERE search MATCH ?', [q]).then((r) => r.map((x) => x.rowid));
    expect([await find('"किराया"'), await find('"मां"'), await find('"कर"*'), await find('run zurich')]).toEqual([[7], [7], [], [8]]);
  });
});
