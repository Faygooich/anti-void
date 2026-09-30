import { seg, TAU } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { handOnHip } from '../poseKit';
import { add, aimAt, armLen, dots, holdNotebook, KT, laps, notebook, pen, penTo, phone, route, span, taps, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Самоуверенный — the master of the situation: leaning back, chin up, one hand on the hip. He
 * points where things go, signs with a flourish, reads at arm's length and types with one thumb.
 */

const build: EmoteDef = {
  seconds: 4.4,
  loop: true,
  ease: 0.4,
  apply(p, e) {
    // The foreman. Left hand on the hip throughout. 0–0.45 the right arm points up and out at a
    // spot, chin up (held) · 0.8 a snap of the fingers at it (a small flick) · 1.1–1.55 sweeps on
    // an arc to a second spot · 1.9 another snap · 2.2–2.9 the hand to the hip too; leans back and
    // looks it over, satisfied, held till 3.8 · 3.8–4.4 the arm comes up to point again.
    const { rig, F, k } = e;
    const { c, h, h2 } = laps(e.t, 4.4);
    handOnHip(p, rig, 'L', F, k);
    const aimA = F * (1.75 + 0.35 * h);
    const aimB = F * (1.45 + 0.25 * h);
    const flick = (at: number) => 0.14 * KT.arch(c, at, at + 0.22);
    const pointing = KT.armRoute(c, [
      [0, KT.straight(F * (1.75 + 0.35 * h))],
      [0.45, KT.straight(aimA)],
      [0.72, KT.straight(aimA)],
      [1.1, KT.straight(aimA)],
      [1.55, KT.straight(aimB)],
      [2.2, KT.straight(aimB)],
    ]);
    pointing.angle += F * (flick(0.78) + flick(1.88));
    const handsOnHips = seg(c, 2.2, 2.85) * (1 - seg(c, 3.8, 4.4));
    const next = KT.straight(F * (1.75 + 0.35 * h2));
    const armR = c < 3.8 ? pointing : KT.armRoute(c, [[3.8, pointing], [4.4, next]]);
    KT.setArm(p, 'R', armR, k * (1 - handsOnHips));
    handOnHip(p, rig, 'R', F, k * handsOnHips);
    const proud = span(c, 2.3, 2.9, 3.6, 4.1);
    p.bodyRot += F * (0.05 + 0.05 * proud) * k;
    p.headRot += F * (0.1 + 0.03 * KT.arch(c, 0.72, 0.95) + 0.05 * proud - 0.07 * KT.arch(c, 3.0, 3.5)) * k;
    p.squash += 0.02 * proud * k;
  },
};

const write: EmoteDef = {
  seconds: 3.8,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // A big signature (0–1.6, large loops), then the flourish: the pen flies up and out on an arc
    // and is held up there, chin up (1.6–2.5) · back to the page · two clicks of the pen (3.3, 3.45).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = laps(e.t, 3.8);
    const wt = n * 1.6 + Math.min(c, 1.6);
    const at = pen(rig, F, pad, wt, { line: 1.3, ret: 0.3, lines: 1, size: 1.7, width: 1.35 });
    const click = 0.02 * L * (KT.arch(c, 3.28, 3.38) + KT.arch(c, 3.43, 3.53));
    const onPage = add(at, 0, 0.05 * L * seg(c, 3.05, 3.2) * (1 - seg(c, 3.6, 3.8)) - click);
    if (c > 1.6 && c < 2.95) {
      // The flourish, in joint space: from the page to a straight arm raised up and out, with a
      // small overshoot, held, and back — no IK target to flip the arm's curve on the way.
      const writing = aimAt(rig, 'R', at, F);
      const arm = KT.armRoute(c, [
        [1.6, writing],
        [1.95, KT.straight(F * 2.05)],
        [2.5, KT.straight(F * 2.05)],
        [2.95, writing],
      ]);
      arm.angle += F * 0.1 * KT.arch(c, 1.85, 2.15);
      KT.setArm(p, 'R', arm, k);
    } else penTo(p, rig, F, k, onPage);
    const chin = seg(c, 1.66, 2.0) * (1 - seg(c, 2.5, 2.9));
    p.headRot += F * (-0.2 + 0.28 * chin) * k;
    p.bodyRot += F * (0.02 + 0.05 * chin) * k;
  },
};

const read: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // The book in one hand, held out at arm's length; the other hand on the hip; chin up, reading
    // down his nose. The page is flicked over with the same hand (a dip and a lift) twice a lap,
    // and once a lap a slow, approving nod.
    const { rig, F, k } = e;
    const { c } = laps(e.t, 5);
    handOnHip(p, rig, 'L', F, k);
    const flick = KT.arch(c, 1.9, 2.15) + KT.arch(c, 4.4, 4.65);
    const drift = 0.02 * Math.sin(e.t * TAU * 0.23);
    KT.setArm(p, 'R', { angle: F * (1.3 + drift + 0.1 * flick), bend: F * 0.25, scale: 1 }, k);
    const nod = KT.arch(c, 2.8, 3.6);
    p.headRot += F * (0.04 - 0.1 * nod + 0.01 * Math.sin(e.t * 1.7)) * k;
    p.bodyRot += F * (0.06 + 0.02 * nod) * k;
  },
};

const type: EmoteDef = {
  seconds: 4,
  loop: true,
  ease: 0.4,
  apply(p, e) {
    // One-handed: the phone in the right hand, low and out in front, the thumb tapping; the other
    // hand on the hip; leaning back, easy.
    const { rig, F, k } = e;
    const L = armLen(rig);
    handOnHip(p, rig, 'L', F, k);
    const tp = taps(e.t, 5, 1.5, 11);
    const at = within(rig, 'R', add(phone(rig, F, 0.62, -0.55), 0, -0.02 * L * (tp.L + tp.R)));
    route(p, rig, 'R', F, k, 0, [[0, at]]);
    p.headRot += F * (-0.18 + 0.02 * Math.sin(e.t * TAU * 0.4)) * k;
    p.bodyRot += F * 0.07 * k;
    dots(e, 2.2, 0.6);
  },
};

export const CONFIDENT: ActivitySet = { build, write, read, type };
