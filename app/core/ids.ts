import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

function format(b: Uint8Array, version: number): string {
  b[6] = (b[6]! & 0x0f) | (version << 4);
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b.subarray(0, 16));
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const uuid = (): string => format(randomBytes(16), 4);

/**
 * Same inputs, same id. Two devices that derive the same row from the same source produce one row, not two. Anyone who has such an id can test
 * guesses against it, so in an account it is stored sealed (`Repo.idsOf`). hub/orivyn/ids.py does the same.
 */
export const derivedId = (...parts: (string | number)[]): string => format(sha256(utf8ToBytes(parts.join('\u0001'))).slice(0, 16), 8);

/** Calculated without a key. Only those have version 8; a sealed one looks like a random id. */
export const isOpenId = (id: unknown): id is string => typeof id === 'string' && id.length === 36 && id[14] === '8';
export const sealedId = (key: string, id: string): string => format(hmac(sha256, hexToBytes(key), utf8ToBytes(id)), 4);
export const newKey = (): string => bytesToHex(randomBytes(32));
/** Says which keys somebody has without telling them. */
export const markOf = (keys: string[]): string | null => (keys.length ? bytesToHex(sha256(utf8ToBytes(keys.join(',')))).slice(0, 32) : null);
