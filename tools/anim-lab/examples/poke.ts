/*
 * An example --script: a pose layer like the home screen's (HomeMatiaController.overlay) — the
 * Матия looks up at a "cursor" and gets poked in the head at 1 s, springing back.
 *
 *   npm run anim -- seq "stand 3" --script tools/anim-lab/examples/poke.ts
 */
import type { PoseOverlay } from '../src/types';
import { Spring } from '../../../src/ui/motion/spring';

export const steps = 'stand 0.5, emote countdown, stand 1';

const kick = new Spring(0, { stiffness: 170, damping: 7 });
let t = 0;
let poked = false;

export const overlay: PoseOverlay = (pose, dt, ctx) => {
  t += dt;
  if (!poked && t > 2.5) {
    poked = true;
    kick.impulse(9);
  }
  kick.target = 0;
  pose.headRot += kick.update(dt) * 0.12;
  // Looking up at a cursor above and in front.
  pose.headRot += ctx.F * 0.3;
};
