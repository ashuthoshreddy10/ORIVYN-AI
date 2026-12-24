/** Text formats a phone can read without a hub. PDFs and photos go through the native OCR module instead. */
import { strFromU8, unzipSync } from 'fflate';
import type { Parsed, Segment } from './ai';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', euro: '€', pound: '£', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
export const decodeEntities = (s: string): string => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{2,8});/gi, (m, e: string) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
});
const seg = (text: string, page: number | null = null, section: string | null = null, source: Segment['source'] = 'text'): Segment => ({ text, page, section, source, confidence: null, t0: null, t1: null });

/** Readable text of a web page: no scripts, menus or footers. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  let s = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|head|nav|footer|aside|form|template|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const main = /<(article|main)\b[^>]*>([\s\S]*)<\/\1>/i.exec(s)?.[2];
  if (main && main.replace(/<[^>]+>/g, '').trim().length > 200) s = main;
  const text = decodeEntities(s.replace(/\s+/g, ' ').replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/t[dh]>/gi, ' | ').replace(/<br\s*\/?>|<\/(tr|li)>/gi, '\n').replace(/<\/?(p|div|h[1-6]|section|ul|ol|table|blockquote|pre)\b[^>]*>/gi, '\n\n').replace(/<[^>]*>/g, ''));
  return { title, text: text.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').replace(/^ | \| *$| $/g, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}

const MAX_UNZIPPED = 60 * 1024 * 1024;
function openOffice(data: Uint8Array, want: RegExp): Record<string, string> {
  let total = 0;
  const files = unzipSync(data, { filter: (f) => { if (!want.test(f.name)) return false; total += f.originalSize; if (total > MAX_UNZIPPED) throw new Error('This file is too large to open on the phone.'); return true; } });
  return Object.fromEntries(Object.entries(files).map(([n, b]) => [n, strFromU8(b)]));
}
const runs = (xml: string, tag: 'w' | 'a') => decodeEntities(xml.replace(new RegExp(`<${tag}:(?:br|cr)\\b[^>]*>`, 'g'), '\n').replace(new RegExp(`<${tag}:tab\\b[^>]*/>`, 'g'), '\t').replace(/<[^>]+>/g, ''));

export function parseDocx(data: Uint8Array): Parsed {
  const xml = openOffice(data, /^word\/document\.xml$/)['word/document.xml'];
  if (!xml) throw new Error('This Word file could not be read.');
  const segments: Segment[] = [];
  let section: string | null = null;
  // Tables first become one token each, so their paragraphs are not read twice.
  for (const [block] of xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*?(?:\/>|>[\s\S]*?<\/w:p>)/g)) {
    if (block.startsWith('<w:tbl>')) {
      const rows = [...block.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].map(([r]) => [...r.matchAll(/<w:tc>[\s\S]*?<\/w:tc>|<w:tc\b[\s\S]*?<\/w:tc>/g)].map(([c]) => runs(c, 'w').trim()).join(' | '));
      if (rows.length) segments.push(seg(rows.join('\n'), null, section, 'table'));
      continue;
    }
    const text = runs(block, 'w').trim();
    if (!text) continue;
    if (/<w:pStyle w:val="(?:Heading|Title)/i.test(block)) section = text.slice(0, 120);
    segments.push(seg(text, null, section));
  }
  return { segments, pages: null, lang: null };
}

export function parsePptx(data: Uint8Array): Parsed {
  const files = openOffice(data, /^ppt\/slides\/slide\d+\.xml$/), n = (f: string) => Number(/(\d+)\.xml$/.exec(f)![1]);
  const slides = Object.keys(files).sort((a, b) => n(a) - n(b));
  return { segments: slides.flatMap((f, i) => { const t = [...files[f]!.matchAll(/<a:p>[\s\S]*?<\/a:p>/g)].map(([p]) => runs(p, 'a').trim()).filter(Boolean).join('\n'); return t ? [seg(t, i + 1)] : []; }), pages: slides.length, lang: null };
}

export type FileType = 'pdf' | 'image' | 'audio' | 'text' | 'html' | 'docx' | 'pptx' | 'xlsx' | 'other';
/** iPhone photos. The hub and many computers cannot read them. */
export const isHeic = (name: string, mime: string): boolean => /\.(heic|heif)$/i.test(name) || /^image\/hei[cf]/i.test(mime);
export function fileType(name: string, mime = ''): FileType {
  const ext = /\.(\w{1,5})$/.exec(name.toLowerCase())?.[1] ?? '';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (/^(jpe?g|png|webp|heic|heif|bmp|gif|tiff?)$/.test(ext) || mime.startsWith('image/')) return 'image';
  if (/^(m4a|mp3|wav|aac|ogg|opus|flac|3gp|amr)$/.test(ext) || mime.startsWith('audio/')) return 'audio';
  if (ext === 'docx' || mime.endsWith('wordprocessingml.document')) return 'docx';
  if (ext === 'pptx' || mime.endsWith('presentationml.presentation')) return 'pptx';
  if (ext === 'xlsx' || mime.endsWith('spreadsheetml.sheet')) return 'xlsx';
  if (/^html?$/.test(ext) || mime === 'text/html') return 'html';
  if (/^(txt|md|markdown|csv|tsv|json|log|rtf)$/.test(ext) || mime.startsWith('text/')) return 'text';
  return 'other';
}
/** Formats the phone reads by itself. The rest wait for a hub. */
export const phoneReads = (t: FileType): boolean => ['pdf', 'image', 'text', 'html', 'docx', 'pptx'].includes(t);

export function parseTextFile(type: FileType, data: Uint8Array): Parsed {
  if (type === 'docx') return parseDocx(data);
  if (type === 'pptx') return parsePptx(data);
  const raw = new TextDecoder().decode(data).replace(/^\uFEFF/, ''), text = type === 'html' ? htmlToText(raw).text : raw;
  return { segments: text.split(/\n{2,}/).filter((p) => p.trim()).map((p) => seg(p.trim())), pages: null, lang: null };
}
