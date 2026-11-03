import { describe, expect, it } from 'vitest';
import { decodeGif } from './gif';

/** A GIF of `frames` one-pixel pictures on a `w`x`h` screen (the smallest valid frames: only the screen size is big). */
function gif(w: number, h: number, frames: number): Uint8Array {
  const out: number[] = [...'GIF89a'].map((c) => c.charCodeAt(0));
  out.push(w & 255, w >> 8, h & 255, h >> 8, 0x80, 0, 0, 0, 0, 0, 255, 255, 255);
  for (let i = 0; i < frames; i++) {
    out.push(0x21, 0xf9, 4, 0, 10, 0, 0, 0); // 100 ms
    out.push(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0);
    out.push(2, 2, 0x44, 0x01, 0);
  }
  out.push(0x3b);
  return new Uint8Array(out);
}

describe('decodeGif frame budget', () => {
  it('keeps the frames of a small picture', () => {
    const d = decodeGif(gif(32, 32, 40))!;
    expect(d.frames).toHaveLength(40);
    expect(d.delays.reduce((a, b) => a + b, 0)).toBe(4000);
  });

  it('keeps fewer frames of a big picture, and loses no time', () => {
    const d = decodeGif(gif(1000, 1000, 120))!; // 1M px a frame: 8 fit in the budget
    expect(d.frames.length).toBeLessThanOrEqual(8);
    expect(d.frames.length).toBeGreaterThanOrEqual(2);
    expect(d.delays.reduce((a, b) => a + b, 0)).toBe(12000);
    expect(d.frames.length * 1000 * 1000).toBeLessThanOrEqual(8_000_000);
  });
});
