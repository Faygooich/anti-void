/*
 * The tutorial guide's travel (src/tutorial/guide/guidePoses.ts): Церетэл vanishes into a point and
 * comes out of one, the cap falling onto his head.
 *
 *   npm run anim -- seq --profile cereteel --script tools/anim-lab/examples/guide-poof.ts
 */
import type { PoseOverlay } from '../src/types';
import * as GP from '../../../src/tutorial/guide/guidePoses';
import { APPEAR, ENTRANCE, SHOO, VANISH } from '../../../src/tutorial/guide/guidePoses';

// ENTRANCE=1 plays the spotlight entrance instead of the travel.
const IN = process.env.ENTRANCE ? ENTRANCE : APPEAR;

export const steps = process.env.ENTRANCE ? 'stand 6.5' : 'stand 3.2';

// The overlay's clock includes a 1.5 s unrecorded pre-roll: the clip starts at 0.5 s of the picture.
const START = 1.5 + 0.5;
const GONE = 0.5;
let t = 0;

export const overlay: PoseOverlay = (pose, dt, ctx) => {
  t += dt;
  const named = process.env.CLIP ? (GP as unknown as Record<string, typeof SHOO>)[process.env.CLIP] : null;
  if (named) {
    if (t > START && t < START + named.seconds) named.apply(pose, t - START, ctx.F, ctx.rig);
    return;
  }
  if (process.env.SHOO) {
    if (t > START && t < START + SHOO.seconds) SHOO.apply(pose, t - START, ctx.F, ctx.rig);
    return;
  }
  const a = t - START;
  if (a < 0) return;
  if (a < VANISH.seconds + GONE) VANISH.apply(pose, Math.min(a, VANISH.seconds), ctx.F, ctx.rig);
  else if (a < VANISH.seconds + GONE + IN.seconds) IN.apply(pose, a - VANISH.seconds - GONE, ctx.F, ctx.rig);
};

/** With his cap on (the test Матия has none by default). */
export function character(c: { parts: Record<string, { enabled: boolean } | undefined> }): void {
  if (c.parts.hat) c.parts.hat.enabled = true;
}
