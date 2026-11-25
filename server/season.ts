import { existsSync } from 'node:fs';
import { seasonAt, type Season } from '../src/model/season';

/**
 * The server's season clock. For checking the New Year decorations and event on a local copy,
 * SEASON_SHIFT=2026-12-31T10:00 (Moscow time) moves this clock there and lets it run on. It is
 * refused on Amvera (the /data volume is there) and in production mode, so it can never reach the
 * live site even if the variable is set by mistake.
 */
export function readSeasonShift(env: NodeJS.ProcessEnv = process.env, onHosting = existsSync('/data'), now = Date.now()): number {
  const at = env.SEASON_SHIFT?.trim();
  if (!at) return 0;
  if (onHosting || env.NODE_ENV === 'production') {
    console.warn('[season] SEASON_SHIFT ignored: only a local test server may move the season clock');
    return 0;
  }
  const t = Date.parse(/[+Z]/.test(at.slice(10)) ? at : `${at}+03:00`);
  if (!Number.isFinite(t)) {
    console.warn(`[season] SEASON_SHIFT=${at} is not a date, ignored`);
    return 0;
  }
  return t - now;
}

let shift = readSeasonShift();
if (shift) console.log(`[season] test clock: now is ${new Date(Date.now() + shift + 3 * 3600_000).toISOString().slice(0, 16)} Moscow`);

/** How far the season clock runs ahead of the real one (0 on the live site). */
export function seasonShiftMs(): number {
  return shift;
}

export function seasonNow(): number {
  return Date.now() + shift;
}

export function seasonNowState(): Season {
  return seasonAt(seasonNow());
}

/** Tests only. */
export function setSeasonShiftForTests(ms: number): void {
  shift = ms;
}
