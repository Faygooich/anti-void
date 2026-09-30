import { seg, TAU } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { FRONT, temple } from '../poseKit';
import { add, aimAt, armLen, dots, holdNotebook, KT, laps, notebook, pen, penTo, route, span, taps, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Дива — always on the red carpet, even at work: frames the room through her fingers like a
 * photographer, signs autographs in a row, leafs through a glossy magazine fanning herself, types
 * with the phone held up for a selfie. And she keeps checking whether anyone is watching.
 */

/** «Does anyone see me?» — a glance one way, held, the other way, held (as in her idle gag). */
const checkWatched = (c: number, a: number) => 0.15 * span(c, a, a + 0.2, a + 0.5, a + 0.7) - 0.12 * span(c, a + 0.55, a + 0.75, a + 0.95, a + 1.15);

const build: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.4,
  apply(p, e) {
    // A frame of fingers held out at arm's length (0–1.4, held, the head tilted to it) · turns it on
    // another spot (1.4–2.0) · the right hand to the hip, the left sweeps out — «туда!» (2.2–3.1) ·
    // checks whether anyone watched (3.3–4.4) · the frame again (4.4–5.0).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c, h, h2 } = laps(e.t, 5);
    const frame = (v: number) => {
      const mid = KT.front(rig, 'R', F, 0.55 + 0.1 * v, -0.02 + 0.1 * (v - 0.5));
      return { r: add(mid, F * 0.1 * L, 0.06 * L), l: within(rig, 'L', add(mid, -F * 0.12 * L, -0.06 * L), 0.97) };
    };
    const f1 = frame(h);
    const f2 = frame((h + 0.5) % 1);
    const fn = frame(h2);
    const hip = { x: rig.torso.right * 0.95, y: rig.torso.bottom + 0.38 * (rig.torso.top - rig.torso.bottom) };
    route(p, rig, 'R', F, k, c, [
      [0, f1.r],
      [1.4, f1.r],
      [2.0, f2.r],
      [2.25, f2.r],
      [2.75, hip],
      [4.3, hip],
      [5.0, fn.r],
    ], { hint: { x: 1, y: -0.8 } });
    const sweep = KT.armRoute(c, [
      [0, aimAt(rig, 'L', f1.l, F, { x: -1, y: -1 })],
      [1.4, aimAt(rig, 'L', f1.l, F, { x: -1, y: -1 })],
      [2.0, aimAt(rig, 'L', f2.l, F, { x: -1, y: -1 })],
      [2.3, aimAt(rig, 'L', f2.l, F, { x: -1, y: -1 })],
      [2.75, KT.straight(-2.0)],
      [3.3, KT.straight(-2.05)],
      [3.9, KT.straight(-0.2)],
      [4.35, KT.straight(-0.2)],
      [5.0, aimAt(rig, 'L', fn.l, F, { x: -1, y: -1 })],
    ]);
    KT.setArm(p, 'L', sweep, k);
    const look = span(c, 0.1, 0.4, 1.3, 1.5);
    p.headRot += F * (-0.06 * look + 0.05 * (h - 0.5) + checkWatched(c, 3.3)) * k;
    p.headRot += 0.12 * look * k;
    p.bodyRot += (F * 0.04 * span(c, 1.4, 2.0, 2.2, 2.6) + 0.06 * Math.sin(e.t * 0.7)) * k;
  },
};

const write: EmoteDef = {
  seconds: 4.2,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Autographs, one after another: signs in big loops (0–1.4) · the flourish up, held (1.4–2.1) ·
    // a toss of the hair — the head thrown back and a glint "✦" now and then (2.2–2.7) · holds the
    // notebook out to the fan (2.8–3.3) · and the next one.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    const { n, c, h } = laps(e.t, 4.2);
    const give = span(c, 2.8, 3.1, 3.3, 3.7);
    // Offered with a little dip, not pushed forward: a hand near the other shoulder would change the
    // arms' draw order mid-move.
    holdNotebook(p, rig, F, k, add(pad, F * 0.04 * L * give, -0.12 * L * give));
    const wt = n * 1.4 + Math.min(c, 1.4);
    const at = pen(rig, F, pad, wt, { line: 1.15, ret: 0.25, lines: 1, size: 1.3, width: 1.2 });
    if (c > 1.4 && c < 2.3) {
      const arm = KT.armRoute(c, [
        [1.4, aimAt(rig, 'R', at, F)],
        [1.72, KT.straight(F * 1.95)],
        [2.0, KT.straight(F * 1.95)],
        [2.3, aimAt(rig, 'R', at, F)],
      ]);
      arm.angle += F * 0.1 * KT.arch(c, 1.62, 1.9);
      KT.setArm(p, 'R', arm, k);
    } else penTo(p, rig, F, k, add(at, 0, 0.06 * L * give));
    const toss = KT.back(c, 2.2, 2.45, 1.6) * (1 - seg(c, 2.55, 2.95));
    if (h > 0.5 && e.at(n * 4.2 + 2.4)) e.fx({ kind: 'glyph', text: '✦' });
    p.headRot += F * (-0.2 + 0.24 * seg(c, 1.45, 1.8) * (1 - seg(c, 2.05, 2.35)) + 0.3 * toss - 0.08 * give) * k;
    p.bodyRot += F * (0.04 * toss - 0.03 * give) * k;
  },
};

const read: EmoteDef = {
  seconds: 5.4,
  loop: true,
  ease: 0.4,
  apply(p, e) {
    // A glossy magazine open in the left hand; the right hand fans her face, leaves off to flick a
    // page over (2.0–2.7), fans again; a check whether anyone is watching (3.9–5.0).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 5.4);
    const mag = within(rig, 'L', KT.front(rig, 'L', F, 0.9, -0.42), 0.97);
    route(p, rig, 'L', F, k, 0, [[0, mag]], { hint: { x: -1, y: -1 } });
    const fan = add(temple(rig, 'R', -0.25), F * 0.12 * L, -0.02 * L);
    const fanning = add(fan, 0.025 * L * Math.sin(e.t * TAU * 3.2), 0.03 * L * Math.sin(e.t * TAU * 3.2 + 1.2));
    const flick = span(c, 2.0, 2.3, 2.45, 2.75);
    const page = add(mag, F * 0.08 * L, 0.1 * L + 0.05 * L * KT.arch(c, 2.25, 2.5));
    // The fanning hand is drawn over the head (it is in front of her face), also down at the page,
    // where it covers nothing; there and back in joint space (IK can flip the arm on a big body).
    const fanArm = aimAt(rig, 'R', fanning, F, { x: 1, y: -0.6 });
    const pageArm = aimAt(rig, 'R', page, F, { x: 1, y: -0.6 });
    KT.setArm(p, 'R', { angle: fanArm.angle + (pageArm.angle - fanArm.angle) * flick, bend: fanArm.bend + (pageArm.bend - fanArm.bend) * flick, scale: fanArm.scale + (pageArm.scale - fanArm.scale) * flick }, k, FRONT);
    p.headRot += F * (-0.12 - 0.08 * flick + checkWatched(c, 3.9)) * k;
    p.bodyRot += 0.05 * Math.sin(e.t * 0.7) * k;
  },
};

const type: EmoteDef = {
  seconds: 4.4,
  loop: true,
  ease: 0.4,
  apply(p, e) {
    // The phone held up at her face, as for a selfie; the thumb taps, the head tilted just so; once
    // a lap the other hand touches up the hair (2.4–3.2).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 4.4);
    const tp = taps(e.t, 5, 1.3, 41);
    const selfie = add(KT.front(rig, 'R', F, 0.72, 0.18), 0, -0.02 * L * (tp.L + tp.R));
    route(p, rig, 'R', F, k, 0, [[0, selfie]], { hint: { x: 1, y: -1 } });
    // The other hand goes up to the hair by its own side, in joint space and the short way round
    // (IK "through the front" would swing it round the other way), and stays under the head.
    const hairArm = aimAt(rig, 'L', add(temple(rig, 'L', 0.2), -0.03 * L, 0), F, { x: -1, y: -0.3 });
    hairArm.angle = Math.atan2(Math.sin(hairArm.angle), Math.cos(hairArm.angle));
    const armL = KT.armRoute(c, [
      [0, KT.straight(-0.12)],
      [2.4, KT.straight(-0.12)],
      [2.72, hairArm],
      [2.95, hairArm],
      [3.3, KT.straight(-0.12)],
    ]);
    KT.setArm(p, 'L', armL, k);
    const hair = span(c, 2.4, 2.7, 2.95, 3.25);
    p.headRot += F * (0.06 + 0.02 * Math.sin(e.t * 0.9)) * k;
    p.headRot += -0.12 * k;
    dots(e, 2.2, 0.5, hair > 0.1);
  },
};

export const DIVA: ActivitySet = { build, write, read, type };
