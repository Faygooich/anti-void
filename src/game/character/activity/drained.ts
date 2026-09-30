import { mix, seg } from '../animMath';
import type { EmoteDef, Pose } from '../CharacterAnimator';
import { face, FRONT } from '../poseKit';
import { add, armLen, book, dots, holdBook, holdNotebook, holdPhone, KT, laps, notebook, pageTurn, pen, phone, route, span, taps, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Выжатый — no strength left for any of it: bent over, the head hanging, every move an effort and
 * every pause a long breath out. His stance sinks the head and jerks it back up; the loops set the
 * head themselves.
 */

const head = (p: Pose, F: number, rot: number, k: number) => {
  p.headRot = mix(p.headRot, F * rot, k);
};

const build: EmoteDef = {
  seconds: 5.4,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // 0.3–2.2 leans into something heavy and pushes it along with both hands, slowly · 2.2–2.8 lets
    // go and straightens up, hands dropping · 2.9–3.7 wipes his brow with the back of the hand ·
    // 3.8–4.6 a long breath out · 4.6–5.4 back to pushing.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 5.4);
    const push = seg(c, 0.6, 2.0);
    const handR = add(KT.front(rig, 'R', F, 0.72, -0.4), F * 0.08 * L * push, 0);
    const handL = within(rig, 'L', add(handR, -F * 0.16 * L, -0.03 * L), 0.97);
    const hangR = KT.front(rig, 'R', F, 0.12, -0.97);
    const hangL = KT.front(rig, 'L', F, 0.12, -0.97);
    const brow = face(rig, F, 0.16, 0.05);
    route(p, rig, 'R', F, k, c, [
      [0, KT.front(rig, 'R', F, 0.72, -0.4)],
      [2.2, handR],
      [2.75, hangR],
      [2.85, hangR],
      [3.2, brow],
      [3.5, add(brow, -F * 0.12 * L, 0)],
      [4.05, hangR],
      [4.7, hangR],
      [5.4, KT.front(rig, 'R', F, 0.72, -0.4)],
    ], { layer: c > 2.95 && c < 3.98 ? FRONT : 0 });
    route(p, rig, 'L', F, k, c, [
      [0, within(rig, 'L', add(KT.front(rig, 'R', F, 0.72, -0.4), -F * 0.16 * L, -0.03 * L), 0.97)],
      [2.2, handL],
      [2.8, hangL],
      [4.7, hangL],
      [5.4, within(rig, 'L', add(KT.front(rig, 'R', F, 0.72, -0.4), -F * 0.16 * L, -0.03 * L), 0.97)],
    ]);
    // Leaning into it from the end of the last lap on (and from the very start).
    const effort = 1 - seg(c, 2.1, 2.7) + seg(c, 4.9, 5.4);
    const exhale = KT.arch(c, 4.0, 4.95);
    p.bodyRot += F * (-0.17 * effort - 0.04) * k;
    head(p, F, -0.2 - 0.12 * effort - 0.14 * exhale + 0.08 * span(c, 2.9, 3.2, 3.5, 3.9), k);
    p.squash += (-0.03 * effort - 0.04 * exhale) * k;
  },
};

const write: EmoteDef = {
  seconds: 6,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // Hunched over the notebook, the pen barely moving (0–4.0) · rubs his eyes with the back of the
    // pen hand (4.0–5.2) · back to it.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F, 0.5, -1.08);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = laps(e.t, 6);
    const wt = n * 4.2 + (c < 4.0 ? c : c < 5.2 ? 4.0 : 4.0 + (c - 5.2) * 0.25);
    const at = pen(rig, F, pad, wt, { line: 2.0, ret: 0.5, size: 0.6, width: 0.7 });
    const eyes = face(rig, F, 0.02, 0.02);
    const rub = add(eyes, F * 0.03 * L * Math.sin((c - 4.4) * 11), 0.02 * L * Math.cos((c - 4.4) * 11));
    const toEyes = span(c, 4.0, 4.4, 4.95, 5.35);
    route(p, rig, 'R', F, k, 0, [[0, KT.lerpPt(at, rub, toEyes)]], { layer: toEyes > 0.02 ? FRONT : 0 });
    head(p, F, -0.36 + 0.14 * toEyes, k);
    p.bodyRot += F * (-0.13 + 0.05 * toEyes) * k;
    p.squash += -0.02 * k;
  },
};

const read: EmoteDef = {
  seconds: 6.2,
  loop: true,
  ease: 0.55,
  apply(p, e) {
    // The book down at the waist, the head hanging over it; the page turned with an effort
    // (3.2–4.4, the hand heavy on the way over) · a long breath out (4.8–5.8).
    const { rig, F, k } = e;
    const { c } = laps(e.t, 6.2);
    const mid = book(rig, F, 0.28, -1.02);
    const u = c < 3.2 ? 0 : c < 4.0 ? (c - 3.2) / 0.8 : c < 4.1 ? 1 : 1 + (c - 4.1) / 0.5;
    holdBook(p, rig, F, k, k, mid, pageTurn(rig, F, Math.min(2, u)), 0.18);
    const exhale = KT.arch(c, 4.8, 5.9);
    head(p, F, -0.38 - 0.08 * exhale + 0.06 * KT.arch(c, 3.2, 4.2), k);
    p.bodyRot += F * (-0.09 - 0.03 * exhale) * k;
    p.squash += (-0.02 - 0.035 * exhale) * k;
  },
};

const type: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // The phone down at the waist, the head hanging; one finger pokes now and then.
    const { rig, F, k } = e;
    const tp = taps(e.t, 2.2, 2.4, 29);
    holdPhone(p, rig, F, k, phone(rig, F, 0.22, -0.98), { L: 0, R: tp.L + tp.R }, 0.035);
    head(p, F, -0.4 + 0.02 * Math.sin(e.t * 0.9), k);
    p.bodyRot += F * -0.08 * k;
    p.squash += -0.025 * k;
    dots(e, 3.4, 0.8);
  },
};

export const DRAINED: ActivitySet = { build, write, read, type };
