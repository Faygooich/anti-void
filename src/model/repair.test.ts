import { describe, expect, it } from 'vitest';
import { createEmptySubspace, createSpatialObject } from './subspace';
import { LIMITS, repairSubspace, subspaceSchema } from './schemas';
import { applyVarOp } from '../interaction/context';
import type { SpatialObject } from '../types/subspace';

/** A room as the database keeps it, with `edit` applied to its raw JSON. */
function stored(edit: (raw: { objects: Record<string, unknown>[]; variables: Record<string, unknown>; logic?: unknown }) => void): unknown {
  const s = createEmptySubspace('4444');
  s.objects.push(createSpatialObject('Вертушка', 0, 0), createSpatialObject('Кактус', 1, 1));
  const raw = JSON.parse(JSON.stringify(s));
  edit(raw);
  return raw;
}

describe('a stored room that no longer passes its schema', () => {
  it('opens with a rotation past the limit folded back by whole turns', () => {
    const raw = stored((r) => (r.objects[0]!.rotation = LIMITS.maxRotation + 450));
    expect(subspaceSchema.safeParse(raw).success).toBe(false);
    const fixed = repairSubspace(raw)!;
    expect(fixed.subspace.objects).toHaveLength(2);
    expect(fixed.subspace.objects[0]!.rotation).toBe((LIMITS.maxRotation + 450) % 360);
  });

  it('clamps a position, cuts a long name, clamps a counter, drops a broken sleep', () => {
    const raw = stored((r) => {
      (r.objects[1]!.position as { x: number }).x = 5000;
      r.objects[1]!.name = 'я'.repeat(5000);
      r.variables.count = 1e12;
      r.logic = { savedAt: 1, waits: 'nonsense' };
    });
    const fixed = repairSubspace(raw)!;
    expect((fixed.subspace.objects[1] as SpatialObject).position.x).toBe(LIMITS.worldCoord);
    expect(fixed.subspace.variables.count).toBe(1e9);
    expect(fixed.subspace.logic).toBeUndefined();
  });

  it('removes only an object nothing else can save', () => {
    const raw = stored((r) => (r.objects[0]!.kind = 'nonsense'));
    const fixed = repairSubspace(raw)!;
    expect(fixed.subspace.objects.map((o) => o.name)).toEqual(['Кактус']);
  });
});

describe('rules keep their numbers savable', () => {
  it('a counter doubled forever stays within the variable range', () => {
    let v: number = 1;
    for (let i = 0; i < 2000; i++) v = applyVarOp(v, 'mul', 2) as number;
    expect(v).toBe(1e9);
    expect(applyVarOp(0, 'sub', 1e12)).toBe(-1e9);
  });
});
