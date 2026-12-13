import type { Bulb, GarlandArt } from './garlandArt';

/**
 * The author's drawn garland (2026-12-09, instead of the pencil's): `decor/garland-pc.png`
 * (3840×240, flags and bulbs, a gift hanging on a ribbon) and `decor/garland-phone.png` (1170×300).
 * The glow is still code (Garland.tsx), laid over the drawn glass: the bulbs' places below were found
 * in the pictures (the middle of each glass, in the picture's px, and its colour).
 *
 * How it hangs: the phone's picture is as wide as the screen; the PC's is drawn for retina (1920 px
 * wide at half size), hangs from the top left at that size and is cut at the window's right edge;
 * on a window wider than 1920 it grows to fill it.
 */

type Spot = readonly [colour: number, x: number, y: number];

/** Red, blue, yellow, green: the drawn glass's colours and the light each one casts. */
export const DRAWN_GLOW = ['#ff3b30', '#2f7bff', '#ffd21f', '#3fd94a'] as const;

const R = 0;
const B = 1;
const Y = 2;
const G = 3;

export const DRAWN = {
  pc: {
    width: 3840,
    height: 240,
    /** The glass's radius in the picture, px. */
    glass: 15,
    spots: [
      [R, 22, 52], [B, 133, 101], [Y, 241, 99], [G, 344, 53], [R, 458, 61], [B, 573, 115], [Y, 692, 86], [G, 792, 33], [R, 901, 80], [B, 1022, 69],
      [R, 1108, 52], [B, 1219, 101], [Y, 1327, 99], [G, 1430, 53], [R, 1544, 61], [B, 1659, 115], [Y, 1778, 86], [G, 1878, 33], [R, 1987, 80], [B, 2108, 69],
      [R, 2194, 51], [B, 2305, 100], [Y, 2413, 98], [G, 2516, 52], [R, 2630, 60], [B, 2745, 114], [Y, 2864, 85], [G, 2964, 32], [R, 3073, 79], [B, 3194, 68],
      [R, 3278, 51], [B, 3389, 100], [Y, 3497, 98], [G, 3600, 52], [R, 3714, 60], [B, 3828, 114],
    ] as Spot[],
  },
  phone: {
    width: 1170,
    height: 300,
    glass: 18,
    spots: [
      [R, 24, 60], [B, 143, 118], [Y, 260, 115], [G, 371, 62], [R, 494, 71], [B, 617, 134], [Y, 746, 99], [G, 854, 38], [R, 971, 93], [B, 1101, 81],
    ] as Spot[],
  },
} as const;

/**
 * The drawn garland for a screen `w` wide, or null while the author's picture for it isn't there
 * (then the pencil draws one). `url` is the picture's URL (seasonArt).
 */
export function drawnGarland(w: number, phone: boolean, url: string | null, fit = false): GarlandArt | null {
  if (!url) return null;
  const d = phone ? DRAWN.phone : DRAWN.pc;
  // fit: a phone on its side shows the PC's whole picture across the screen, as big as on a PC in proportion
  const s = phone || fit ? w / d.width : Math.max(0.5, w / d.width);
  const picW = d.width * s;
  const glass = d.glass * s;
  const bulbs: Bulb[] = d.spots
    .map(([c, x, y]) => ({ x: x * s, y: y * s, r: glass, colour: 0 as const, hx: x * s, hy: y * s, glow: DRAWN_GLOW[c] }))
    // the ones past the window's edge never show
    .filter((b) => b.x - glass * 4 < w);
  return {
    url,
    left: 0,
    top: 0,
    width: Math.min(picW, w),
    height: d.height * s,
    picWidth: picW,
    bulbs,
    // the glow is sized from the pencil's glass size (its glass radius is 0.42 of it)
    glass: glass / 0.42,
  };
}
