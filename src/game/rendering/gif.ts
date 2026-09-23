import { decompressFrames, parseGIF } from 'gifuct-js';

/** Frames beyond this are merged (their delays add up) so memory stays bounded. */
const MAX_FRAMES = 96;
/** Browsers treat tiny GIF delays as 100 ms; so do we, or 0-delay GIFs would spin. */
const MIN_DELAY_MS = 20;

export interface DecodedGif {
  width: number;
  height: number;
  /** Full-size RGBA frames, already composited (disposal applied). */
  frames: Uint8ClampedArray[];
  /** Per-frame display time, ms. */
  delays: number[];
}

/** True for GIF87a / GIF89a bytes. */
export function isGif(bytes: Uint8Array): boolean {
  return bytes.length > 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
}

/**
 * Decodes an animated GIF into whole frames. GIF frames are patches over the previous picture,
 * with a disposal rule each; this replays them exactly (pure JS, no DOM) so every frame can be
 * drawn on its own. Returns null for undecodable data or single-frame GIFs.
 */
export function decodeGif(bytes: Uint8Array): DecodedGif | null {
  let raw;
  try {
    const gif = parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    raw = { gif, frames: decompressFrames(gif, true) };
  } catch {
    return null;
  }
  const width = raw.gif.lsd.width;
  const height = raw.gif.lsd.height;
  if (!width || !height || raw.frames.length < 2 || width * height > 4096 * 4096) return null;

  const canvas = new Uint8ClampedArray(width * height * 4);
  const frames: Uint8ClampedArray[] = [];
  const delays: number[] = [];
  const step = Math.ceil(raw.frames.length / MAX_FRAMES);

  raw.frames.forEach((f, i) => {
    const { left, top, width: fw, height: fh } = f.dims;
    const previous = f.disposalType === 3 ? canvas.slice() : null;
    // GIF transparency is binary: transparent patch pixels keep what is underneath.
    for (let y = 0; y < fh; y++) {
      const cy = top + y;
      if (cy < 0 || cy >= height) continue;
      for (let x = 0; x < fw; x++) {
        const cx = left + x;
        if (cx < 0 || cx >= width) continue;
        const s = (y * fw + x) * 4;
        if (f.patch[s + 3] === 0) continue;
        const d = (cy * width + cx) * 4;
        canvas[d] = f.patch[s]!;
        canvas[d + 1] = f.patch[s + 1]!;
        canvas[d + 2] = f.patch[s + 2]!;
        canvas[d + 3] = 255;
      }
    }
    const delay = Math.max(MIN_DELAY_MS, f.delay || 100);
    if (i % step === 0) {
      frames.push(canvas.slice());
      delays.push(delay);
    } else {
      delays[delays.length - 1]! += delay;
    }
    if (f.disposalType === 2) {
      for (let y = Math.max(0, top); y < Math.min(height, top + fh); y++) canvas.fill(0, (y * width + Math.max(0, left)) * 4, (y * width + Math.min(width, left + fw)) * 4);
    } else if (previous) {
      canvas.set(previous);
    }
  });
  return { width, height, frames, delays };
}

/** Which frame shows at time `t` (seconds) for a looping animation with these delays. */
export function frameAt(delays: readonly number[], t: number): number {
  const total = delays.reduce((a, b) => a + b, 0);
  if (total <= 0) return 0;
  let ms = ((t * 1000) % total + total) % total;
  for (let i = 0; i < delays.length; i++) {
    ms -= delays[i]!;
    if (ms < 0) return i;
  }
  return delays.length - 1;
}
