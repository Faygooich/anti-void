import type { CharacterLayout } from './layout';

/*
 * Arms and legs bend as smooth arcs — the whole limb image is laid along a curve, like a
 * cartoon rubber-hose limb — so there is no seam to draw. An arm may gather its bend into a
 * rounded elbow (ELBOW_SPAN), still on the same one strip. The rig tells the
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
  /** Width of the limb image, and how far it reaches from the joint to its far edge (past the hand/foot). */
  width?: number;
  end?: number;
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
  /** Height of the hips (the torso joint) above the feet, character units (before the height slider). */
  hipY?: number;
  /** Metres per character unit (the height slider): pose offsets like bodyY are in metres, the rig is not. */
  scale?: number;
  /** The head's joint (the neck), torso space — the point the head turns around. */
  neck: { x: number; y: number };
  /** Headwear: its pivot at rest (torso space), size, the pivot's place inside it (0..1), and whether it is worn. */
  hat: { x: number; y: number; w: number; h: number; ax: number; ay: number; on: boolean };
}

/** Arc length from a limb's pivot to its tip. */
export function limbLength(anchorY: number, height: number): number {
  return Math.max(0.01, (anchorY - LIMB_TIP) * height);
}

function limb(joint: { x: number; y: number }, anchorY: number, height: number, width: number): LimbRig {
  return { x: joint.x, y: joint.y, length: limbLength(anchorY, height), width, end: anchorY * height };
}

export function computeRig(layout: CharacterLayout): Rig {
  const P = layout.parts;
  const t = P.torso;
  const h = P.head;
  return {
    armL: limb(P.leftArm.joint, P.leftArm.anchor.y, P.leftArm.height, P.leftArm.width),
    armR: limb(P.rightArm.joint, P.rightArm.anchor.y, P.rightArm.height, P.rightArm.width),
    legL: limb(P.leftLeg.joint, P.leftLeg.anchor.y, P.leftLeg.height, P.leftLeg.width),
    legR: limb(P.rightLeg.joint, P.rightLeg.anchor.y, P.rightLeg.height, P.rightLeg.width),
    torso: { left: -t.anchor.x * t.width, right: (1 - t.anchor.x) * t.width, bottom: -t.anchor.y * t.height, top: (1 - t.anchor.y) * t.height },
    head: { x: h.joint.x + (0.5 - h.anchor.x) * h.width, y: h.joint.y + (0.5 - h.anchor.y) * h.height, w: h.width, h: h.height },
    hipY: layout.hipY,
    scale: layout.scale ?? 1,
    neck: { x: h.joint.x, y: h.joint.y },
    hat: { x: h.joint.x + P.hat.joint.x, y: h.joint.y + P.hat.joint.y, w: P.hat.width, h: P.hat.height, ax: P.hat.anchor.x, ay: P.hat.anchor.y, on: P.hat.visible },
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
  neck: { x: 0, y: 0.651 },
  hat: { x: 0, y: 1.143, w: 0.6, h: 0.275, ax: 0.5, ay: 0.2, on: false },
};

/**
 * An elbow: the share of a bend that gathers into one rounded corner halfway down the limb
 * (`elbow` 1 = all of it, the upper arm and the forearm straight), and how long that corner is, as
 * a share of the limb. Still one picture on one strip, nothing cut; 0 is the even rubber-hose arc.
 */
export const ELBOW_SPAN = 0.34;
const ELBOW_AT = 0.5;

/**
 * A point on a limb arc `bend` radians in total, `d` along it from the joint (joint at 0, pointing
 * down); with an `elbow` (0..1) most of the bend sits in the rounded corner in the middle.
 */
export function arcPoint(length: number, bend: number, d: number, elbow = 0): { x: number; y: number; angle: number } {
  if (elbow > 1e-4) return elbowPoint(length, bend, d, Math.min(1, elbow));
  const k = bend / length;
  const angle = k * d;
  if (Math.abs(k) < 1e-6) return { x: 0, y: -d, angle: 0 };
  return { x: (1 - Math.cos(angle)) / k, y: -Math.sin(angle) / k, angle };
}

/** arcPoint with an elbow: three arcs of constant curl (the corner curls more), joined smoothly. */
function elbowPoint(length: number, bend: number, d: number, e: number): { x: number; y: number; angle: number } {
  const a = length * (ELBOW_AT - ELBOW_SPAN / 2);
  const b = length * (ELBOW_AT + ELBOW_SPAN / 2);
  const k0 = (bend * (1 - e)) / length;
  const k1 = k0 + (bend * e) / (b - a);
  let x = 0;
  let y = 0;
  let th = 0;
  const run = (len: number, k: number) => {
    if (len <= 0) return;
    if (Math.abs(k) < 1e-6) {
      x += len * Math.sin(th);
      y -= len * Math.cos(th);
      return;
    }
    const th1 = th + k * len;
    x += (Math.cos(th) - Math.cos(th1)) / k;
    y += (Math.sin(th) - Math.sin(th1)) / k;
    th = th1;
  };
  run(Math.min(d, a), k0);
  if (d > a) run(Math.min(d, b) - a, k1);
  if (d > b) run(d - b, k0);
  return { x, y, angle: th };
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
  armLElbow?: number;
  armRElbow?: number;
}

/** The hand of an arm, torso space. */
function handOf(limb: LimbRig, angle: number, bend: number, scale: number, elbow = 0): { x: number; y: number } {
  const len = limb.length * scale;
  const q = arcPoint(len, bend, len, elbow);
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
  const hl = handOf(rig.armL, pose.armL, pose.armLBend, pose.armLScale, pose.armLElbow);
  const hr = handOf(rig.armR, pose.armR, pose.armRBend, pose.armRScale, pose.armRElbow);
  const dL = Math.hypot(hl.x - rig.armR.x, hl.y - rig.armR.y);
  const dR = Math.hypot(hr.x - rig.armL.x, hr.y - rig.armL.y);
  const near = 0.55 * Math.min(rig.armL.length, rig.armR.length);
  if (dL < near || dR < near) return dL < dR ? 'L' : 'R';
  return prev;
}
