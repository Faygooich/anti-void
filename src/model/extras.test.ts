import { describe, expect, it } from 'vitest';
import { computeLayout, extraOffsetLimit } from '../game/character/layout';
import { characterAssetIds, createDefaultCharacter, defaultExtra } from './character';
import { characterSchema } from './schemas';

describe('own parts («Своя часть»)', () => {
  it('pass the character schema, and an old Матия without them still does', () => {
    const c = createDefaultCharacter('Шарфик');
    expect(characterSchema.safeParse(c).success).toBe(true);
    c.extras = [defaultExtra(c, 'Шарф')];
    const parsed = characterSchema.safeParse(c);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.extras?.[0]?.name).toBe('Шарф');
  });

  it('are at most four, with ids of their own kind', () => {
    const c = createDefaultCharacter('Много');
    c.extras = [1, 2, 3, 4, 5].map((n) => defaultExtra(c, `Часть ${n}`));
    expect(characterSchema.safeParse(c).success).toBe(false);
    c.extras = [{ ...defaultExtra(c, 'Голова'), id: 'head' }];
    expect(characterSchema.safeParse(c).success).toBe(false);
  });

  it('bring their pictures along (so the server never sweeps them away)', () => {
    const c = createDefaultCharacter('С картинкой');
    const x = defaultExtra(c, 'Крылья');
    x.sprite.assetId = 'a'.repeat(64);
    c.extras = [x];
    expect(characterAssetIds(c)).toContain('a'.repeat(64));
  });

  it('sit on the middle of the part they move with, moved by their offset', () => {
    const c = createDefaultCharacter('Место');
    const x = defaultExtra(c, 'Шарф');
    c.extras = [x];
    const torso = computeLayout(c).parts.torso;
    const at = computeLayout(c).extras[0]!;
    expect(at.place.x).toBeCloseTo((0.5 - torso.anchor.x) * torso.width);
    expect(at.place.y).toBeCloseTo((0.5 - torso.anchor.y) * torso.height);
    c.extras = [{ ...x, offset: { x: 20, y: 0 }, still: true }];
    const moved = computeLayout(c).extras[0]!;
    expect(moved.place.x - at.place.x).toBeCloseTo(20 / c.pixelsPerUnit);
    expect(moved.swing).toBe(0);
    // «С ограничениями»: no farther than the part it moves with is big; unlocked, as far as asked.
    c.extras = [{ ...x, offset: { x: 5000, y: 0 } }];
    const lim = extraOffsetLimit(c, c.extras[0]!).x;
    expect(computeLayout(c).extras[0]!.place.x - at.place.x).toBeCloseTo(lim / c.pixelsPerUnit);
    expect(computeLayout({ ...c, unlocked: true }).extras[0]!.place.x - at.place.x).toBeCloseTo(5000 / c.pixelsPerUnit);
  });
});
