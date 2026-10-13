/**
 * The little signs over a Матия (♥ z ! ? ✦ ♪ … and the Counter's digits) drawn by hand, the way the
 * interface is drawn: an ink line with a thin paper rim (it reads on a dark floor too), and it is
 * drawn as it appears - the pen runs along the strokes in GLYPH_DRAW_SECONDS. Digits and anything
 * else are written in Buccaneer, left to right. A glyph is a few frames of that drawing on a 128px
 * canvas; the last frame is the whole sign.
 */
export const GLYPH_FRAMES = 6;
export const GLYPH_DRAW_SECONDS = 0.3;

const SIZE = 128;
const INK = '#2c2a27';
const PAPER = 'rgba(244, 243, 240, 0.92)';
const LINE = 6;
const RIM = 11;

type Pt = [number, number];
type Stroke = Pt[];

const TAU = Math.PI * 2;

/** A curve from a function of t in 0..1, `n` points. */
function curve(n: number, f: (t: number) => Pt): Stroke {
  return Array.from({ length: n + 1 }, (_, i) => f(i / n));
}

/** Hand-drawn strokes of the signs the emotes use, in a 128 square (null: write it as text). */
export function glyphStrokes(text: string): Stroke[] | null {
  switch (text) {
    case '♥':
      return [
        curve(48, (t) => {
          const a = t * TAU;
          return [64 + 2.6 * 16 * Math.sin(a) ** 3, 62 - 2.6 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))];
        }),
      ];
    case 'z':
      return [
        [
          [40, 40],
          [88, 38],
          [40, 90],
          [90, 88],
        ],
      ];
    case '!':
      return [
        [
          [64, 22],
          [62, 78],
        ],
        [
          [62, 102],
          [62.5, 102.5],
        ],
      ];
    case '?':
      return [
        curve(24, (t) => {
          // A hook: over the top, down the right, back to the middle and down.
          if (t < 0.75) {
            const a = Math.PI + (t / 0.75) * Math.PI * 1.45;
            return [64 + 22 * Math.cos(a), 44 + 20 * Math.sin(a)];
          }
          const u = (t - 0.75) / 0.25;
          return [60 + 3 * (1 - u), 66 + 14 * u];
        }),
        [
          [62, 100],
          [62.5, 100.5],
        ],
      ];
    case '✦':
      return [
        [
          [64, 16],
          [72, 56],
          [112, 64],
          [72, 72],
          [64, 112],
          [56, 72],
          [16, 64],
          [56, 56],
          [64, 16],
        ],
      ];
    case '♪':
      return [
        curve(28, (t) => [54 + 14 * Math.cos(t * TAU + 0.6), 92 + 10 * Math.sin(t * TAU + 0.6)]),
        [
          [68, 92],
          [68, 26],
          [94, 40],
        ],
      ];
    case '…':
      return [28, 64, 100].map((x) => [
        [x, 82],
        [x + 0.5, 82.5],
      ]);
    case '+':
      return [
        [
          [64, 26],
          [63, 102],
        ],
        [
          [26, 63],
          [102, 65],
        ],
      ];
    case '×':
      return [
        [
          [36, 36],
          [92, 92],
        ],
        [
          [92, 36],
          [36, 92],
        ],
      ];
    case '=':
      return [
        [
          [30, 50],
          [98, 49],
        ],
        [
          [30, 80],
          [98, 79],
        ],
      ];
    case '−':
    case '-':
      return [
        [
          [30, 64],
          [98, 63],
        ],
      ];
    default:
      return null;
  }
}

/** Every few pixels a point, each moved a little off the line like a hand: the same every time (by text). */
function wobble(strokes: Stroke[], seed: number): Stroke[] {
  let k = seed;
  return strokes.map((s) => {
    const out: Stroke = [];
    for (let i = 0; i < s.length - 1; i++) {
      const [ax, ay] = s[i]!;
      const [bx, by] = s[i + 1]!;
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, by - ay) / 5));
      for (let j = 0; j < n; j++) {
        const t = j / n;
        k += 1;
        out.push([ax + (bx - ax) * t + Math.sin(k * 0.9 + seed) * 0.9, ay + (by - ay) * t + Math.cos(k * 0.7 + seed) * 0.9]);
      }
    }
    out.push(s[s.length - 1]!);
    return out;
  });
}

function length(s: Stroke): number {
  let l = 0;
  for (let i = 1; i < s.length; i++) l += Math.hypot(s[i]![0] - s[i - 1]![0], s[i]![1] - s[i - 1]![1]);
  return l;
}

/** The strokes up to `budget` pixels of pen travel, in order (a dot counts as a short stroke). */
function upTo(strokes: Stroke[], budget: number): Stroke[] {
  const out: Stroke[] = [];
  for (const s of strokes) {
    if (budget <= 0) break;
    const l = Math.max(length(s), 6);
    if (l <= budget) {
      out.push(s);
      budget -= l;
      continue;
    }
    const part: Stroke = [s[0]!];
    let left = budget;
    for (let i = 1; i < s.length && left > 0; i++) {
      const [ax, ay] = s[i - 1]!;
      const [bx, by] = s[i]!;
      const d = Math.hypot(bx - ax, by - ay);
      if (d <= left) {
        part.push([bx, by]);
        left -= d;
      } else {
        part.push([ax + ((bx - ax) * left) / d, ay + ((by - ay) * left) / d]);
        left = 0;
      }
    }
    out.push(part);
    budget = 0;
  }
  return out;
}

function trace(ctx: CanvasRenderingContext2D, strokes: Stroke[]): void {
  ctx.beginPath();
  for (const s of strokes) {
    ctx.moveTo(s[0]![0], s[0]![1]);
    // Midpoint quadratics: a soft pen line through the points.
    for (let i = 1; i < s.length - 1; i++) {
      const [x, y] = s[i]!;
      const [nx, ny] = s[i + 1]!;
      ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    }
    const last = s[s.length - 1]!;
    ctx.lineTo(last[0], last[1]);
  }
}

/** Draws frame `frame` (1..GLYPH_FRAMES) of the sign `text` onto a clean 128px canvas. */
export function drawGlyph(ctx: CanvasRenderingContext2D, text: string, frame: number, font: string): void {
  const p = Math.min(1, frame / GLYPH_FRAMES);
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const strokes = glyphStrokes(text);
  if (strokes) {
    const seed = [...text].reduce((h, c) => h * 31 + c.charCodeAt(0), 7) % 97;
    const drawn = wobble(strokes, seed);
    const total = drawn.reduce((sum, s) => sum + Math.max(length(s), 6), 0);
    const part = upTo(drawn, total * p);
    trace(ctx, part);
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = RIM;
    ctx.stroke();
    trace(ctx, part);
    ctx.strokeStyle = INK;
    ctx.lineWidth = LINE;
    ctx.stroke();
    return;
  }
  // Written, not drawn: the letters appear left to right as a pen would write them.
  ctx.font = `400 ${text.length > 1 ? 74 : 92}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.min(SIZE, ctx.measureText(text).width + RIM * 2);
  ctx.save();
  ctx.beginPath();
  ctx.rect((SIZE - w) / 2, 0, w * p, SIZE);
  ctx.clip();
  ctx.lineWidth = RIM - 3;
  ctx.strokeStyle = PAPER;
  ctx.strokeText(text, 64, 70);
  ctx.fillStyle = INK;
  ctx.fillText(text, 64, 70);
  ctx.restore();
}
