import { existsSync, readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { compareItems } from '../core/compare';
import { decodeEntities, fileType, htmlToText, isHeic, parseDocx, parsePptx, parseTextFile } from '../core/documents';
import { newRepo, note } from './helpers';

describe('reading files on the phone', () => {
  it('keeps the article and drops menus and scripts', () => {
    const r = htmlToText(`<html><head><title>Bins &amp; days</title><style>x{}</style></head><body><nav>Home About</nav><script>alert("x")</script><h1>Collection</h1><p>Paper goes out on&nbsp;<b>Tuesday</b>.</p><ul><li>Glass<li>Tins</ul><table><tr><td>May</td><td>3</td></tr></table><footer>Imprint</footer></body></html>`);
    expect(r).toEqual({ title: 'Bins & days', text: 'Collection\n\nPaper goes out on Tuesday.\n\n- Glass\n- Tins\n\nMay | 3' });
  });
  it('decodes entities without inventing characters', () => expect(decodeEntities('&#8364;5 &#x41; &bogus; &#xD800;')).toBe('€5 A &bogus; '));
  it('reads Word paragraphs, headings and tables once each', () => {
    const p = (t: string, style = '') => `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t>${t}</w:t></w:r></w:p>`;
    const xml = `<w:document><w:body>${p('Terms', 'Heading1')}${p('Rent is due monthly.')}<w:tbl><w:tr><w:tc>${p('Rent')}</w:tc><w:tc>${p('950')}</w:tc></w:tr></w:tbl></w:body></w:document>`;
    expect(parseDocx(zipSync({ 'word/document.xml': strToU8(xml) })).segments.map((s) => [s.section, s.source, s.text])).toEqual([['Terms', 'text', 'Terms'], ['Terms', 'text', 'Rent is due monthly.'], ['Terms', 'table', 'Rent | 950']]);
  });
  it.runIf(existsSync('../.local/samples/lease.docx'))('reads a real Word file', () => expect(parseTextFile('docx', new Uint8Array(readFileSync('../.local/samples/lease.docx'))).segments.map((s) => s.text).join('\n')).toMatch(/lease/i));
  it('orders slides by number', () => {
    const s = (t: string) => strToU8(`<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`);
    expect(parsePptx(zipSync({ 'ppt/slides/slide10.xml': s('last'), 'ppt/slides/slide2.xml': s('first') })).segments.map((x) => [x.page, x.text])).toEqual([[1, 'first'], [2, 'last']]);
  });
  it.each([['a.PDF', '', 'pdf'], ['x', 'image/heic', 'image'], ['r.m4a', '', 'audio'], ['n.md', '', 'text'], ['z.exe', '', 'other']])('%s is %s%s', (n, m, t) => expect(fileType(n, m)).toBe(t));
});

it('compares two versions of a document by facts, people and sentences', async () => {
  const repo = await newRepo();
  const a = await note(repo, 'Lease v1', 'This lease is between the parties.\nThe total is 950 EUR.\nPlease pay by 1 March 2027.\nPets are allowed in the garden.');
  const b = await note(repo, 'Lease v2', 'This lease is between the parties.\nThe total is 990 EUR.\nPlease pay by 1 March 2027.');
  const c = await compareItems(repo, a, b);
  expect(c.facts.map((f) => [f.label, f.a?.norm, f.b?.norm, f.same])).toEqual([['Total', '95000 EUR', '99000 EUR', false], ['Pay by', '2027-03-01', '2027-03-01', true]]);
  expect(c.onlyA).toEqual(['The total is 950 EUR.', 'Pets are allowed in the garden.']);
  expect(c.common).toBe(2);
});

it('knows iPhone photos by name or type', () => {
  for (const [name, mime] of [['IMG_0042.HEIC', ''], ['a.heif', 'application/octet-stream'], ['photo', 'image/heic'], ['photo', 'image/heif-sequence']] as const) expect(isHeic(name, mime), name + mime).toBe(true);
  for (const [name, mime] of [['a.jpg', 'image/jpeg'], ['heic.pdf', 'application/pdf'], ['a.heic.txt', 'text/plain']] as const) expect(isHeic(name, mime), name).toBe(false);
});
