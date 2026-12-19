import { LIMITS } from '../model/schemas';
import { ACTIVITIES, EMOTE_IDS, type EmoteId } from '../types/character';
import type { MotionState, PlayerState } from '../types/player';

/**
 * PLAYER_MOVE as a few dozen bytes instead of JSON: it is by far the most frequent message
 * (moveSendHz from every player, relayed to everyone else), and the server only has to read
 * the numbers, check them and pass them on — no JSON, no zod on that path.
 *
 * Asset chunks are binary too, but theirs start with a big-endian header length of at most
 * 2048, so their first byte is always 0: MOVE_TAG can never be mistaken for one.
 *
 * Layout (little-endian): tag u8, flags u8, motion u8, emote u8, activity u8, then position
 * and velocity as six f32, then scale f32 (flag), over (u8 length + UTF-8, flag), and from the
 * authority the player's id (u8 length + UTF-8) last.
 */
export const MOVE_TAG = 0xa7;

const MOTIONS: readonly MotionState[] = ['idle', 'walk', 'run', 'jump'];
const FACING_LEFT = 1;
const HAS_EMOTE = 2;
const HAS_SCALE = 4;
const HAS_ACTIVITY = 8;
const HAS_OVER = 16;
const HAS_PLAYER = 32;
const SOLO = 64;
const REPEAT = 128;
const FIXED = 5 + 6 * 4;
const ID_MAX = 64;

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function isMovePacket(buf: ArrayBuffer): boolean {
  return buf.byteLength >= FIXED && new Uint8Array(buf, 0, 1)[0] === MOVE_TAG;
}

/** A move as bytes; `playerId` only on the authority's side (whose move it is). */
export function encodeMove(s: PlayerState, playerId?: string): ArrayBuffer {
  const over = s.over ? encoder.encode(s.over) : null;
  const pid = playerId ? encoder.encode(playerId) : null;
  const emote = s.emote ? (EMOTE_IDS as readonly string[]).indexOf(s.emote) : -1;
  const activity = s.activity ? ACTIVITIES.indexOf(s.activity) : -1;
  const scale = s.scale !== undefined;
  const size = FIXED + (scale ? 4 : 0) + (over ? 1 + over.length : 0) + (pid ? 1 + pid.length : 0);
  const out = new ArrayBuffer(size);
  const v = new DataView(out);
  const flags = (s.facing === -1 ? FACING_LEFT : 0) | (emote >= 0 ? HAS_EMOTE : 0) | (scale ? HAS_SCALE : 0) | (activity >= 0 ? HAS_ACTIVITY : 0) | (over ? HAS_OVER : 0) | (pid ? HAS_PLAYER : 0) | (s.solo && emote >= 0 ? SOLO : 0) | (s.rep && emote >= 0 ? REPEAT : 0);
  v.setUint8(0, MOVE_TAG);
  v.setUint8(1, flags);
  v.setUint8(2, Math.max(0, MOTIONS.indexOf(s.motion)));
  v.setUint8(3, Math.max(0, emote));
  v.setUint8(4, Math.max(0, activity));
  let at = 5;
  for (const n of [s.position.x, s.position.y, s.position.z, s.velocity.x, s.velocity.y, s.velocity.z]) {
    v.setFloat32(at, n, true);
    at += 4;
  }
  if (scale) {
    v.setFloat32(at, s.scale!, true);
    at += 4;
  }
  const bytes = new Uint8Array(out);
  for (const str of [over, pid]) {
    if (!str) continue;
    v.setUint8(at++, str.length);
    bytes.set(str, at);
    at += str.length;
  }
  return out;
}

const within = (n: number, limit: number) => Number.isFinite(n) && n >= -limit && n <= limit;

/**
 * Reads a move back, checked as strictly as playerStateSchema would: null when anything is off
 * (an unknown emote, a number out of range, a broken string). `playerId` is there only when the
 * authority wrote it.
 */
export function decodeMove(buf: ArrayBuffer): { s: PlayerState; playerId?: string } | null {
  if (!isMovePacket(buf)) return null;
  const v = new DataView(buf);
  const flags = v.getUint8(1);
  const motion = MOTIONS[v.getUint8(2)];
  if (!motion) return null;
  let emote: EmoteId | null = null;
  if (flags & HAS_EMOTE) {
    emote = EMOTE_IDS[v.getUint8(3)] ?? null;
    if (!emote) return null;
  }
  let at = 5;
  const n: number[] = [];
  for (let i = 0; i < 6; i++, at += 4) n.push(v.getFloat32(at, true));
  if (!n.slice(0, 3).every((x) => within(x, LIMITS.lowerCoord)) || !n.slice(3).every((x) => within(x, LIMITS.worldCoord))) return null;
  const s: PlayerState = {
    position: { x: n[0]!, y: n[1]!, z: n[2]! },
    velocity: { x: n[3]!, y: n[4]!, z: n[5]! },
    facing: flags & FACING_LEFT ? -1 : 1,
    motion,
    emote,
  };
  if (flags & SOLO) s.solo = true;
  if (flags & REPEAT) s.rep = true;
  if (flags & HAS_SCALE) {
    if (at + 4 > buf.byteLength) return null;
    const scale = v.getFloat32(at, true);
    at += 4;
    if (!Number.isFinite(scale) || scale < 0.3 || scale > 4) return null;
    s.scale = scale;
  }
  // An activity this build doesn't know (a newer peer's) is dropped, not the whole move.
  if (flags & HAS_ACTIVITY) {
    const activity = ACTIVITIES[v.getUint8(4)];
    if (activity) s.activity = activity;
  }
  const str = (): string | null => {
    if (at + 1 > buf.byteLength) return null;
    const len = v.getUint8(at++);
    if (len < 1 || len > ID_MAX || at + len > buf.byteLength) return null;
    try {
      const out = decoder.decode(new Uint8Array(buf, at, len));
      at += len;
      return out;
    } catch {
      return null;
    }
  };
  if (flags & HAS_OVER) {
    const over = str();
    if (over === null) return null;
    s.over = over;
  }
  let playerId: string | undefined;
  if (flags & HAS_PLAYER) {
    const id = str();
    if (id === null) return null;
    playerId = id;
  }
  if (at !== buf.byteLength) return null;
  return playerId === undefined ? { s } : { s, playerId };
}
