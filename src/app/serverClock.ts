import { IS_PAGES } from '../config/target';
import { Store } from '../utils/emitter';

/**
 * The server's clock as this device sees it: `serverNow()` = the device's clock + an offset learnt
 * from the server (the home screen's notices answer, more precisely a room's ping). Season
 * decorations and the New Year event follow it, so a device with a wrong clock still sees the
 * right day. The Pages edition has no server: offset 0, the device's own clock.
 */
let offsetMs = 0;
/** Bumped whenever serverNow() jumps (a new offset, a test shift): the season store re-reads then. */
export const serverClockVersion = new Store<number>(0);

/** How sure the current offset is: a room's ping beats an HTTP answer (it measures the round trip). */
let precision: 'none' | 'http' | 'room' = 'none';

export function serverNow(): number {
  return Date.now() + offsetMs + devPart() + serverShift;
}

/**
 * A local test server's season shift (SEASON_SHIFT, never on Amvera: there it is always 0). Kept
 * apart from the offset because a room's ping measures the server's real clock.
 */
let serverShift = 0;
export function learnServerShift(ms: number): void {
  if (IS_PAGES || !Number.isFinite(ms) || ms === serverShift) return;
  // A test clock set to a moment (?seasonAt=, the panel) stays on it: the two shifts don't add up.
  if (import.meta.env.DEV && devShift) devShift -= ms - serverShift;
  serverShift = ms;
  serverClockVersion.update((v) => v + 1);
}

/** From an HTTP answer with the server's `now`, sent `sentAt` and received now (Date.now() values). */
export function learnFromHttp(serverMs: number, sentAt: number): void {
  if (IS_PAGES || !Number.isFinite(serverMs) || precision === 'room') return;
  const received = Date.now();
  precision = 'http';
  setOffset(serverMs + (received - sentAt) / 2 - received);
}

/** From a room's own clock estimate (RoomClient's offset to the authority, the server itself). */
export function learnFromRoom(offset: number): void {
  if (IS_PAGES || !Number.isFinite(offset)) return;
  precision = 'room';
  setOffset(offset);
}

function setOffset(offset: number): void {
  // Under a second is noise; a re-render of every decoration over it is not worth it.
  if (Math.abs(offset - offsetMs) < 1000) return;
  offsetMs = offset;
  serverClockVersion.update((v) => v + 1);
}

/**
 * Only for checking (`npm run dev`): the season's test clock. `?seasonAt=2026-12-29T12:00` (Moscow)
 * or the «Сезон» panel moves this tab's clock and can run it faster; the setting survives reloads
 * and moves round the site (sessionStorage). Production builds never take this branch.
 */
let devShift = 0;
/** How fast the test clock runs (1 = real time) and from which real instant. */
let devRate = 1;
let devRateFrom = 0;
const DEV_KEY = 'anti-void.seasonClock';

/** The test clock's own reading on top of the real one (0 outside the local build). */
function devPart(): number {
  return devShift + (devRate === 1 ? 0 : (Date.now() - devRateFrom) * (devRate - 1));
}

function saveDev(): void {
  try {
    if (!devShift && devRate === 1) sessionStorage.removeItem(DEV_KEY);
    else sessionStorage.setItem(DEV_KEY, JSON.stringify({ shift: devPart(), rate: devRate, saved: Date.now() }));
  } catch {
    /* no storage: only this page keeps it */
  }
}

export function setDevShift(ms: number): void {
  if (!import.meta.env.DEV) return;
  devShift = ms;
  devRate = 1;
  serverClockVersion.update((v) => v + 1);
  saveDev();
}

/** Local build only: makes serverNow() read `at` right now (and run on from there at the same speed). */
export function jumpClockTo(at: number): void {
  if (!import.meta.env.DEV) return;
  const rate = devRate;
  devRate = 1;
  devShift = at - (Date.now() + offsetMs + serverShift);
  setDevRate(rate);
}

/** Local build only: the test clock runs `rate` times faster from now on (1 = real time). */
export function setDevRate(rate: number): void {
  if (!import.meta.env.DEV) return;
  // Fold what the old speed gained into the shift, so the reading doesn't jump.
  devShift = devPart();
  devRate = rate;
  devRateFrom = Date.now();
  serverClockVersion.update((v) => v + 1);
  saveDev();
}

export function devClockRate(): number {
  return devRate;
}

/** Whether the test clock is in use (moved or sped up). */
export function devClockOn(): boolean {
  return devShift !== 0 || devRate !== 1;
}

if (import.meta.env.DEV && typeof location !== 'undefined') {
  const at = new URLSearchParams(location.search).get('seasonAt');
  const t = at ? Date.parse(`${at}${/[+Z]/.test(at.slice(10)) ? '' : '+03:00'}`) : NaN;
  // A ?seasonAt= in the address is taken once per tab; after that the panel's clock (saved) wins on reloads.
  let fresh: boolean;
  try {
    fresh = !!at && sessionStorage.getItem(`${DEV_KEY}.param`) !== at;
    if (at) sessionStorage.setItem(`${DEV_KEY}.param`, at);
  } catch {
    fresh = !!at;
  }
  if (fresh && Number.isFinite(t)) {
    devShift = t - Date.now();
    saveDev();
  } else {
    try {
      const saved = JSON.parse(sessionStorage.getItem(DEV_KEY) ?? 'null') as { shift: number; rate: number; saved: number } | null;
      if (saved && Number.isFinite(saved.shift)) {
        // Carry on from where it was, as far on as it ran meanwhile.
        devShift = saved.shift + (Date.now() - saved.saved) * (saved.rate - 1);
        devRate = saved.rate;
        devRateFrom = Date.now();
      }
    } catch {
      /* nothing saved */
    }
  }
  // A sped-up clock passes stage edges faster than real timers: let the season re-read it often.
  setInterval(() => {
    if (devRate !== 1) serverClockVersion.update((v) => v + 1);
  }, 250);
  // Saved now and then, so a reload keeps a running clock where it got to.
  setInterval(() => devRate !== 1 && saveDev(), 2000);
}
