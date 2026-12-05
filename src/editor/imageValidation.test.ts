import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { frameRect, setFrameUV, sheetSize } from '../game/rendering/sprite';
import { checkObjectSheet, checkSheet } from './imageValidation';
import { MAX_SHEET_FRAMES } from '../config/character';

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
    expect(checkSheet(32 * (MAX_SHEET_FRAMES + 1), 32, 32, 32)).toMatchObject({ ok: false, reason: 'tooManyFrames' });
    expect(checkSheet(32 * MAX_SHEET_FRAMES, 32, 32, 32)).toMatchObject({ ok: true, frames: MAX_SHEET_FRAMES });
  });
  it('splits object sheets into equal columns', () => {
    expect(checkObjectSheet(300, 100, 3)).toMatchObject({ ok: true, frames: 3 });
    expect(checkObjectSheet(301, 100, 3)).toMatchObject({ ok: false });
  });
});

describe('vertical sprite sheets', () => {
  it('accept a column of whole frames and reject a row', () => {
    expect(checkSheet(32, 128, 32, 32, true)).toMatchObject({ ok: true, frames: 4 });
    expect(checkSheet(128, 32, 32, 32, true)).toMatchObject({ ok: false, reason: 'wrongSize' });
    expect(checkSheet(32, 100, 32, 32, true)).toMatchObject({ ok: false, reason: 'wrongSize' });
  });
  it('split objects by height', () => {
    expect(checkObjectSheet(50, 120, 3, true)).toMatchObject({ ok: true });
    expect(checkObjectSheet(50, 100, 3, true)).toMatchObject({ ok: false, reason: 'wrongSize' });
  });
  it('find each frame in the image, top one first', () => {
    expect(frameRect(true, 1, 4, 32, 128)).toEqual({ x: 0, y: 32, w: 32, h: 32 });
    expect(frameRect(false, 1, 4, 128, 32)).toEqual({ x: 32, y: 0, w: 32, h: 32 });
    expect(frameRect(true, 5, 4, 32, 128)).toEqual({ x: 0, y: 32, w: 32, h: 32 });
    expect(sheetSize({ frameWidth: 32, frameHeight: 16, vertical: true }, 3)).toEqual({ w: 32, h: 48 });
  });
  it('map the first frame of a column to the top of the texture', () => {
    const geo = new THREE.PlaneGeometry(1, 1);
    setFrameUV(geo, 0, 4, false, true);
    const uv = geo.attributes.uv!;
    expect([uv.getY(0), uv.getY(2)]).toEqual([1, 0.75]);
    expect([uv.getX(0), uv.getX(1)]).toEqual([0, 1]);
  });
});
