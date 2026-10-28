import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../../model/character';
import { BODY_PART_IDS } from '../../types/character';
import { BONE_ORDER, SKELETON } from '../../model/skeleton';
import { computeLayout } from './layout';

describe('hidden body parts', () => {
  it('keeps every bone in place when a part is switched off', () => {
    const c = createDefaultCharacter('t');
    const before = computeLayout(c);
    for (const id of BODY_PART_IDS) {
      const off = { ...c, parts: { ...c.parts, [id]: { ...c.parts[id], enabled: false } } };
      const after = computeLayout(off);
      expect(after.parts[id].visible).toBe(false);
      for (const other of BODY_PART_IDS) {
        if (other === id) continue;
        expect(after.parts[other].joint).toEqual(before.parts[other].joint);
        expect(after.parts[other].visible).toBe(c.parts[other].enabled);
      }
    }
  });

  it('still has a finite height with torso and head both off', () => {
    const c = createDefaultCharacter('t');
    const off = { ...c, parts: { ...c.parts, torso: { ...c.parts.torso, enabled: false }, head: { ...c.parts.head, enabled: false } } };
    expect(Number.isFinite(computeLayout(off).totalHeight)).toBe(true);
  });
});

describe('pivot', () => {
  /** Bottom-left corner of every picture, from the feet. */
  const pictures = (c: ReturnType<typeof createDefaultCharacter>) => {
    const l = computeLayout(c);
    const at = {} as Record<string, { x: number; y: number }>;
    for (const id of BONE_ORDER) {
      const parent = SKELETON[id].parent;
      const j = l.parts[id].joint;
      at[id] = parent === 'root' ? { x: j.x, y: l.hipY } : { x: at[parent]!.x + j.x, y: at[parent]!.y + j.y };
    }
    return Object.fromEntries(BONE_ORDER.map((id) => [id, { x: at[id]!.x - l.parts[id].anchor.x * l.parts[id].width, y: at[id]!.y - l.parts[id].anchor.y * l.parts[id].height, joint: at[id]! }]));
  };

  it('moves the turning point but leaves every picture in place', () => {
    const c = createDefaultCharacter('t');
    const before = pictures(c);
    const moved = { ...c, parts: { ...c.parts, torso: { ...c.parts.torso, pivot: { x: 0.3, y: 0.2 } }, leftArm: { ...c.parts.leftArm, pivot: { x: 0.5, y: 0.6 } }, head: { ...c.parts.head, pivot: { x: 0.1, y: 0.9 } } } };
    const after = pictures(moved);
    for (const id of BONE_ORDER) {
      expect(after[id]!.x).toBeCloseTo(before[id]!.x, 9);
      expect(after[id]!.y).toBeCloseTo(before[id]!.y, 9);
    }
    expect(after.leftArm!.joint.y).not.toBeCloseTo(before.leftArm!.joint.y, 3);
    // The mirrored right arm turns around the mirrored point.
    expect(after.rightArm!.joint.y).toBeCloseTo(after.leftArm!.joint.y, 9);
  });
});
