export type Vector = { v: Int8Array; norm: number };

const LOOKUP = new Int16Array(128).fill(-1);
[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].forEach((c, i) => { LOOKUP[c.charCodeAt(0)] = i; });
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '');
  const out = new Uint8Array((clean.length * 3) >> 2);
  for (let i = 0, o = 0, bits = 0, buf = 0; i < clean.length; i++) {
    buf = (buf << 6) | LOOKUP[clean.charCodeAt(i)]!;
    bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (buf >> bits) & 0xff; }
  }
  return out;
}
export function toBase64(b: Uint8Array): string {
  const parts: string[] = [];
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const x = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += ALPHABET[(x >> 18) & 63]! + ALPHABET[(x >> 12) & 63]! + (i + 1 < b.length ? ALPHABET[(x >> 6) & 63]! : '=') + (i + 2 < b.length ? ALPHABET[x & 63]! : '=');
    if (s.length > 8192) { parts.push(s); s = ''; }
  }
  return parts.join('') + s;
}

export function decodeVector(b64: string): Vector {
  const v = new Int8Array(fromBase64(b64).buffer);
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i]! * v[i]!;
  return { v, norm: Math.sqrt(sum) || 1 };
}
/** Same int8 packing the hub uses (hub/orivyn/ai.py `pack`). */
export function encodeVector(raw: ArrayLike<number>): string {
  let top = 0;
  for (let i = 0; i < raw.length; i++) top = Math.max(top, Math.abs(raw[i]!));
  const out = new Int8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = Math.round((raw[i]! / (top || 1)) * 127);
  return toBase64(new Uint8Array(out.buffer));
}
export function cosine(a: Vector, b: Vector): number {
  if (a.v.length !== b.v.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.v.length; i++) dot += a.v[i]! * b.v[i]!;
  return dot / (a.norm * b.norm);
}

/**
 * Models spread their similarities differently: with one, unrelated texts score 0.58, with another 0.70. The limits in search.ts were found
 * with bge-small. Other models are brought to its scale by two points: the median for the right note and for questions nothing answers
 * (docs/AI_EVALUATION.md, tests/eval/embedders.mts).
 */
const SCALE: Record<string, (x: number) => number> = { 'embeddinggemma-2': (x) => 0.58 + 1.5 * (x - 0.7) };
export const calibrated = (model: string, similarity: number): number => SCALE[model]?.(similarity) ?? similarity;
