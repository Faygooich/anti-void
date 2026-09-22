import { describe, expect, it } from 'vitest';
import { checkObjectSheet, checkSheet } from './imageValidation';

describe('sprite sheet validation', () => {
  it('accepts one frame of the declared size', () => {
    expect(checkSheet(32, 32, 32, 32)).toEqual({ ok: true, width: 32, height: 32, frames: 1 });
  });
  it('accepts a horizontal sheet of whole frames', () => {
    expect(checkSheet(128, 32, 32, 32)).toMatchObject({ ok: true, frames: 4 });
  });
  it('rejects wrong heights and partial frames', () => {
    expect(checkSheet(128, 33, 32, 32)).toMatchObject({ ok: false, reason: 'wrongSize' });
    expect(checkSheet(100, 32, 32, 32)).toMatchObject({ ok: false, reason: 'wrongSize' });
  });
  it('limits the number of frames', () => {
    expect(checkSheet(32 * 40, 32, 32, 32)).toMatchObject({ ok: false, reason: 'tooManyFrames' });
  });
  it('splits object sheets into equal columns', () => {
    expect(checkObjectSheet(300, 100, 3)).toMatchObject({ ok: true, frames: 3 });
    expect(checkObjectSheet(301, 100, 3)).toMatchObject({ ok: false });
  });
});
