import type { CharacterLayout } from './layout';

/*
 * Arms and legs bend as smooth arcs — the whole limb image is laid along a curve, like a
 * cartoon rubber-hose limb — so there is no seam and no elbow to draw. The rig tells the
 * animator where the shoulders, hips and head actually are for this Матия, so a "hand to the
 * face" lands on the face whatever the proportions.
 */

/** Where the hand or foot ends inside a limb image (0 = bottom edge). */
export const LIMB_TIP = 0.06;

export interface LimbRig {
  /** Joint position in torso space. */
  x: number;
  y: number;
  /** From the joint to the hand/foot. */
  length: number;
}

export interface Rig {
  armL: LimbRig;
  armR: LimbRig;
  legL: LimbRig;
  legR: LimbRig;
  /** Torso rectangle in torso space (the torso joint is at the hips). */
  torso: { left: number; right: number; bottom: number; top: number };
  /** Head centre and size, torso space. */
  head: { x: number; y: number; w: number; h: number };
}

/** Arc length from a limb's pivot to its tip. */
export function limbLength(anchorY: number, height: number): number {
  return Math.max(0.01, (anchorY - LIMB_TIP) * height);
}

function limb(joint: { x: number; y: number }, anchorY: number, height: number): LimbRig {
  return { x: joint.x, y: joint.y, length: limbLength(anchorY, height) };
}

export function computeRig(layout: CharacterLayout): Rig {
  const P = layout.parts;
  const t = P.torso;
  const h = P.head;
  return {
    armL: limb(P.leftArm.joint, P.leftArm.anchor.y, P.leftArm.height),
    armR: limb(P.rightArm.joint, P.rightArm.anchor.y, P.rightArm.height),
    legL: limb(P.leftLeg.joint, P.leftLeg.anchor.y, P.leftLeg.height),
    legR: limb(P.rightLeg.joint, P.rightLeg.anchor.y, P.rightLeg.height),
    torso: { left: -t.anchor.x * t.width, right: (1 - t.anchor.x) * t.width, bottom: -t.anchor.y * t.height, top: (1 - t.anchor.y) * t.height },
    head: { x: h.joint.x + (0.5 - h.anchor.x) * h.width, y: h.joint.y + (0.5 - h.anchor.y) * h.height, w: h.width, h: h.height },
  };
}

/** The default Матия's rig — used until a renderer supplies the real one (and in tests). */
export const DEFAULT_RIG: Rig = {
  armL: { x: -0.216, y: 0.602, length: 0.516 },
  armR: { x: 0.216, y: 0.602, length: 0.516 },
  legL: { x: -0.108, y: 0.07, length: 0.51 },
  legR: { x: 0.108, y: 0.07, length: 0.51 },
  torso: { left: -0.3, right: 0.3, bottom: 0, top: 0.7 },
  head: { x: 0, y: 0.915, w: 0.64, h: 0.6 },
};

/** A point on a limb arc `bend` radians in total, `d` along it from the joint (joint at 0, pointing down). */
export function arcPoint(length: number, bend: number, d: number): { x: number; y: number; angle: number } {
  const k = bend / length;
  const angle = k * d;
  if (Math.abs(k) < 1e-6) return { x: 0, y: -d, angle: 0 };
  return { x: (1 - Math.cos(angle)) / k, y: -Math.sin(angle) / k, angle };
}
