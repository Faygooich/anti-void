import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../../model/character';
import { BODY_PART_IDS } from '../../types/character';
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
