import type { BodyPartId, CharacterData } from '../../../src/types/character';
import type { CharacterLayout, PartLayout } from '../../../src/game/character/layout';
import type { Rig } from '../../../src/game/character/rig';
import type { Pt } from './canvas';
import type { Engine, Pose } from './types';

/*
 * The Матия as flat shapes in the billboard plane, metres, y up, the feet's rest point at the
 * origin — the same transform chain as SpriteCharacterRenderer (scale group → billboard facing
 * and spin → lift and figure tilt → torso → head, arms, legs, tail) and the same limb strips as
 * curveLimb/turnLimb. The shapes are the placeholder silhouettes of the "white creature".
 */

/** Affine 2D matrix: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type M = [number, number, number, number, number, number];
const I: M = [1, 0, 0, 1, 0, 0];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const T = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const R = (a: number): M => [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
const S = (x: number, y: number): M => [x, 0, 0, y, 0, 0];
const ap = (m: M, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

export const TIPS = ['handL', 'handR', 'footL', 'footR', 'headTop', 'neck', 'hips', 'hat'] as const;
export type Tip = (typeof TIPS)[number];
export const ANCHOR_NAMES = ['face', 'templeL', 'templeR', 'headTop', 'backOfHead', 'chest', 'hipL', 'hipR', 'smallOfBack'] as const;
export type AnchorName = (typeof ANCHOR_NAMES)[number];

export interface Shape {
  part: BodyPartId;
  /** Draw order key (layer, then bone order). */
  order: number;
  pts: Pt[];
}

export interface Figure {
  /** Back to front. */
  shapes: Shape[];
  /** The Матия wears headwear (the `hat` tip is then a real part, not just the head). */
  hatVisible: boolean;
  tips: Record<Tip, Pt>;
  /** Named body points as they actually are this frame (the head's ones turn with the head). */
  anchors: Record<AnchorName, Pt>;
  /** Draw layer shown for each arm (for layer-pop checks). */
  armLayer: { L: number; R: number };
  /** Sharing a layer, the arm drawn on top (null when their layers differ). */
  armTop: 'L' | 'R' | null;
}

export interface FigureKit {
  character: CharacterData;
  layout: CharacterLayout;
  rig: Rig;
  /** +1 when the art looks toward +x. */
  F: number;
  E: Engine;
}

export function figureKit(E: Engine, character: CharacterData): FigureKit {
  const layout = E.computeLayout(character);
  return { character, layout, rig: E.computeRig(layout), F: character.artFacing === 'left' ? -1 : 1, E };
}

/** Outline of a part's placeholder in its image space, 0..1 (v = 0 at the bottom). */
function silhouette(id: BodyPartId, part: PartLayout): Pt[] {
  const pad = 0.042 * Math.min(part.width, part.height);
  const pu = pad / part.width;
  const pv = pad / part.height;
  const out: Pt[] = [];
  if (id === 'head') {
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      out.push({ x: 0.5 + Math.cos(a) * (0.5 - pu), y: 0.5 + Math.sin(a) * (0.5 - pv) });
    }
    return out;
  }
  if (id === 'torso') {
    // The placeholder egg (canvas y down → image v up): narrow shoulders, wide hips.
    const bez = (p0: Pt, p1: Pt, p2: Pt, p3: Pt) => {
      for (let i = 0; i < 10; i++) {
        const t = i / 10;
        const u = 1 - t;
        out.push({
          x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
          y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
        });
      }
    };
    const P = (x: number, y: number): Pt => ({ x, y: 1 - y });
    bez(P(0.5, pv), P(1 - pu * 0.6, pv), P(1 - pu, 0.55), P(1 - pu, 0.72));
    bez(P(1 - pu, 0.72), P(1 - pu, 1 - pv * 0.6), P(pu, 1 - pv * 0.6), P(pu, 0.72));
    bez(P(pu, 0.72), P(pu, 0.55), P(pu * 0.6, pv), P(0.5, pv));
    return out;
  }
  if (id === 'hat') {
    // The placeholder cap: a dome over a brim.
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI;
      out.push({ x: 0.5 + Math.cos(a) * (0.5 - pu), y: pv + Math.sin(a) * (0.8 - pv) });
    }
    return out;
  }
  if (id === 'tail') {
    const P = (x: number, y: number): Pt => ({ x, y: 1 - y });
    const pts = [P(pu, 0.5), P(0.35, pv), P(0.8, pv), P(1 - pu, 0.3), P(0.8, 0.55), P(0.45, 1 - pv), P(pu, 0.62)];
    return part.flipX ? pts.map((p) => ({ x: 1 - p.x, y: p.y })) : pts;
  }
  // Limbs: a capsule, rounded by half its width at both ends.
  const r = 0.5 - pu;
  const rv = (r * part.width) / part.height;
  const top = 1 - pv - rv;
  const bottom = pv + rv;
  // Points down the sides too, so a curled limb (or an elbow) shows its curve, not a chord.
  const SIDE = 20;
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    out.push({ x: 0.5 + Math.cos(a) * r, y: top + Math.sin(a) * rv });
  }
  for (let i = 1; i < SIDE; i++) out.push({ x: 0.5 - r, y: top + ((bottom - top) * i) / SIDE });
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    out.push({ x: 0.5 + Math.cos(a) * r, y: bottom + Math.sin(a) * rv });
  }
  for (let i = 1; i < SIDE; i++) out.push({ x: 0.5 + r, y: bottom + ((top - bottom) * i) / SIDE });
  return out;
}

const SIL = new WeakMap<PartLayout, Pt[]>();
const silOf = (id: BodyPartId, part: PartLayout) => {
  let s = SIL.get(part);
  if (!s) SIL.set(part, (s = silhouette(id, part)));
  return s;
};

/** Where a limb image point (u, v) lands on the curved strip, in joint units (curveLimb). */
function limbPoint(E: Engine, part: PartLayout, bend: number, scale: number, u: number, v: number, elbow = 0): Pt {
  const h = part.height * scale;
  const L = E.limbLength(part.anchor.y, h);
  const d = (part.anchor.y - v) * h;
  const c = d > 0 ? E.arcPoint(L, bend, d, elbow) : { x: 0, y: -d, angle: 0 };
  const off = (u - part.anchor.x) * part.width;
  return { x: c.x + off * Math.cos(c.angle), y: c.y + off * Math.sin(c.angle) };
}

/** turnLimb: the leg image spun around its middle. */
function turnMatrix(E: Engine, part: PartLayout, bend: number, scale: number, angle: number): M {
  if (!angle) return I;
  const h = part.height * scale;
  const tip = E.arcPoint(E.limbLength(part.anchor.y, h), bend, part.anchor.y * h);
  const cx = (0.5 - part.anchor.x) * part.width + tip.x / 2;
  const cy = ((1 - part.anchor.y) * h + tip.y) / 2;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return mul(T(cx - (cx * c - cy * s), cy - (cx * s + cy * c)), R(angle));
}

export interface FrameIn {
  pose: Pose;
  /** The billboard's facing scale (the facing spring × pose.spin is applied here). */
  facing: number;
  /** Jump height, metres. */
  lift: number;
}

/** `prevTop`: the arm on top in the previous frame (the order sticks unless a hand crosses a shoulder). */
export function buildFigure(kit: FigureKit, f: FrameIn, prevTop: 'L' | 'R' = 'R'): Figure {
  const { E, layout, rig, character } = kit;
  const P = layout.parts;
  const pose = f.pose;
  const h = character.proportions.height;
  const r = pose.figureRot;
  const c = pose.figurePivot;
  // scaleGroup · billboard · lift
  const sc = Math.max(0.001, pose.figureScale ?? 1);
  let root: M = mul(S(h, h), S(f.facing * pose.spin, 1));
  root = mul(root, T((c * sc * Math.sin(r)) / h, (f.lift + pose.bodyY + pose.figureY + c * (1 - sc * Math.cos(r))) / h));
  root = mul(mul(root, R(r)), S(sc, sc));
  const torso = mul(mul(mul(root, T(P.torso.joint.x, layout.hipY)), R(pose.bodyRot)), S(1 / Math.sqrt(Math.max(0.5, pose.squash)), pose.squash));
  const head = mul(mul(torso, T(P.head.joint.x, P.head.joint.y + pose.headY)), R(pose.headRot));
  const armL = mul(mul(torso, T(P.leftArm.joint.x, P.leftArm.joint.y)), R(pose.armL));
  const armR = mul(mul(torso, T(P.rightArm.joint.x, P.rightArm.joint.y)), R(pose.armR));
  const legLJ = mul(mul(torso, T(P.leftLeg.joint.x + pose.legLX, P.leftLeg.joint.y)), R(pose.legL));
  const legRJ = mul(mul(torso, T(P.rightLeg.joint.x + pose.legRX, P.rightLeg.joint.y)), R(pose.legR));
  const legL = mul(legLJ, turnMatrix(E, P.leftLeg, pose.legLBend, pose.legLScale, pose.legLTurn));
  const legR = mul(legRJ, turnMatrix(E, P.rightLeg, pose.legRBend, pose.legRScale, pose.legRTurn));
  const tail = mul(mul(torso, T(P.tail.joint.x, P.tail.joint.y)), R(pose.tail));
  // Revisions from before headwear (--vs) have no hat part.
  const hs = Math.max(0.001, pose.hatScale ?? 1);
  const hat = P.hat ? mul(mul(mul(head, T(P.hat.joint.x + (pose.hatX ?? 0), P.hat.joint.y + (pose.hatY ?? 0))), R(pose.hatRot ?? 0)), S(hs, hs)) : head;

  const rectPart = (id: BodyPartId, m: M): Pt[] => {
    const part = P[id];
    return silOf(id, part).map((q) => ap(m, { x: (q.x - part.anchor.x) * part.width, y: (q.y - part.anchor.y) * part.height }));
  };
  const limbPart = (id: BodyPartId, m: M, bend: number, scale: number, elbow = 0): Pt[] =>
    silOf(id, P[id]).map((q) => ap(m, limbPoint(E, P[id], bend, scale, q.x, q.y, elbow)));

  const headLayer = P.hat?.visible ? Math.max(P.head.layer, P.hat.layer) : P.head.layer;
  const layerOf = (id: BodyPartId, o: number) => (o < 0 ? P.torso.layer - 0.5 : o > 0 ? Math.max(headLayer, P[id].layer) + 0.5 : P[id].layer);
  const armLayer = { L: layerOf('leftArm', pose.armLLayer), R: layerOf('rightArm', pose.armRLayer) };
  // Sharing a layer, the arm whose hand crosses the other's shoulder goes on top (as the renderer does).
  const rigMod = E.RigModule as { armOnTop?: (rig: Rig, pose: Pose, prev: 'L' | 'R') => 'L' | 'R'; ARM_TIE?: number };
  const armTop = armLayer.L === armLayer.R && rigMod.armOnTop ? rigMod.armOnTop(kit.rig, pose, prevTop) : null;
  const tie = armTop ? (armTop === 'L' ? 1 : -1) * (rigMod.ARM_TIE ?? 0.25) : 0;
  const layer: Record<BodyPartId, number> = {
    torso: P.torso.layer,
    head: P.head.layer,
    leftArm: armLayer.L + tie,
    rightArm: armLayer.R - tie,
    leftLeg: P.leftLeg.layer,
    rightLeg: P.rightLeg.layer,
    tail: P.tail.layer,
    hat: P.hat ? ((pose.hatLayer ?? 0) < 0 ? Math.min(P.hat.layer, P.head.layer - 0.5) : P.hat.layer) : 0,
    kolpak: P.kolpak?.layer ?? 0,
  };
  const geo: Record<BodyPartId, () => Pt[]> = {
    torso: () => rectPart('torso', torso),
    head: () => rectPart('head', head),
    leftArm: () => limbPart('leftArm', armL, pose.armLBend, pose.armLScale, pose.armLElbow ?? 0),
    rightArm: () => limbPart('rightArm', armR, pose.armRBend, pose.armRScale, pose.armRElbow ?? 0),
    leftLeg: () => limbPart('leftLeg', legL, pose.legLBend, pose.legLScale),
    rightLeg: () => limbPart('rightLeg', legR, pose.legRBend, pose.legRScale),
    tail: () => rectPart('tail', tail),
    hat: () => rectPart('hat', hat),
    // The New Year колпак sits still on the head (revisions from before it have none).
    kolpak: () => (P.kolpak ? rectPart('kolpak', mul(head, T(P.kolpak.joint.x, P.kolpak.joint.y))) : []),
  };
  const shapes: Shape[] = [];
  E.BONE_ORDER.forEach((id, i) => {
    if (!P[id]?.visible) return;
    shapes.push({ part: id, order: layer[id] * 100 + i, pts: geo[id]() });
  });
  shapes.sort((a, b) => a.order - b.order);

  const tipOf = (id: BodyPartId, m: M, bend: number, scale: number, elbow = 0): Pt => {
    const part = P[id];
    const L = E.limbLength(part.anchor.y, part.height * scale);
    const t = E.arcPoint(L, bend, L, elbow);
    return ap(m, t);
  };
  const hj = P.head.joint;
  // Rest torso-space points → the head's own space, so they turn with the head.
  const onHead = (q: Pt): Pt => ap(head, { x: q.x - hj.x, y: q.y - hj.y });
  const onTorso = (q: Pt): Pt => ap(torso, q);
  const F = kit.F;
  return {
    shapes,
    hatVisible: !!P.hat?.visible,
    armLayer,
    armTop,
    tips: {
      handL: tipOf('leftArm', armL, pose.armLBend, pose.armLScale, pose.armLElbow ?? 0),
      handR: tipOf('rightArm', armR, pose.armRBend, pose.armRScale, pose.armRElbow ?? 0),
      footL: tipOf('leftLeg', legL, pose.legLBend, pose.legLScale),
      footR: tipOf('rightLeg', legR, pose.legRBend, pose.legRScale),
      headTop: onHead(E.headTop(rig)),
      neck: ap(head, { x: 0, y: 0 }),
      hips: ap(torso, { x: 0, y: 0 }),
      // The middle of the headwear (with none, a point that just follows the head).
      hat: P.hat ? ap(hat, { x: (0.5 - P.hat.anchor.x) * P.hat.width, y: (0.5 - P.hat.anchor.y) * P.hat.height }) : ap(head, { x: 0, y: 0 }),
    },
    anchors: {
      face: onHead(E.face(rig, F)),
      templeL: onHead(E.temple(rig, 'L')),
      templeR: onHead(E.temple(rig, 'R')),
      headTop: onHead(E.headTop(rig)),
      backOfHead: onHead(E.backOfHead(rig, F)),
      chest: onTorso(E.chest(rig, F)),
      hipL: onTorso(E.hip(rig, 'L')),
      hipR: onTorso(E.hip(rig, 'R')),
      smallOfBack: onTorso(E.smallOfBack(rig, F)),
    },
  };
}

/** Point-in-polygon (non-zero). */
export function inside(p: Pt, poly: readonly Pt[]): boolean {
  let wind = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    if (a.y <= p.y) {
      if (b.y > p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) > 0) wind++;
    } else if (b.y <= p.y && (b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y) < 0) wind--;
  }
  return wind !== 0;
}

/** Share of `a`'s outline points (and midpoints) that lie inside `b` — a cheap overlap measure. */
export function overlap(a: readonly Pt[], b: readonly Pt[]): number {
  let n = 0;
  let hit = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!;
    const q = a[(i + 1) % a.length]!;
    for (const s of [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }]) {
      n++;
      if (inside(s, b)) hit++;
    }
  }
  return n ? hit / n : 0;
}

/**
 * Figures for a run of frames, in order (the arms' draw order carries from frame to frame). It
 * starts with the right arm on top, the left for a left-handed temperament (its mirror image).
 */
export function buildFigures(kit: FigureKit, frames: readonly FrameIn[], leftHanded = false): Figure[] {
  let top: 'L' | 'R' = leftHanded ? 'L' : 'R';
  return frames.map((f) => {
    const fig = buildFigure(kit, f, top);
    top = fig.armTop ?? top;
    return fig;
  });
}
