import { describe, expect, it } from 'vitest';
import { blockedBy, freeSpot, PHONE_TOP, phoneAbs, phoneLayout, phoneZoned, type WallArea } from './supportWall';

const area: WallArea = { receipt: { w: 468, top: 64, h: 780 }, wallW: 1366, others: [{ x: 420, y: 150, scale: 1 }] };

describe('support wall places', () => {
  it('keeps stickers off the receipt, off each other and inside the wall', () => {
    expect(blockedBy({ x: 0, y: 300, rot: 0, scale: 1 }, area)).toBe('receipt');
    expect(blockedBy({ x: 260, y: 300, rot: 0, scale: 1 }, area)).toBe('receipt');
    expect(blockedBy({ x: 440, y: 170, rot: 0, scale: 1 }, area)).toBe('sticker');
    expect(blockedBy({ x: 660, y: 400, rot: 0, scale: 1 }, area)).toBe('edge');
    expect(blockedBy({ x: -420, y: 400, rot: 0, scale: 1 }, area)).toBeNull();
    // Below the receipt the middle of the wall is free.
    expect(blockedBy({ x: 0, y: 64 + 780 + 100, rot: 0, scale: 1 }, area)).toBeNull();
  });

  it('finds a free spot beside the receipt, and below everything when the sides are full', () => {
    const s = freeSpot(area);
    expect(blockedBy(s, area)).toBeNull();
    const narrow: WallArea = { ...area, wallW: 500 };
    const below = freeSpot(narrow);
    expect(below.y).toBeGreaterThan(64 + 780);
  });

  it('lays out a phone: one row above the receipt, the rest below it, none on each other', () => {
    const { spots, area: pa } = phoneLayout(Array.from({ length: 9 }, () => ({})), 700);
    const above = spots.filter((s) => s.y < PHONE_TOP);
    expect(above.length).toBeGreaterThanOrEqual(3);
    expect(above.length).toBeLessThanOrEqual(4);
    for (const s of spots.filter((s) => s.y >= PHONE_TOP)) expect(s.y).toBeGreaterThan(PHONE_TOP + 700);
    spots.forEach((s, i) => expect(blockedBy(s, { ...pa, others: spots.filter((_, j) => j !== i) })).toBeNull());
  });

  it('keeps a phone spot below the receipt with the receipt, whatever its height', () => {
    const p = phoneZoned({ x: 10, y: PHONE_TOP + 700 + 60, rot: 0, scale: 1 }, 700);
    expect(p).toMatchObject({ zone: 'bottom', y: 60 });
    expect(phoneAbs(p, 900).y).toBe(PHONE_TOP + 900 + 60);
    expect(phoneZoned({ x: 0, y: 50, rot: 0, scale: 1 }, 700).zone).toBe('top');
  });
});