import { applyPalette, GIFEncoder, quantize } from 'gifenc';

/** GIF delays count in hundredths of a second; browsers stretch anything under 20 ms. */
const MIN_DELAY_MS = 20;

/** The speed a drawing's frames play at, frames per second. */
export const FPS_RANGE = { min: 1, max: 30, start: 8 } as const;

/** How long one frame lasts at `fps`, ms, as a GIF can say it (whole hundredths, at least 20 ms). */
export function gifDelay(fps: number): number {
  return Math.max(MIN_DELAY_MS, Math.round(1000 / Math.max(1, fps) / 10) * 10);
}

/** Where frame `i` lies in a sheet of frames `w` × `h` side by side (or top to bottom). */
export function sheetCell(i: number, w: number, h: number, vertical: boolean): { x: number; y: number } {
  return vertical ? { x: 0, y: i * h } : { x: i * w, y: 0 };
}

/** The size of a sheet of `n` frames `w` × `h`. */
export function sheetOf(n: number, w: number, h: number, vertical: boolean): { w: number; h: number } {
  return vertical ? { w, h: h * n } : { w: w * n, h };
}

/** `c` enlarged `k` times by whole pixels (crisp); `c` itself when k is 1. */
export function upscaled(c: HTMLCanvasElement, k: number): HTMLCanvasElement {
  if (k <= 1) return c;
  const out = document.createElement('canvas');
  out.width = c.width * k;
  out.height = c.height * k;
  const g = out.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(c, 0, 0, out.width, out.height);
  return out;
}

/** The frames in one strip, as the game's sheets are: a PNG. */
export function packSheet(frames: readonly HTMLCanvasElement[], vertical: boolean): Promise<Blob | null> {
  const first = frames[0]!;
  const size = sheetOf(frames.length, first.width, first.height, vertical);
  const out = document.createElement('canvas');
  out.width = size.w;
  out.height = size.h;
  const g = out.getContext('2d')!;
  frames.forEach((f, i) => {
    const at = sheetCell(i, first.width, first.height, vertical);
    g.drawImage(f, at.x, at.y);
  });
  return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
}

/**
 * The frames as a looping GIF at `fps`. One palette for all the frames (so a colour doesn't
 * flicker from frame to frame), see-through where a pixel is less than half solid: a GIF has no
 * half-see-through pixels.
 */
export function encodeGif(frames: readonly HTMLCanvasElement[], fps: number): Blob {
  const w = frames[0]!.width;
  const h = frames[0]!.height;
  const pixels = frames.map((f) => f.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data);
  // The palette from every frame together.
  const all = new Uint8ClampedArray(w * h * 4 * pixels.length);
  pixels.forEach((p, i) => all.set(p, i * w * h * 4));
  const palette = quantize(all, 256, { format: 'rgba4444', oneBitAlpha: true, clearAlpha: true, clearAlphaThreshold: 128 });
  const clear = palette.findIndex((c) => c[3] === 0);
  const gif = GIFEncoder();
  const delay = gifDelay(fps);
  pixels.forEach((p, i) => {
    const index = applyPalette(p, palette, 'rgba4444');
    gif.writeFrame(index, w, h, {
      palette: i === 0 ? palette : undefined,
      delay,
      repeat: 0,
      transparent: clear >= 0,
      transparentIndex: Math.max(0, clear),
      // Each frame stands alone: the one before is wiped, not shown through.
      dispose: 2,
    });
  });
  gif.finish();
  return new Blob([gif.bytes() as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
}
