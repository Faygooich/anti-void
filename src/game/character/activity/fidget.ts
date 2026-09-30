import { seg, TAU } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { FRONT } from '../poseKit';
import { add, aimAt, armLen, book, dots, holdBook, holdNotebook, holdPhone, KT, laps, notebook, pageTurn, pen, penTo, phone, ready, route, span, taps } from './kit';
import type { ActivitySet } from './types';

/*
 * Суетливый — the attention jumps from thing to thing: starts, sees something — «о, смотри!» —
 * comes back, does it somewhere else; doodles in the margins, flips pages there and back, types in
 * bursts. His stance keeps the head darting about and the heels rocking underneath it all.
 */

/** Shifting from foot to foot (the torso rocks and bobs a little). */
const shift = (t: number) => Math.sin(t * TAU * 0.9);

const build: EmoteDef = {
  seconds: 4.4,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // 0.1–0.55 starts carrying something out · stops — «о, смотри!»: the arm shoots up pointing
    // somewhere else (0.6–0.75, held to 1.2, drawn over the head) · back to it (1.2–1.6) and puts it
    // down in quite another place (2.0) · shifts from foot to foot, the hands rubbing (2.2–3.6) · back.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c, h } = laps(e.t, 4.4);
    const low = ready(rig, 'R', F, 0.35, -0.8);
    const halfway = KT.front(rig, 'R', F, 0.5, -0.55);
    const elsewhere = KT.front(rig, 'R', F, 0.75, -0.3 + 0.25 * (h - 0.5));
    const rub = add(ready(rig, 'R', F, 0.2, -0.62), F * 0.03 * L * Math.sin(c * TAU * 2.4), 0);
    const aimR = (pt: { x: number; y: number }) => aimAt(rig, 'R', pt, F);
    const r = KT.armRoute(c, [
      [0, aimR(low)],
      [0.55, aimR(halfway)],
      [0.8, KT.straight(F * 1.8)],
      [1.15, KT.straight(F * 1.85)],
      [1.6, aimR(halfway)],
      [2.0, aimR(elsewhere)],
      [2.2, aimR(elsewhere)],
      [2.6, aimR(rub)],
      [3.6, aimR(rub)],
      [4.4, aimR(low)],
    ]);
    // Over the head while it points (switched while it is still low, on the way up and down).
    KT.setArm(p, 'R', r, k, c > 0.58 && c < 1.35 ? FRONT : 0);
    const rubbing = span(c, 2.3, 2.6, 3.5, 3.8);
    route(p, rig, 'L', F, k, 0, [[0, KT.lerpPt(ready(rig, 'L', F, 0.3, -0.85), add(ready(rig, 'L', F, 0.45, -0.62), -F * 0.03 * L * Math.sin(c * TAU * 2.4), 0), rubbing)]]);
    const look = KT.back(c, 0.56, 0.86, 1.3) * (1 - seg(c, 1.15, 1.45));
    const feet = shift(e.t) * rubbing;
    p.headRot += F * (-0.1 + 0.28 * look) * k;
    p.bodyRot += (0.05 * feet + F * 0.04 * look) * k;
    p.bodyY += 0.01 * Math.abs(feet) * k;
  },
};

const write: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Writes (0–1.4) · off on a thought: doodles little circles in the margin (1.5–2.5) · drums the
    // pen on the page (2.6–3.3) · writes on (3.4–5.0).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = laps(e.t, 5);
    const wt = n * 3.0 + Math.min(c, 1.4) + Math.max(0, c - 3.4);
    let at = pen(rig, F, pad, wt, { line: 0.9, ret: 0.2, size: 1.1 });
    const doodle = span(c, 1.45, 1.6, 2.4, 2.55);
    const circle = add(pad, F * L * (0.24 + 0.03 * Math.cos(c * TAU * 2.2)), L * (0.1 + 0.03 * Math.sin(c * TAU * 2.2)));
    const drum = span(c, 2.55, 2.65, 3.25, 3.4);
    const tapAt = add(pad, F * 0.12 * L, 0.16 * L - 0.035 * L * Math.max(0, Math.sin(c * TAU * 6)));
    at = KT.lerpPt(KT.lerpPt(at, circle, doodle), tapAt, drum);
    penTo(p, rig, F, k, at);
    p.headRot += F * (-0.24 + 0.04 * drum) * k;
    p.bodyRot += 0.03 * shift(e.t) * (doodle + drum) * k;
  },
};

const read: EmoteDef = {
  seconds: 4.2,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // A page forward (0.7–1.1), back again (1.4–1.8), two forward to peek at the end (2.3–3.1),
    // and reading a moment (3.2–4.2).
    const { rig, F, k } = e;
    const { c } = laps(e.t, 4.2);
    const fwd = (a: number, len: number) => seg(c, a, a + len * 0.55) + seg(c, a + len * 0.6, a + len);
    const u = fwd(0.7, 0.4) - fwd(1.4, 0.4) + fwd(2.3, 0.38) + fwd(2.72, 0.38);
    // Back through the pages is the same turn run backwards; a whole turn is u 0 → 2, which ends
    // where it started (at the hand's edge), so the count is taken modulo 2.
    const uu = ((u % 2) + 2) % 2;
    holdBook(p, rig, F, k, k, book(rig, F), pageTurn(rig, F, uu));
    p.headRot += F * (-0.16 - 0.05 * seg(c, 3.25, 3.7) * (1 - seg(c, 3.85, 4.2))) * k;
    p.bodyRot += 0.03 * shift(e.t) * k;
  },
};

const type: EmoteDef = {
  seconds: 3.6,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Types in short bursts; between them he shifts from foot to foot (the head darts about by
    // itself, as always).
    const { rig, F, k } = e;
    const tp = taps(e.t, 7.5, 0.9, 47);
    holdPhone(p, rig, F, k, phone(rig, F), tp);
    const idle = 1 - tp.on;
    p.bodyRot += 0.05 * shift(e.t) * idle * k;
    p.headRot += F * -0.22 * k;
    dots(e, 1.8, 0.5);
  },
};

export const FIDGET: ActivitySet = { build, write, read, type };
