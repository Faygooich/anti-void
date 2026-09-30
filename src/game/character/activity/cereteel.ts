import { seg } from '../animMath';
import type { EmoteDef, Pose } from '../CharacterAnimator';
import * as CR from '../emoteKit/cereteel';
import type { Rig } from '../rig';
import { add, armLen, dots, far, KT, laps, pen as penOn, span } from './kit';
import type { Pt } from './kit';
import type { ActivitySet } from './types';

/*
 * Церетэл — the imp who owns the void, lounging in his low lotus: the void obeys a lazy wave of one
 * hand, decrees are signed with a flourish, a scroll is read with a yawn of a pose. Only the hand
 * on his looking side works; the other stays on its knee. His arms go straight, stretching like
 * rubber when they must (never an elbow), and whenever he leans, the seat is set right again so
 * the lower knee stays on the floor.
 */

/** A straight arm's pose (angle, length) toward a point, as ArmKey for joint-space routes. */
const toward = (rig: Rig, side: 'L' | 'R', at: Pt): KT.ArmKey => {
  // Never shorter than ~87 % of itself: a shortened straight arm squashes the picture.
  const q = CR.polar(rig, side, far(rig, side, at, 0.87));
  return { angle: q.angle, bend: 0, scale: q.scale };
};

/** Leans by `rot` (added to the lean so far) and keeps the seat on the floor. */
const lean = (p: Pose, rig: Rig, rot: number) => {
  const before = CR.seatAt(rig, p.bodyRot);
  p.bodyRot += rot;
  p.bodyY += CR.seatAt(rig, p.bodyRot) - before;
};

const build: EmoteDef = {
  seconds: 5.2,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // Conducts the void: the hand floats up (0–0.6) and points, a lazy flick — there (0.7) · sweeps
    // on — and there (1.6, a ripple ring) · and there (2.6) · drifts back down toward the knee
    // (3.0–3.8) and he admires his work, chin up, leaning back (held to 5.2).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { n, c, h } = laps(e.t, 5.2);
    const a = CR.lead(F);
    const sh = a === 'R' ? rig.armR : rig.armL;
    const spot = (u: number, v: number): Pt => ({ x: sh.x + F * (0.6 + 0.35 * u) * L, y: sh.y + (-0.15 + 0.5 * v) * L });
    const low = add(CR.knee(rig, a), -F * 0.05 * L, 0.35 * L);
    const arm = KT.armRoute(c, [
      [0, toward(rig, a, low)],
      [0.6, toward(rig, a, spot(0.2, 0.3 + 0.3 * h))],
      [0.95, toward(rig, a, spot(0.2, 0.3 + 0.3 * h))],
      [1.5, toward(rig, a, spot(0.9, 0.55))],
      [1.9, toward(rig, a, spot(0.9, 0.55))],
      [2.5, toward(rig, a, spot(0.5, 0.05 + 0.2 * h))],
      [2.9, toward(rig, a, spot(0.5, 0.05 + 0.2 * h))],
      [3.8, toward(rig, a, low)],
    ]);
    const flick = (t0: number) => 0.12 * KT.arch(c, t0, t0 + 0.25);
    arm.angle += F * (flick(0.65) + flick(1.55) + flick(2.55));
    CR.armPolar(p, a, arm.angle, arm.scale, k);
    if (e.at(n * 5.2 + 1.65)) e.fx({ kind: 'ring' });
    const admire = span(c, 3.2, 3.9, 4.7, 5.2);
    lean(p, rig, F * (0.04 + 0.05 * admire) * k);
    p.headRot += F * (0.04 + 0.06 * admire + 0.03 * KT.arch(c, 0.6, 1.0)) * k;
    p.squash += 0.015 * admire * k;
  },
};

const write: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // Signs a decree lying on his own knee: lazy loops (0–2.0) · the flourish — the arm swept up
    // and out, chin up, held (2.1–3.1) · back down to the paper (3.1–3.7) · a moment's regard.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const leg = rig.legL.length;
    const { n, c } = laps(e.t, 5);
    const a = CR.lead(F);
    const sh = a === 'R' ? rig.armR : rig.armL;
    // The paper lies on his own knee; the pen writes a line and comes back for the next on an arc.
    const paper = add(CR.knee(rig, a), -F * 0.18 * leg, 0.02 * leg);
    const wt = n * 2.0 + Math.min(c, 2.0);
    const pen = penOn(rig, F, paper, wt, { line: 0.8, ret: 0.2, lines: 2, size: 0.9, width: 0.7 });
    const high = { x: sh.x + F * 0.55 * L, y: sh.y + 0.45 * L };
    const arm = KT.armRoute(c, [
      [0, toward(rig, a, pen)],
      [2.0, toward(rig, a, pen)],
      [2.4, toward(rig, a, high)],
      [3.1, toward(rig, a, high)],
      [3.7, toward(rig, a, pen)],
    ]);
    arm.angle += F * 0.1 * KT.arch(c, 2.3, 2.6);
    CR.armPolar(p, a, arm.angle, arm.scale, k);
    const chin = span(c, 2.15, 2.5, 3.0, 3.5);
    lean(p, rig, F * (0.03 * chin - 0.03) * k);
    p.headRot += F * (-0.16 + 0.3 * chin) * k;
  },
};

const read: EmoteDef = {
  seconds: 6,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // A scroll held up in the one hand, leaning back, chin up, bored; the gaze drifts down it, the
    // hand sags a little and is pulled up again (3.4–4.6), a bored breath (4.6–5.6).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 6);
    const a = CR.lead(F);
    const sh = a === 'R' ? rig.armR : rig.armL;
    const sag = span(c, 3.0, 3.8, 4.1, 4.6);
    const scroll = { x: sh.x + F * 0.62 * L, y: sh.y + (0.3 - 0.15 * sag) * L };
    const arm = toward(rig, a, scroll);
    CR.armPolar(p, a, arm.angle, arm.scale, k);
    const bored = KT.arch(c, 4.6, 5.8);
    lean(p, rig, F * (0.07 + 0.02 * bored) * k);
    p.headRot += F * (0.06 - 0.06 * seg(c, 0.3, 3.0) * (1 - seg(c, 3.6, 4.4)) + 0.04 * bored) * k;
    p.squash += -0.02 * bored * k;
  },
};

const type: EmoteDef = {
  seconds: 4.4,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // The phone held lazily low by his knee in the one hand, the thumb tapping; the head tipped to
    // one side, smug.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const a = CR.lead(F);
    const i = Math.floor(e.t * 4);
    const u = e.t * 4 - i;
    const { c } = laps(e.t, 4.4);
    const on = span(c, 0.2, 0.3, 2.8, 3.0) + span(c, 3.4, 3.5, 4.2, 4.4);
    const tap = 0.025 * L * Math.sin(Math.PI * Math.min(1, u / 0.5)) ** 2 * on;
    const at = add(CR.knee(rig, a), -F * 0.02 * L, 0.3 * L - tap);
    const arm = toward(rig, a, at);
    CR.armPolar(p, a, arm.angle, arm.scale, k);
    lean(p, rig, F * 0.05 * k);
    p.headRot += (F * -0.1 - 0.1) * k;
    dots(e, 2.2, 0.6);
  },
};

export const CERETEEL: ActivitySet = { build, write, read, type };
