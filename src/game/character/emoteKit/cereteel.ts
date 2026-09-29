import { bump, mix } from '../animMath';
import { span } from './base';
import type { Pose } from '../CharacterAnimator';
import { type Pt, reach, type Side, sideSign } from '../poseKit';
import type { Rig } from '../rig';

/*
 * Helpers for Церетэл, who never leaves the lotus: the same seat as Дух Пустоты (hips drawn in
 * under the body, each leg turned end for end), but sitting low, almost on the floor, and with
 * the hands resting on the knees whenever they have nothing better to do. The legs follow the
 * torso (plantLegs 0), so the knees stay put in torso space and a hand aimed at one stays on it
 * whatever the body does.
 */

/** Outward angle of each crossed leg. */
export const LOTUS = 0.95;

/** Folds both legs into the lotus, blending by `k`. */
export function lotus(p: Pose, rig: Rig, k: number): void {
  p.legL = mix(p.legL, -LOTUS, k);
  p.legR = mix(p.legR, LOTUS, k);
  p.legLBend = mix(p.legLBend, 0, k);
  p.legRBend = mix(p.legRBend, 0, k);
  p.legLScale = mix(p.legLScale, 1, k);
  p.legRScale = mix(p.legRScale, 1, k);
  p.legLTurn = mix(p.legLTurn, Math.PI, k);
  p.legRTurn = mix(p.legRTurn, -Math.PI, k);
  p.legLX = mix(p.legLX, -rig.legL.x, k);
  p.legRX = mix(p.legRX, -rig.legR.x, k);
  if (k > 0.3) p.legLLayer = p.legRLayer = 1;
}

/** The knee of a crossed leg (the far end of the turned leg image), torso space; `angle` = how far out the leg slants. */
export function knee(rig: Rig, side: Side, angle = LOTUS): Pt {
  const leg = side === 'L' ? rig.legL : rig.legR;
  return { x: sideSign(side) * leg.length * Math.sin(angle), y: leg.y - leg.length * Math.cos(angle) };
}

/**
 * Lifts the crossed legs off their rest slant, radians (0 = at rest, more = knee higher): the
 * knees can only rise from the floor, never sink into it. `turnL/R` rock each leg a little around
 * its middle (the foot and the knee end moving opposite ways).
 */
export function kneesUp(p: Pose, l: number, r: number, turnL = 0, turnR = 0): void {
  p.legL -= Math.max(0, l);
  p.legR += Math.max(0, r);
  p.legLTurn += turnL;
  p.legRTurn += turnR;
}

/**
 * How far the figure sinks so the crossed legs rest on the floor instead of hanging in the air.
 * Standing, the lower edge of the lowest leg image is on the floor. Seated, each leg image (a
 * capsule, turned end for end around its middle, which keeps its outline) slants out at LOTUS:
 * its lowest point is its rounded far end, one half-width above the edge of that end.
 */
export function seat(rig: Rig): number {
  const legs = [rig.legL, rig.legR];
  const end = (l: Rig['legL']) => l.end ?? l.length * 1.12;
  const standing = Math.min(...legs.map((l) => l.y - end(l)));
  const seated = Math.min(...legs.map((l) => { const r = (l.width ?? 0.3 * end(l)) / 2; return l.y - (end(l) - r) * Math.cos(LOTUS) - r; }));
  return standing - seated;
}

/**
 * The seat for a torso tilted by `bodyRot`: the crossed legs tilt with the body, so leaning back
 * or forward lowers one knee — the figure rises just enough that it stays on the floor.
 */
export function seatAt(rig: Rig, bodyRot: number): number {
  const low = (a: number) => Math.min(...(['L', 'R'] as const).map((s) => { const q = knee(rig, s); return q.x * Math.sin(a) + q.y * Math.cos(a); }));
  return seat(rig) + Math.max(0, low(0) - low(bodyRot));
}

/** A hand resting on its knee (a touch above it, the arm bowing outward); follows the knee as it is posed now. */
export function onKnee(p: Pose, rig: Rig, side: Side, F: number, k: number): void {
  const at = knee(rig, side, Math.abs(side === 'L' ? p.legL : p.legR));
  reach(p, rig, side, { x: at.x * 0.9, y: at.y + 0.06 * rig.legL.length }, F, k, { hint: { x: sideSign(side), y: 0.2 } });
}

/** Both hands on the knees. */
export function handsOnKnees(p: Pose, rig: Rig, F: number, k: number): void {
  onKnee(p, rig, 'L', F, k);
  onKnee(p, rig, 'R', F, k);
}

/** The arm on the side the Матия looks toward, and the other one. */
export const lead = (F: number): Side => (F > 0 ? 'R' : 'L');
export const trail = (F: number): Side => (F > 0 ? 'L' : 'R');

// ─── The cap ──────────────────────────────────────────────────────────────────────────────
// The headwear hangs from the head, so its channels (hatX, hatY, hatRot) live in the head's own
// space. These turn torso-space places into those channels and back, so a hand can meet the cap.

const turn = (x: number, y: number, a: number): Pt => ({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) });

/** Where the cap's pivot is now (torso space), from the pose so far. */
export function hatPivot(p: Pose, rig: Rig): Pt {
  const local = { x: rig.hat.x - rig.neck.x + p.hatX, y: rig.hat.y - rig.neck.y + p.hatY };
  const q = turn(local.x, local.y, p.headRot);
  return { x: rig.neck.x + q.x, y: rig.neck.y + p.headY + q.y };
}

/** Blends the cap's pivot toward a torso-space point (the head's current tilt taken into account). */
export function hatTo(p: Pose, rig: Rig, at: Pt, k: number): void {
  const q = turn(at.x - rig.neck.x, at.y - rig.neck.y - p.headY, -p.headRot);
  p.hatX = mix(p.hatX, q.x - (rig.hat.x - rig.neck.x), k);
  p.hatY = mix(p.hatY, q.y - (rig.hat.y - rig.neck.y), k);
}

/** Where the cap rests, torso space, with the head as it is now. */
export function hatHome(p: Pose, rig: Rig): Pt {
  const q = turn(rig.hat.x - rig.neck.x, rig.hat.y - rig.neck.y, p.headRot);
  return { x: rig.neck.x + q.x, y: rig.neck.y + p.headY + q.y };
}

/**
 * A point on the cap, torso space: (dx, dy) from its pivot in the cap's own frame (x toward the
 * face when F = +1, y up), with the cap where the pose has put it (shift, tilt, head tilt).
 */
export function hatPoint(p: Pose, rig: Rig, dx: number, dy: number): Pt {
  const s = p.hatScale;
  const c = turn(dx * s, dy * s, p.hatRot);
  const local = { x: rig.hat.x - rig.neck.x + p.hatX + c.x, y: rig.hat.y - rig.neck.y + p.hatY + c.y };
  const q = turn(local.x, local.y, p.headRot);
  return { x: rig.neck.x + q.x, y: rig.neck.y + p.headY + q.y };
}

/**
 * The cap landing back on the head at `at` (seconds on the clock `t`): it squashes into the head,
 * bounces up once and settles softly. Returns its height over its place, character units.
 */
export function capBounce(t: number, at: number, hop: number): number {
  return -0.3 * hop * bump(t, at, at + 0.12) + hop * span(t, at + 0.06, at + 0.2, at + 0.22, at + 0.45);
}

/**
 * Turns the cap by `a` around one of its own points (dx, dy as in hatPoint) instead of its
 * pivot, so that point stays put — a cap held by its edge flaps around the hand.
 */
export function hatTurnAbout(p: Pose, dx: number, dy: number, a: number): void {
  const s = p.hatScale;
  const before = turn(dx * s, dy * s, p.hatRot);
  const after = turn(dx * s, dy * s, p.hatRot + a);
  p.hatX += before.x - after.x;
  p.hatY += before.y - after.y;
  p.hatRot += a;
}

/**
 * A straight arm pointed at `target` whose length is whatever it takes to get there: shorter
 * (foreshortened, toward the viewer) when close, stretched like rubber when out of reach. No curl,
 * so it never folds into an elbow. Blends by `k`.
 */
export function straightTo(p: Pose, rig: Rig, side: Side, target: Pt, k: number, layer = 0, switchAt = 0.35): void {
  const q = polar(rig, side, target);
  armPolar(p, side, q.angle, q.scale, k, layer, switchAt);
}

/** An arm set by its angle and length factor (straight), blending by `k`; takes `layer` once `k` passes `switchAt`. */
export function armPolar(p: Pose, side: Side, angle: number, scale: number, k: number, layer = 0, switchAt = 0.35): void {
  if (side === 'L') {
    p.armL = mix(p.armL, angle, k);
    p.armLBend = mix(p.armLBend, 0, k);
    p.armLScale = mix(p.armLScale, scale, k);
    if (k > switchAt) p.armLLayer = layer;
  } else {
    p.armR = mix(p.armR, angle, k);
    p.armRBend = mix(p.armRBend, 0, k);
    p.armRScale = mix(p.armRScale, scale, k);
    if (k > switchAt) p.armRLayer = layer;
  }
}

/** Angle and length factor of a straight arm pointing at `target`. */
export function polar(rig: Rig, side: Side, target: Pt): { angle: number; scale: number } {
  const limb = side === 'L' ? rig.armL : rig.armR;
  const dx = target.x - limb.x;
  const dy = target.y - limb.y;
  return { angle: Math.atan2(dx, -dy), scale: Math.max(0.4, Math.hypot(dx, dy) / limb.length) };
}

/** A hand pulled in to the chest, a little to its own side. */
export const chest = (rig: Rig, F: number, side: Side): Pt => ({
  x: F * 0.05 + sideSign(side) * 0.3 * rig.torso.right,
  y: rig.torso.bottom + 0.5 * (rig.torso.top - rig.torso.bottom),
});
