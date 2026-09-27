/** Small curve helpers for the first five temperaments' emotes (wave, hop, nod, shiver…). */
import { smooth } from '../animMath';

/** 0 → 1 over [a, b] with one soft overshoot: o = 1 → 4 %, 1.7 → 10 %; zero speed at both ends. */
export const back = (t: number, a: number, b: number, o = 1): number => {
  const v = smooth((t - a) / (b - a)) - 1;
  return 1 + v * v * ((o + 1) * v + o);
};

/** Up over [a, b], down over [c, d] — a smoothed plateau (zero speed at every corner). */
export const span = (t: number, a: number, b: number, c: number, d: number): number => smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c)));

/** One damped swing that starts at `t0` from zero (value and speed continuous there). */
export const swingAfter = (t: number, t0: number, hz: number, decay: number): number => {
  const u = t - t0;
  return u <= 0 ? 0 : Math.exp(-decay * u) * Math.sin(u * hz * Math.PI * 2);
};
