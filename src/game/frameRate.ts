import { Store } from '../utils/emitter';

/**
 * The player's frame-rate cap: 120/144 Hz screens need not draw the room on every refresh. A
 * personal choice, remembered on this device only.
 */
export type FrameRateCap = '30' | '60' | 'unlimited';

export const FRAME_RATE_CAPS: readonly FrameRateCap[] = ['30', '60', 'unlimited'];

const KEY = 'anti-void.frameRate';

function load(): FrameRateCap {
  try {
    const v = localStorage.getItem(KEY);
    return FRAME_RATE_CAPS.includes(v as FrameRateCap) ? (v as FrameRateCap) : '60';
  } catch {
    return '60';
  }
}

export const frameRate = new Store<FrameRateCap>(load());

export function setFrameRate(cap: FrameRateCap): void {
  frameRate.set(cap);
  try {
    localStorage.setItem(KEY, cap);
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** Shortest time between two drawn frames, ms (0: every animation frame). */
export function frameInterval(cap: FrameRateCap = frameRate.get()): number {
  return cap === 'unlimited' ? 0 : 1000 / Number(cap);
}
