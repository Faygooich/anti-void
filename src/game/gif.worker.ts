import { applyPalette, GIFEncoder, quantize, type Encoder } from 'gifenc';

/** Messages from the recorder: begin a GIF, add a frame (RGBA pixels, taken `at` ms in), finish at `at` ms. */
export type GifWorkerIn = { type: 'start'; width: number; height: number } | { type: 'frame'; data: ArrayBuffer; at: number } | { type: 'finish'; at: number };

/** GIF delays count in hundredths; browsers stretch anything under 20 ms. */
const MIN_DELAY_MS = 20;

/**
 * Encodes a GIF off the main thread, frame by frame, so recording keeps only the finished bytes
 * in memory and the game doesn't stutter. Each frame gets its own 256-colour palette and lasts
 * until the next one was taken, so a device that drops frames still plays back in real time.
 */
let gif: Encoder | null = null;
let width = 0;
let height = 0;
/** The last frame waits for the next one to know how long it lasts. */
let pending: { rgba: Uint8ClampedArray; at: number } | null = null;

const post = (bytes: Uint8Array) => (self as unknown as Worker).postMessage(bytes, [bytes.buffer]);

function flush(until: number): void {
  if (!gif || !pending) return;
  const palette = quantize(pending.rgba, 256);
  const delay = Math.max(MIN_DELAY_MS, Math.round((until - pending.at) / 10) * 10);
  gif.writeFrame(applyPalette(pending.rgba, palette), width, height, { palette, delay });
  pending = null;
}

self.onmessage = (e: MessageEvent<GifWorkerIn>) => {
  const m = e.data;
  if (m.type === 'start') {
    gif = GIFEncoder();
    pending = null;
    ({ width, height } = m);
  } else if (m.type === 'frame' && gif) {
    flush(m.at);
    pending = { rgba: new Uint8ClampedArray(m.data), at: m.at };
  } else if (m.type === 'finish' && gif) {
    flush(m.at);
    gif.finish();
    post(gif.bytes());
    gif = null;
  }
};
