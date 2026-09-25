import type { AssetStore } from '../../storage/AssetStore';

/** A standing lamp in pixels, 16×40: a warm shade on a thin pole. `.` is empty. */
const ROWS = [
  '................',
  '.....######.....',
  '....#aaaaaa#....',
  '....#aaaaaa#....',
  '...#aaaaaaaa#...',
  '...#abbbbbba#...',
  '..#abbbbbbbba#..',
  '..#abbbbbbbba#..',
  '.#abbbbbbbbbba#.',
  '.#abbbbbbbbbba#.',
  '.#cccccccccccc#.',
  '..############..',
  '.....ddddd......',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '.......e........',
  '......eee.......',
  '....#######.....',
  '...#fffffff#....',
  '...#########....',
  '................',
];

const COLORS: Record<string, string> = {
  '#': '#4a3b32',
  a: '#ffe7a8',
  b: '#ffd27a',
  c: '#f2b35c',
  d: '#fff6d8',
  e: '#6b5a4e',
  f: '#8a7566',
};

export const LAMP_SPRITE = { width: 16, height: ROWS.length } as const;

/** Draws the lamp and puts it in the asset store; null when the browser cannot encode it. */
export async function lampSprite(assets: AssetStore): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = LAMP_SPRITE.width;
  canvas.height = LAMP_SPRITE.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ROWS.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const color = COLORS[ch];
      if (!color) return;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    });
  });
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return null;
  const meta = await assets.importFile(blob, 'lamp.png', 'image');
  return meta.id;
}
