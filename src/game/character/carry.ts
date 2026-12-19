import type { Pose } from './CharacterAnimator';
import { reach } from './poseKit';
import type { Rig } from './rig';

/**
 * How a temperament holds a thing in its right hand: where the hand is, measured from the right
 * shoulder in arm lengths — `reach` forward, `up` above (below zero: lower). Kept 0.85–0.95 of an
 * arm away, so the arm stays nearly straight (no elbows here). And how the hand lives while it
 * holds: a slow bob, a tremble, a sway.
 */
interface CarryManner {
  reach: number;
  up: number;
  /** Up-and-down of the hand, arm lengths, and how often per second. */
  bob: number;
  bobHz: number;
  /** Forward-and-back of the hand, arm lengths, and how often. */
  sway: number;
  swayHz: number;
  /** The body leans back a little under a raised tray (radians, facing +x). */
  lean?: number;
}

const BASE: CarryManner = { reach: 0.62, up: -0.62, bob: 0.012, bobHz: 0.35, sway: 0, swayHz: 0 };

/** Each temperament's manner; a temperament not listed (a studio one) holds it the calm way. */
const MANNERS: Record<string, Partial<CarryManner>> = {
  calm: {},
  energetic: { reach: 0.78, up: -0.45, bob: 0.035, bobHz: 1.6 },
  nervous: { reach: 0.45, up: -0.7, bob: 0.006, bobHz: 0.5, sway: 0.012, swayHz: 7 },
  confident: { reach: 0.85, up: -0.35, bob: 0.01, bobHz: 0.3 },
  funny: { reach: 0.7, up: -0.5, bob: 0.03, bobHz: 1.1, sway: 0.03, swayHz: 0.55 },
  sleepy: { reach: 0.3, up: -0.85, bob: 0.025, bobHz: 0.22 },
  drained: { reach: 0.22, up: -0.88, bob: 0.01, bobHz: 0.2 },
  sleepwalker: { reach: 0.95, up: -0.1, bob: 0.02, bobHz: 0.3 },
  tragic: { reach: 0.55, up: -0.65, bob: 0.008, bobHz: 0.25, sway: 0.006, swayHz: 5 },
  butler: { reach: 0.88, up: -0.12, bob: 0.004, bobHz: 0.3, lean: -0.04 },
  diva: { reach: 0.85, up: 0.18, bob: 0.015, bobHz: 0.45, sway: 0.015, swayHz: 0.45 },
  mime: { reach: 0.7, up: -0.5, bob: 0, bobHz: 0 },
  slowmo: { reach: 0.62, up: -0.6, bob: 0.02, bobHz: 0.15 },
  student: { reach: 0.5, up: -0.7, bob: 0.01, bobHz: 0.5 },
  counter: { reach: 0.66, up: -0.58, bob: 0.008, bobHz: 1 },
  voidSpirit: { reach: 0.75, up: -0.4, bob: 0.045, bobHz: 0.5, sway: 0.02, swayHz: 0.33 },
  fidget: { reach: 0.6, up: -0.6, bob: 0.01, bobHz: 2.2, sway: 0.014, swayHz: 6 },
  grandpa: { reach: 0.45, up: -0.75, bob: 0.008, bobHz: 0.3, sway: 0.008, swayHz: 4 },
  // At arm's length, as if it were not hers and she did not care for it.
  tsundere: { reach: 0.9, up: -0.4, bob: 0.005, bobHz: 0.4 },
  cereteel: { reach: 0.75, up: -0.3, bob: 0.02, bobHz: 0.3 },
};

export function carryManner(profileId: string): CarryManner {
  return { ...BASE, ...MANNERS[profileId] };
}

/**
 * The right hand holding a thing in front, in the temperament's manner, with weight `k` (0 = not
 * at all). `t` is a running clock for the bob. The arm reaches by IK, drawn over the torso so the
 * thing is in front of the body.
 */
export function applyCarry(pose: Pose, profileId: string, t: number, F: number, rig: Rig, k: number): void {
  if (k <= 0) return;
  const m = carryManner(profileId);
  const sh = rig.armR;
  const len = sh.length;
  const target = {
    x: sh.x + F * (m.reach + Math.sin(t * Math.PI * 2 * m.swayHz) * m.sway) * len,
    y: sh.y + (m.up + Math.sin(t * Math.PI * 2 * m.bobHz) * m.bob) * len,
  };
  reach(pose, rig, 'R', target, F, k, { hint: { x: 0.6, y: -1 }, layer: 1 });
  if (m.lean) pose.bodyRot += F * m.lean * k;
}
