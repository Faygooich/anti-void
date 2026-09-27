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

/** How far apart the two arms are drawn (in layers) when they share one: less than half a layer. */
export const ARM_TIE = 0.25;

interface ArmPose {
  armL: number;
  armR: number;
  armLBend: number;
  armRBend: number;
  armLScale: number;
  armRScale: number;
}

/** The hand of an arm, torso space. */
function handOf(limb: LimbRig, angle: number, bend: number, scale: number): { x: number; y: number } {
  const len = limb.length * scale;
  const q = arcPoint(len, bend, len);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: limb.x + q.x * c - q.y * s, y: limb.y + q.x * s + q.y * c };
}

/**
 * Which arm is drawn over the other when both are on the same layer. Where arms cross, a hand is
 * always in front of the other arm's root: an arm whose hand is over the other arm's shoulder goes
 * on top (arms held out ahead, a hand reaching across). Otherwise the order stays as it was
 * (`prev`) — arms swinging past each other, or apart, never swap mid-overlap. The renderer and
 * the anim-lab both use this, in torso space, so the order is the same.
 */
export function armOnTop(rig: Rig, pose: ArmPose, prev: 'L' | 'R' = 'R'): 'L' | 'R' {
  const hl = handOf(rig.armL, pose.armL, pose.armLBend, pose.armLScale);
  const hr = handOf(rig.armR, pose.armR, pose.armRBend, pose.armRScale);
  const dL = Math.hypot(hl.x - rig.armR.x, hl.y - rig.armR.y);
  const dR = Math.hypot(hr.x - rig.armL.x, hr.y - rig.armL.y);
  const near = 0.55 * Math.min(rig.armL.length, rig.armR.length);
  if (dL < near || dR < near) return dL < dR ? 'L' : 'R';
  return prev;
}
