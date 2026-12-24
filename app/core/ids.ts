import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';

function format(b: Uint8Array, version: number): string {
  b[6] = (b[6]! & 0x0f) | (version << 4);
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b.subarray(0, 16));
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const uuid = (): string => format(randomBytes(16), 4);

/** Same inputs, same id. Two devices that derive the same row from the same source produce one row, not two. */
export const derivedId = (...parts: (string | number)[]): string => format(sha256(utf8ToBytes(parts.join('\u0001'))).slice(0, 16), 8);
