/**
 * The default face of a Blinkie: an 88×31 button in the spirit of the ones old personal sites
 * traded — bevelled frame, loud gradient, scanlines, a sparkle and the @id in a tiny pixel font.
 * Painted at native size; the texture is sampled with nearest filtering, so every pixel stays sharp.
 */

export const BLINKIE_W = 88;
export const BLINKIE_H = 31;

/** 3×5 pixel font (the @ is 4 wide). Lowercase handles are drawn in capitals, as blinkies were. */
const GLYPHS: Record<string, string[]> = {
  a: ['010', '101', '111', '101', '101'],
  b: ['110', '101', '110', '101', '110'],
  c: ['011', '100', '100', '100', '011'],
  d: ['110', '101', '101', '101', '110'],
  e: ['111', '100', '110', '100', '111'],
  f: ['111', '100', '110', '100', '100'],
  g: ['011', '100', '101', '101', '011'],
  h: ['101', '101', '111', '101', '101'],
  i: ['111', '010', '010', '010', '111'],
  j: ['001', '001', '001', '101', '010'],
  k: ['101', '101', '110', '101', '101'],
  l: ['100', '100', '100', '100', '111'],
  m: ['101', '111', '111', '101', '101'],
  n: ['110', '101', '101', '101', '101'],
  o: ['010', '101', '101', '101', '010'],
  p: ['110', '101', '110', '100', '100'],
  q: ['010', '101', '101', '110', '011'],
  r: ['110', '101', '110', '101', '101'],
  s: ['011', '100', '010', '001', '110'],
  t: ['111', '010', '010', '010', '010'],
  u: ['101', '101', '101', '101', '111'],
  v: ['101', '101', '101', '101', '010'],
  w: ['101', '101', '111', '111', '101'],
  x: ['101', '101', '010', '101', '101'],
  y: ['101', '101', '010', '010', '010'],
  z: ['111', '001', '010', '100', '111'],
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['110', '001', '010', '100', '111'],
  '3': ['110', '001', '010', '001', '110'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '110', '001', '110'],
  '6': ['011', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '110'],
  _: ['000', '000', '000', '000', '111'],
  '?': ['110', '001', '010', '000', '010'],
  ' ': ['0', '0', '0', '0', '0'],
  '@': ['0110', '1001', '1011', '1000', '0111'],
};

const SPARKLE = ['...#...', '...#...', '..#*#..', '###*###', '..#*#..', '...#...', '...#...'];

/** Where the text may go: right of the sparkle, inside the frame. */
const TEXT_X0 = 13;
const TEXT_X1 = BLINKIE_W - 3;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function textWidth(text: string, scale: number): number {
  let w = 0;
  for (const ch of text) w += ((GLYPHS[ch] ?? GLYPHS['?']!)[0]!.length + 1) * scale;
  return Math.max(0, w - scale);
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, scale: number, color: string): void {
  ctx.fillStyle = color;
  let cx = x;
  for (const ch of text) {
    const g = GLYPHS[ch] ?? GLYPHS['?']!;
    g.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) if (row[rx] === '1') ctx.fillRect(cx + rx * scale, y + ry * scale, scale, scale);
    });
    cx += (g[0]!.length + 1) * scale;
  }
}

/** Text with the hard 1px drop shadow every blinkie had. */
function shadowed(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, scale: number): void {
  drawText(ctx, text, x + 1, y + 1, scale, 'rgba(0,0,0,0.55)');
  drawText(ctx, text, x, y, scale, '#ffffff');
}

/** Splits "@long_handle" into lines that fit `width` at 1× (breaking after `_` when it can). */
function wrap(text: string, width: number): string[] {
  if (textWidth(text, 1) <= width) return [text];
  let cut = text.length;
  while (cut > 1 && textWidth(text.slice(0, cut), 1) > width) cut--;
  const soft = text.lastIndexOf('_', cut - 1);
  if (soft > cut / 2) cut = soft + 1;
  return [text.slice(0, cut), text.slice(cut)];
}

export function paintBlinkie(handle: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = BLINKIE_W;
  canvas.height = BLINKIE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const W = BLINKIE_W;
  const H = BLINKIE_H;
  const hue = handle ? hash(handle) % 360 : 250;
  const sat = handle ? 72 : 12;

  // Loud vertical gradient, then every other row a touch darker (the CRT look).
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, `hsl(${hue} ${sat}% 62%)`);
  bg.addColorStop(1, `hsl(${(hue + 40) % 360} ${sat}% 34%)`);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let y = 1; y < H; y += 2) ctx.fillRect(0, y, W, 1);

  // Bevelled frame: dark outline, light top-left, shadowed bottom-right.
  ctx.fillStyle = '#1b1530';
  ctx.fillRect(0, 0, W, 1);
  ctx.fillRect(0, H - 1, W, 1);
  ctx.fillRect(0, 0, 1, H);
  ctx.fillRect(W - 1, 0, 1, H);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillRect(1, 1, W - 2, 1);
  ctx.fillRect(1, 1, 1, H - 2);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(1, H - 2, W - 2, 1);
  ctx.fillRect(W - 2, 1, 1, H - 2);

  // The sparkle on the left.
  const sy = Math.floor((H - SPARKLE.length) / 2);
  SPARKLE.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      const c = row[rx];
      if (c === '.') continue;
      ctx.fillStyle = c === '*' ? `hsl(${(hue + 180) % 360} 95% 70%)` : '#ffffff';
      ctx.fillRect(4 + rx, sy + ry, 1, 1);
    }
  });

  const text = handle ? `@${handle}` : '@ ? ? ?';
  const room = TEXT_X1 - TEXT_X0;
  // Short @ids get the big 2× letters; long ones go small, on two lines if they must.
  if (textWidth(text, 2) <= room) {
    const w = textWidth(text, 2);
    shadowed(ctx, text, TEXT_X0 + Math.floor((room - w) / 2), Math.floor((H - 10) / 2), 2);
  } else {
    const lines = wrap(text, room);
    const top = Math.floor((H - (lines.length * 5 + (lines.length - 1) * 3)) / 2);
    lines.forEach((line, i) => {
      const w = textWidth(line, 1);
      shadowed(ctx, line, TEXT_X0 + Math.floor((room - w) / 2), top + i * 8, 1);
    });
  }
  return canvas;
}
