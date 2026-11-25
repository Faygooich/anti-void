import { sameSeason, seasonAt, type Season } from '../model/season';
import { Store } from '../utils/emitter';
import { serverClockVersion, serverNow } from './serverClock';

/**
 * The one season every decoration reads (`useStore(seasonStore)` in React, `.get()` elsewhere).
 * It changes only when the stage or the event does: re-checked by a timer set for the next change
 * (so an open tab turns over at exactly 00:00 Moscow), once a minute (a sleeping device, a jump of
 * its clock) and whenever the server's clock is learnt anew.
 */
export const seasonStore = new Store<Season>(seasonAt(serverNow()));

let timer: ReturnType<typeof setTimeout> | null = null;

function refresh(): void {
  const now = serverNow();
  const next = seasonAt(now);
  if (!sameSeason(next, seasonStore.get())) seasonStore.set(next);
  if (timer) clearTimeout(timer);
  timer = null;
  // setTimeout can't wait longer than ~24.8 days; the minute tick covers anything further.
  const wait = next.nextChangeMs - now;
  if (Number.isFinite(wait) && wait < 2 ** 31 - 1) timer = setTimeout(refresh, Math.max(0, wait) + 20);
}

let started = false;
/** Starts following the clock (once, as the app starts). */
export function startSeason(): void {
  if (started) return;
  started = true;
  refresh();
  serverClockVersion.subscribe(refresh);
  setInterval(refresh, 60_000);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh());
}
