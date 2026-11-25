import { describe, expect, it } from 'vitest';
import { pngDimensions } from './losslessPng';

/** A PNG header that declares the given size (no pixels behind it). */
function header(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const v = new DataView(b.buffer);
  v.setUint32(8, 13);
  b.set([0x49, 0x48, 0x44, 0x52], 12);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return b;
}

describe('Security #15: a picture is measured before it is decoded', () => {
  it('reads the declared size from the header, so a "pixel bomb" is seen without opening it', () => {
    expect(pngDimensions(header(640, 480))).toEqual({ width: 640, height: 480 });
    expect(pngDimensions(header(60_000, 60_000))).toEqual({ width: 60_000, height: 60_000 });
    expect(pngDimensions(new Uint8Array(40))).toBeNull();
  });
});
