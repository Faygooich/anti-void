import { seg } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { chest, face, FRONT } from '../poseKit';
import { add, aimAt, armLen, dots, holdNotebook, holdPhone, KT, laps, notebook, pen, penTo, phone, route, span, taps, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Трагик — a tragedy over every trifle: the back of the hand to the brow, an arm flung out at
 * fate, both hands pressed to the heart, the head thrown back with a sigh.
 */

const build: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // 0–0.5 the back of the hand to the brow, the head thrown back — «нет, не то!» (held to 1.3) ·
    // 1.3–1.75 the arm flung out and up at the right place — «туда!» (held) · 2.6–3.2 both hands to
    // the heart, a sigh, the head tilted (held to 4.2) · 4.3–5.6 the arms open, and to the brow again.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c, h } = laps(e.t, 5.6);
    const brow = face(rig, F, 0.16, 0.08);
    const heart = chest(rig, F);
    const openR = KT.straight(F * 0.9);
    const fling = KT.straight(F * (2.05 + 0.2 * h));
    const r = KT.armRoute(c, [
      [0, aimAt(rig, 'R', brow, F, { x: 0.9, y: -0.6 })],
      [1.3, aimAt(rig, 'R', brow, F, { x: 0.9, y: -0.6 })],
      [1.75, fling],
      [2.5, fling],
      [3.15, aimAt(rig, 'R', add(heart, F * 0.04 * L, 0.03 * L), F, { x: 1, y: -1 })],
      [4.2, aimAt(rig, 'R', add(heart, F * 0.04 * L, 0.03 * L), F, { x: 1, y: -1 })],
      [4.8, openR],
      [5.6, aimAt(rig, 'R', brow, F, { x: 0.9, y: -0.6 })],
    ]);
    r.angle += F * 0.12 * KT.arch(c, 1.6, 1.95);
    KT.setArm(p, 'R', r, k, FRONT);
    // While the right hand is on the heart the left one opens out at its side — the two never
    // meet at the chest (they would change their draw order right over each other).
    const toHeart = span(c, 2.6, 3.2, 4.2, 4.8);
    const armL = KT.armRoute(toHeart, [[0, aimAt(rig, 'L', KT.front(rig, 'L', F, 0.2, -0.9), F)], [1, KT.straight(-0.85)]]);
    KT.setArm(p, 'L', armL, k);
    // Woeful from the end of the last lap on (and from the very start), till the arm flies out.
    const woe = 1 - seg(c, 1.2, 1.5) + seg(c, 5.2, 5.6);
    const there = span(c, 1.38, 1.8, 2.45, 2.8);
    const sigh = KT.arch(c, 2.7, 4.2);
    p.headRot += (F * (0.22 * woe + 0.1 * there - 0.06) - 0.14 * sigh) * k;
    p.bodyRot += F * (0.05 * woe - 0.07 * there) * k;
    p.squash += 0.05 * sigh * k;
  },
};

const write: EmoteDef = {
  seconds: 6,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // A tragic letter in big quill strokes (0–2.9) · the notebook pressed to the heart, the eyes to
    // the sky, a sigh (2.9–4.3) · a tear wiped from the cheek (4.4–5.1) · back to the page.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    const { n, c } = laps(e.t, 6);
    const hug = span(c, 2.9, 3.35, 4.2, 4.6);
    const heart = chest(rig, F);
    holdNotebook(p, rig, F, k, KT.lerpPt(pad, within(rig, 'L', add(heart, 0, -0.06 * L)), hug));
    if (hug > 0.4) p.armLLayer = FRONT;
    const wt = n * 2.9 + Math.min(c, 2.9);
    const at = pen(rig, F, pad, wt, { line: 1.25, ret: 0.2, lines: 2, size: 1.5, width: 1.2 });
    const tear = span(c, 4.4, 4.65, 4.85, 5.15);
    if (c > 2.9 && c < 5.4) {
      // To the heart, then a tear wiped from the cheek, in joint space (IK aimed at the cheek from
      // below would flip the arm over the shoulder).
      // While the notebook is pressed to the heart this hand rests down by the side (at the chest
      // the two would change their draw order over each other), then wipes the tear.
      const onHeart = KT.straight(0.3);
      const cheek = (dy: number) => aimAt(rig, 'R', add(face(rig, F, -0.12, 0.18), 0, dy * L), F, { x: 1, y: -0.2 });
      const arm = KT.armRoute(c, [
        [2.9, aimAt(rig, 'R', at, F)],
        [3.35, onHeart],
        [4.3, onHeart],
        [4.65, cheek(0)],
        [4.9, cheek(-0.06)],
        [5.4, aimAt(rig, 'R', at, F)],
      ]);
      // Over the head from the start of the move till it is back down at the page.
      KT.setArm(p, 'R', arm, k, c > 4.35 && c < 5.3 ? FRONT : 0);
    } else penTo(p, rig, F, k, at);
    const sigh = KT.arch(c, 3.0, 4.4);
    p.headRot += F * (-0.22 + 0.4 * hug - 0.1 * tear) * k;
    p.squash += 0.05 * sigh * k;
  },
};

const read: EmoteDef = {
  seconds: 6.4,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // Reads aloud: the book held out in the left hand, the right arm declaiming — up (0.8–1.3,
    // held), half down, higher still (3.0–3.4, held), down — and a great sigh with the head thrown
    // back (4.8–5.8).
    const { rig, F, k } = e;
    const { c } = laps(e.t, 6.4);
    route(p, rig, 'L', F, k, 0, [[0, within(rig, 'L', KT.front(rig, 'L', F, 0.95, -0.3))]], { hint: { x: -0.6, y: -1 } });
    const r = KT.armRoute(c, [
      [0, KT.straight(F * 1.2)],
      [0.8, KT.straight(F * 1.2)],
      [1.3, KT.straight(F * 1.95)],
      [2.0, KT.straight(F * 1.95)],
      [2.5, KT.straight(F * 1.5)],
      [3.0, KT.straight(F * 1.5)],
      [3.45, KT.straight(F * 2.3)],
      [4.2, KT.straight(F * 2.3)],
      [5.0, KT.straight(F * 1.2)],
    ]);
    r.angle += F * 0.08 * (KT.arch(c, 1.2, 1.5) + KT.arch(c, 3.35, 3.65));
    KT.setArm(p, 'R', r, k);
    const sigh = KT.arch(c, 4.8, 5.9);
    const declaim = span(c, 0.9, 1.4, 4.2, 4.8);
    p.headRot += F * (-0.1 + 0.14 * declaim + 0.22 * sigh) * k;
    p.bodyRot += F * (0.03 * declaim + 0.05 * sigh) * k;
    p.squash += 0.05 * sigh * k;
  },
};

const type: EmoteDef = {
  seconds: 5.4,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // Types (0–2.1) · clutches his heart, the head thrown back, a sigh (2.2–3.4, held) · types on.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 5.4);
    const clutch = span(c, 2.2, 2.55, 3.4, 3.8);
    const tp = taps(e.t, 4.5, 1.4, 37);
    holdPhone(p, rig, F, k, phone(rig, F), { L: tp.L * (1 - clutch), R: tp.R * (1 - clutch) });
    route(p, rig, 'R', F, k * clutch, 0, [[0, add(chest(rig, F), F * 0.05 * L, 0.03 * L)]], { hint: { x: 1, y: -1 }, layer: FRONT });
    const sigh = KT.arch(c, 2.25, 3.6);
    p.headRot += F * (-0.28 + 0.46 * clutch) * k;
    p.squash += 0.05 * sigh * k;
    dots(e, 2.2, 0.6, clutch > 0.05);
  },
};

export const TRAGIC: ActivitySet = { build, write, read, type };
