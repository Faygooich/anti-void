import { describe, expect, it } from 'vitest';
import { blockedBy, freeSpot, MASK_N, PHONE_TOP, phoneAbs, phoneLayout, phoneZoned, shapesOverlap, type WallArea } from './supportWall';

/** A mask with the cells drawn where `on` says (u, v: the cell's middle in sticker sides from the middle). */
function maskOf(on: (u: number, v: number) => boolean): string {
  let hex = '';
  for (let i = 0; i < MASK_N * MASK_N; i += 4) {
    let d = 0;
    for (let b = 0; b < 4; b++) d = (d << 1) | (on((((i + b) % MASK_N) + 0.5) / MASK_N - 0.5, (Math.floor((i + b) / MASK_N) + 0.5) / MASK_N - 0.5) ? 1 : 0);
    hex += d.toString(16);
  }
  return hex;
}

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

  it('counts only what is drawn: see-through corners may lie on each other, drawings never', () => {
    // A round drawing half the square wide, in its middle.
    const dot = maskOf((u, v) => Math.hypot(u, v) < 0.25);
    const a = { x: -400, y: 300, rot: 0, scale: 1, mask: dot };
    // 90 px apart the squares (150 px) overlap, the dots (75 px) do not.
    expect(shapesOverlap(a, { ...a, x: -310 }, 150)).toBe(false);
    expect(blockedBy({ ...a, x: -310 }, { ...area, others: [a] })).toBeNull();
    // 60 px apart the dots do.
    expect(shapesOverlap(a, { ...a, x: -340 }, 150)).toBe(true);
    // Whole squares (paper, or not known) as before: 90 px apart is too close.
    expect(shapesOverlap({ ...a, mask: null }, { ...a, x: -310, mask: null }, 150)).toBe(true);
    // Turned, a long stroke reaches where the square did not.
    const bar = maskOf((_u, v) => Math.abs(v) < 0.06);
    expect(shapesOverlap({ x: 0, y: 0, rot: 0, scale: 1, mask: bar }, { x: 0, y: 40, rot: 0, scale: 1, mask: bar }, 150)).toBe(false);
    expect(shapesOverlap({ x: 0, y: 0, rot: 40, scale: 1, mask: bar }, { x: 0, y: 40, rot: 0, scale: 1, mask: bar }, 150)).toBe(true);
    // The receipt and the edge go by the drawing too: a dot right by the receipt's side is fine.
    expect(blockedBy({ x: 234 + 14 + 44, y: 300, rot: 0, scale: 1, mask: dot }, area)).toBeNull();
    expect(blockedBy({ x: 234 + 14 + 44, y: 300, rot: 0, scale: 1 }, area)).toBe('receipt');
  });

  it('finds a free spot closer when the drawing is small', () => {
    const dot = maskOf((u, v) => Math.hypot(u, v) < 0.2);
    const square = freeSpot({ ...area, others: [] });
    const small = freeSpot({ ...area, others: [] }, 1, -4, dot);
    expect(Math.abs(small.x)).toBeLessThan(Math.abs(square.x));
    expect(blockedBy(small, { ...area, others: [] })).toBeNull();
  });

  it('keeps a phone spot below the receipt with the receipt, whatever its height', () => {
    const p = phoneZoned({ x: 10, y: PHONE_TOP + 700 + 60, rot: 0, scale: 1 }, 700);
    expect(p).toMatchObject({ zone: 'bottom', y: 60 });
    expect(phoneAbs(p, 900).y).toBe(PHONE_TOP + 900 + 60);
    expect(phoneZoned({ x: 0, y: 50, rot: 0, scale: 1 }, 700).zone).toBe('top');
  });
});