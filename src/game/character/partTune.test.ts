import { describe, expect, it } from 'vitest';
import { builtinProfile } from '../../model/profileParts';
import { animationProfileSchema } from '../../model/schemas';
import { setPartTune } from '../../editor/character/PartMotion';
import { hasBodyTune, mixTune } from './partTune';

describe('«Анимации» → «Части»', () => {
  it('mixes a part’s states as she moves, the air over the ground', () => {
    const tune = { walk: { amp: 2 }, jump: { tilt: 0.4 } };
    expect(mixTune(tune, { idle: 1, walk: 0, run: 0, jump: 0 })).toEqual({ amp: 1, tilt: 0, lag: 0, jitter: 0, speed: 1 });
    expect(mixTune(tune, { idle: 0.5, walk: 0.5, run: 0, jump: 0 }).amp).toBeCloseTo(1.5);
    const air = mixTune(tune, { idle: 0, walk: 1, run: 0, jump: 1 });
    expect(air.amp).toBeCloseTo(1);
    expect(air.tilt).toBeCloseTo(0.4);
  });

  it('keeps only what differs from untouched, and the temperament still parses', () => {
    const calm = builtinProfile('calm')!;
    const a = setPartTune(calm, 'tail', 'idle', 'amp', 1.8, 1);
    expect(a.bodyTune).toEqual({ tail: { idle: { amp: 1.8 } } });
    expect(hasBodyTune(a.bodyTune)).toBe(true);
    expect(animationProfileSchema.safeParse(a).success).toBe(true);
    const back = setPartTune(a, 'tail', 'idle', 'amp', 1, 1);
    expect(back.bodyTune).toBeUndefined();
    expect(hasBodyTune(back.bodyTune)).toBe(false);
    // Out of range is refused.
    expect(animationProfileSchema.safeParse(setPartTune(calm, 'head', 'run', 'speed', 5, 1)).success).toBe(false);
  });
});
