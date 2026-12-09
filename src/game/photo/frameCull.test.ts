import { describe, expect, it } from 'vitest';
import { inFrame } from './frameCull';

const cam = { pos: { x: 0, y: 1.5, z: 5 }, target: { x: 0, y: 1.5, z: 0 }, fov: 60 };

describe('inFrame', () => {
  it('keeps what is ahead in the middle', () => expect(inFrame(cam, { x: 0, y: 1, z: 0 }, 0)).toBe(true));
  it('drops what is behind the lens', () => expect(inFrame(cam, { x: 0, y: 1, z: 10 }, 0.5)).toBe(false));
  it('drops what is far to the side', () => expect(inFrame(cam, { x: 20, y: 1, z: 0 }, 1)).toBe(false));
  it('keeps what reaches in with its size', () => expect(inFrame(cam, { x: 6.2, y: 1.5, z: 0 }, 3)).toBe(true));
});
