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

/**
 * «Новогоднее оформление» in «Настройки» (shown 31.12-4.01): off, the decorations go (snow everywhere,
 * the garland, the snow on plates, frost, the dark paper, winter icons and lettering, the site's
 * icon), while what one plays with stays: the gifts, the колпаки, Церетэл in his, the group photo
 * (the author, 2026-11-25). A personal choice, remembered on this device only.
 */
const DECOR_KEY = 'anti-void.nyDecor';
function loadDecor(): boolean {
  try {
    return localStorage.getItem(DECOR_KEY) !== 'off';
  } catch {
    return true;
  }
}
export const nyDecorOn = new Store<boolean>(loadDecor());
export function setNyDecorOn(on: boolean): void {
  nyDecorOn.set(on);
  try {
    localStorage.setItem(DECOR_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** The season as the decorations see it: none at all while they are switched off in the event. */
export function decorOf(s: Season, on: boolean): Season {
  return !on && s.photo ? { ...s, stage: 0, event: false } : s;
}

/** What every decoration reads (snow, garland, icons…); the gifts, колпаки and the photo read seasonStore. */
export const decorStore = new Store<Season>(decorOf(seasonStore.get(), nyDecorOn.get()));
const redecorate = () => {
  const next = decorOf(seasonStore.get(), nyDecorOn.get());
  const now = decorStore.get();
  if (next.stage !== now.stage || next.event !== now.event || next.photo !== now.photo) decorStore.set(next);
};
seasonStore.subscribe(redecorate);
nyDecorOn.subscribe(redecorate);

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
