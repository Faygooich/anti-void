/** Small curve helpers shared by motion styles and emotes. All times are seconds. */

export const TAU = Math.PI * 2;

export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

export const smooth = (x: number): number => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

/** Smoothed progress of `t` through [a, b]: 0 before, 1 after. */
export const seg = (t: number, a: number, b: number): number => smooth((t - a) / (b - a));

/** A 0 → 1 → 0 sine bump across [a, b]. */
export const bump = (t: number, a: number, b: number): number => (t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a)));

/** 1 across [a, b] with soft edges `e` seconds long. */
export const hold = (t: number, a: number, b: number, e = 0.2): number => seg(t, a, a + e) * (1 - seg(t, b - e, b));

/** Deterministic pseudo-random 0..1 for an integer-ish seed. */
export const hash = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
