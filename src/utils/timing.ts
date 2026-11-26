export interface Debounced<A extends unknown[]> {
  (...args: A): void;
  /** Run the pending call now (e.g. on page hide). */
  flush(): void;
  cancel(): void;
}

/**
 * Trailing debounce with flush — autosave calls `flush()` on `pagehide` so nothing is lost.
 * `maxWaitMs`: calls that never pause (a box pushed for a minute) still run at least this often.
 */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number, maxWaitMs?: number): Debounced<A> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;
  /** When the first call still waiting came. */
  let since: number | null = null;
  const run = () => {
    timer = null;
    since = null;
    if (!pending) return;
    const args = pending;
    pending = null;
    fn(...args);
  };
  const d = ((...args: A) => {
    pending = args;
    if (timer) clearTimeout(timer);
    const now = Date.now();
    since ??= now;
    const wait = maxWaitMs === undefined ? ms : Math.max(0, Math.min(ms, since + maxWaitMs - now));
    timer = setTimeout(run, wait);
  }) as Debounced<A>;
  d.flush = () => {
    if (timer) clearTimeout(timer);
    run();
  };
  d.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
    since = null;
  };
  return d;
}

export const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Frame-rate independent exponential approach: fraction to move this frame. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
export const nowIso = (): string => new Date().toISOString();
