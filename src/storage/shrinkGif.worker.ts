/**
 * Brings a GIF under the size limit: drops frames evenly first (their delays add up, so it plays
 * at the same speed, only with a lower framerate), then takes colours away, then makes it smaller.
 */
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { MAX_GIF_BYTES } from '../config/character';
import { decodeGif, type DecodedGif } from '../game/rendering/gif';

interface Attempt {
  /** Every n-th frame stays. */
  step: number;
  colours: number;
  scale: number;
}

const ATTEMPTS: Attempt[] = [
  { step: 1, colours: 256, scale: 1 },
  { step: 2, colours: 256, scale: 1 },
  { step: 3, colours: 256, scale: 1 },
  { step: 3, colours: 128, scale: 1 },
  { step: 3, colours: 128, scale: 0.75 },
  { step: 4, colours: 64, scale: 0.75 },
  { step: 4, colours: 64, scale: 0.5 },
];

function resample(frame: Uint8ClampedArray, w: number, h: number, W: number, H: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = Math.floor((y * h) / H);
    for (let x = 0; x < W; x++) {
      const from = (sy * w + Math.floor((x * w) / W)) * 4;
      const to = (y * W + x) * 4;
      for (let c = 0; c < 4; c++) out[to + c] = frame[from + c]!;
    }
  }
  return out;
}

function encode(gif: DecodedGif, { step, colours, scale }: Attempt): Uint8Array {
  const W = Math.max(1, Math.round(gif.width * scale));
  const H = Math.max(1, Math.round(gif.height * scale));
  const out = GIFEncoder();
  for (let i = 0; i < gif.frames.length; i += step) {
    const delay = gif.delays.slice(i, i + step).reduce((s, d) => s + d, 0);
    const rgba = scale === 1 ? gif.frames[i]! : resample(gif.frames[i]!, gif.width, gif.height, W, H);
    const palette = quantize(rgba, colours, { format: 'rgba4444', oneBitAlpha: true, clearAlpha: true, clearAlphaThreshold: 127 });
    const transparentIndex = palette.findIndex((p) => p[3] === 0);
    out.writeFrame(applyPalette(rgba, palette, 'rgba4444'), W, H, {
      palette,
      delay,
      dispose: 2,
      ...(transparentIndex >= 0 ? { transparent: true, transparentIndex } : {}),
    });
  }
  out.finish();
  return out.bytes();
}

function shrink(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const gif = decodeGif(bytes);
  if (!gif) return null;
  for (const attempt of ATTEMPTS) {
    const result = encode(gif, attempt);
    if (result.length <= MAX_GIF_BYTES) return new Uint8Array(result);
  }
  return null;
}

self.onmessage = (e: MessageEvent<Uint8Array>) => {
  try {
    postMessage(shrink(e.data));
  } catch {
    postMessage(null);
  }
};
