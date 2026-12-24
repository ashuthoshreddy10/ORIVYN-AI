/** Hermes has no web crypto. The core only needs secure random bytes; they come from the system's own generator. */
import { getRandomValues } from 'expo-crypto';

const g = globalThis as { crypto?: Partial<Crypto> };
if (!g.crypto?.getRandomValues) g.crypto = { ...g.crypto, getRandomValues: getRandomValues as Crypto['getRandomValues'] };
