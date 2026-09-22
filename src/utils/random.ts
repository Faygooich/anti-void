import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, ROOM_CODE_PREFIX } from '../config/net';

/** Random id for objects, rules and characters (not security-sensitive, but unique enough). */
export function newId(prefix = ''): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  let s = '';
  for (const b of bytes) s += b.toString(36).padStart(2, '0');
  return prefix + s.slice(0, 16);
}

/**
 * A fresh room code like `AV-7K4P9Q`, drawn from the OS CSPRNG. The alphabet has exactly 32
 * symbols, so `byte & 31` is uniform — no modulo bias, no rejection loop needed.
 */
export function generateRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  let code = '';
  for (const b of bytes) code += ROOM_CODE_ALPHABET[b & 31];
  return ROOM_CODE_PREFIX + code;
}

/** Normalises what a person typed ("av 7k4p9q", "7K4P9Q") into canonical form, or null. */
export function normalizeRoomCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  const body = raw.startsWith('AV') && raw.length === ROOM_CODE_LENGTH + 2 ? raw.slice(2) : raw;
  if (body.length !== ROOM_CODE_LENGTH) return null;
  for (const ch of body) if (!ROOM_CODE_ALPHABET.includes(ch)) return null;
  return ROOM_CODE_PREFIX + body;
}
