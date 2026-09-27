/**
 * Timing helpers for the emotes of Счётчик, Дух Пустоты and Суетливый (emotes.ts). All times are
 * seconds; every curve starts and ends at zero speed unless it says otherwise.
 */
import { seg, smooth } from '../animMath';

/** 0 → 1 over [a, b] with one soft overshoot: o = 1 → 4 %, 1.7 → 10 %, 2.5 → 19 %. */
export const back = (t: number, a: number, b: number, o = 1): number => {
  const v = smooth((t - a) / (b - a)) - 1;
  return 1 + v * v * ((o + 1) * v + o);
};

/** Up over [a, a + up], stays, down over [b − down, b]: a move there and back with a hold. */
export const pulse = (t: number, a: number, b: number, up = 0.15, down = up): number => seg(t, a, a + up) * (1 - seg(t, b - down, b));

/** One damped swing after `from`: 0 before, then a single soft wobble that dies out. */
export const settle = (t: number, from: number, hz = 3, decay = 7): number => {
  const u = t - from;
  return u <= 0 ? 0 : Math.exp(-decay * u) * Math.sin(u * hz * Math.PI * 2) * smooth(u / 0.06);
};

/** Fractional part, always 0..1. */
export const frac = (x: number): number => x - Math.floor(x);

/** Body points from poseKit these emotes use (re-exported so emotes.ts gets a single new import). */
export { handOnHip, temple } from '../poseKit';
