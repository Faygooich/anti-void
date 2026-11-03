import { decompressFrame, parseGIF, type ParsedFrame, type ParsedGif } from 'gifuct-js';

/** Frames beyond this are merged (their delays add up) so memory stays bounded. */
const MAX_FRAMES = 96;
/**
 * The kept frames of one GIF add up to at most this many pixels (8M: 32 MB of RGBA, and an atlas
 * of about the same size). A big picture keeps fewer frames; a small one keeps all up to MAX_FRAMES.
 * Without it a 480x380 GIF kept 96 frames, about 70 MB decoded and 250 MB with the atlas and texture.
 */
const MAX_FRAME_PIXELS = 8_000_000;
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

/** A picture block of a parsed GIF (gifuct-js doesn't export the type). */
type GifFrame = Parameters<typeof decompressFrame>[0];

/** True for GIF87a / GIF89a bytes. */
export function isGif(bytes: Uint8Array): boolean {
  return bytes.length > 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
}

/**
 * Decodes an animated GIF into whole frames. GIF frames are patches over the previous picture,
 * with a disposal rule each; this replays them exactly (pure JS, no DOM) so every frame can be
 * drawn on its own. Frames are decompressed one at a time and only the sampled ones are kept, so
 * a long GIF costs one patch plus the kept frames. Returns null for undecodable data or
 * single-frame GIFs. Blocks the thread it runs on: the game uses {@link decodeGifAsync}.
 */
export function decodeGif(bytes: Uint8Array): DecodedGif | null {
  let gif: ParsedGif;
  try {
    gif = parseGIF(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    return null;
  }
  const width = gif.lsd.width;
  const height = gif.lsd.height;
  const images = gif.frames.filter((f): f is GifFrame => 'image' in f && !!f.image);
  if (!width || !height || images.length < 2 || width * height > 4096 * 4096) return null;

  const canvas = new Uint8ClampedArray(width * height * 4);
  const frames: Uint8ClampedArray[] = [];
  const delays: number[] = [];
  const keep = Math.max(2, Math.min(MAX_FRAMES, Math.floor(MAX_FRAME_PIXELS / (width * height))));
  const step = Math.ceil(images.length / keep);

  for (let i = 0; i < images.length; i++) {
    let f: ParsedFrame;
    try {
      f = decompressFrame(images[i]!, gif.gct, true);
    } catch {
      return null;
    }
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
  }
  return { width, height, frames, delays };
}

/** A request to the decoding worker and its answer (frames come back transferred). */
export interface GifDecodeRequest {
  id: number;
  bytes: Uint8Array;
}
export interface GifDecodeResponse {
  id: number;
  gif: DecodedGif | null;
}

let worker: Worker | null | undefined;
let nextId = 1;
const waiting = new Map<number, { bytes: Uint8Array; resolve(gif: DecodedGif | null): void }>();

/** The shared decoding worker, or null where there is none (tests, old browsers, a failed start). */
function decoder(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (typeof Worker === 'undefined') return null;
  try {
    const w = new Worker(new URL('./gifDecode.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<GifDecodeResponse>) => {
      const job = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      job?.resolve(e.data.gif);
    };
    // A broken worker: finish what it held on this thread and never use it again.
    w.onerror = () => {
      worker = null;
      w.terminate();
      const jobs = [...waiting.values()];
      waiting.clear();
      for (const job of jobs) job.resolve(decodeGif(job.bytes));
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

/**
 * {@link decodeGif} off the main thread, so a long GIF doesn't freeze the page; falls back to the
 * main thread where workers are unavailable. The same result either way.
 */
export function decodeGifAsync(bytes: Uint8Array): Promise<DecodedGif | null> {
  const w = decoder();
  if (!w) return Promise.resolve(decodeGif(bytes));
  return new Promise((resolve) => {
    const id = nextId++;
    // Copied, not transferred: the fallback may still need the bytes.
    waiting.set(id, { bytes, resolve });
    w.postMessage({ id, bytes } satisfies GifDecodeRequest);
  });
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
