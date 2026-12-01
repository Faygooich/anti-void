import type { StickerStyle } from '../../model/stickers';
import type { PhoneSpot } from '../../model/supportWall';

/** A sticker on the support wall: where its middle is (x from the page's middle line, y from the top), turned and sized. */
export interface WallSticker {
  id: string;
  /** A picture at hand (the demo, the one just drawn), or… */
  src?: string;
  /** …the stored drawing's id (from the server). */
  drawing?: string;
  style: StickerStyle;
  /** Px from the middle of the page, at full size. */
  x: number;
  /** Px from the top of the wall. */
  y: number;
  rot: number;
  scale: number;
  /** Its spot on a phone's wall; none: found by itself. */
  phone?: PhoneSpot | null;
  /** What is drawn (supportWall MASK_N); none = the whole square (a paper slip, or not read yet). */
  mask?: string | null;
  /** Null when the payer hid the amount. */
  amount: number | null;
  /** Null when anonymous. */
  nick: string | null;
}

/**
 * Stand-in stickers for the local demo, until the server keeps real ones: simple ink doodles,
 * drawn as vectors so they stay sharp at any size.
 */
const DOODLES: { d: string; fill: string }[] = [
  { d: 'M50 12 L60 38 L88 40 L66 58 L74 86 L50 70 L26 86 L34 58 L12 40 L40 38 Z', fill: '#f5ecd3' },
  { d: 'M50 12 a14 14 0 1 0 0.1 0 Z M36 46 Q50 40 64 46 L64 78 Q50 84 36 78 Z M42 80 L42 94 M58 80 L58 94', fill: '#e8eaf7' },
  { d: 'M24 44 L28 18 L42 34 Q50 32 58 34 L72 18 L76 44 Q80 76 50 80 Q20 76 24 44 Z M40 52 l0 4 M60 52 l0 4 M46 64 Q50 68 54 64', fill: '#ffffff' },
  { d: 'M62 16 A36 36 0 1 0 84 66 A28 28 0 1 1 62 16 Z', fill: '#f5ecd3' },
  { d: 'M42 50 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0 M50 42 Q40 20 50 14 Q60 20 50 42 M58 50 Q80 40 86 50 Q80 60 58 50 M50 58 Q60 80 50 86 Q40 80 50 58 M42 50 Q20 60 14 50 Q20 40 42 50', fill: '#f6e3e0' },
  { d: 'M26 70 Q10 70 12 56 Q14 44 28 46 Q30 28 48 30 Q62 22 70 38 Q88 36 88 54 Q90 70 72 70 Z', fill: '#e4efe2' },
  { d: 'M50 82 C20 60 12 40 26 28 C38 18 50 28 50 36 C50 28 62 18 74 28 C88 40 80 60 50 82 Z', fill: '#f6e3e0' },
];

const svgUrl = (d: string, fill: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="4 4 92 92" width="600" height="600"><path d="${d}" fill="${fill}" stroke="#2c2a27" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  )}`;

const PLACES: [number, number, number, number, number | null, string | null][] = [
  // doodle, x, y, rot, amount, nick
  [0, -420, 150, -8, 500, 'vika'],
  [1, -385, 360, 5, 2000, 'asya'],
  [2, -470, 560, -3, null, 'borya'],
  [3, 380, 130, 10, 150, null],
  [4, 470, 330, -6, 300, 'lis'],
  [5, 330, 520, 4, null, null],
  [6, -380, 760, 7, 50, 'mimi'],
  [0, 430, 740, -12, 1000, 'kot'],
];

export function demoWall(): WallSticker[] {
  return PLACES.map(([k, x, y, rot, amount, nick], i) => ({
    id: `demo-${i}`,
    src: svgUrl(DOODLES[k]!.d, DOODLES[k]!.fill),
    style: i % 3 === 2 ? 'paper' : 'cut',
    x,
    y,
    rot,
    scale: amount ? Math.min(1.4, 0.8 + amount / 2500) : 0.9,
    amount,
    nick,
  }));
}
