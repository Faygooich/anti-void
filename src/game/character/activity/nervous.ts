import { seg, TAU } from '../animMath';
import type { EmoteDef, Pose } from '../CharacterAnimator';
import { FRONT, hip } from '../poseKit';
import { add, ahead, armLen, book, dots, holdBook, holdNotebook, holdPhone, KT, laps, notebook, pen, penTo, phone, ready, route, span, taps, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Нервный — timid and on edge: reaches and pulls back, looks over the shoulder, hides behind the
 * book. A fine tremble (the temperament's own jitter) never quite stops.
 */

/** The tremble of the hands: two fast sines, a few hundredths of a radian. */
function tremble(p: Pose, t: number, k: number, amount = 1): void {
  const a = 0.009 * amount * k;
  p.armL += a * Math.sin(t * TAU * 11.3);
  p.armR += a * Math.sin(t * TAU * 13.1 + 1.7);
}

/** A glance over the shoulder (back = away from where the art looks), held, and back. */
const overShoulder = (c: number, a: number, b: number) => KT.back(c, a, a + 0.22, 1.4) * (1 - seg(c, b, b + 0.3));

const build: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // 0–0.6 the right hand creeps out toward the spot · freezes · 0.8–1.0 snaps back to the chest
    // (a start) · 1.05–1.9 looks one way, then the other («можно?») · 1.9–2.95 both hands set the
    // thing down very slowly · held · 3.55–4.2 wipes the palms on the sides · back to hands at chest.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c, h, h2 } = laps(e.t, 5);
    const spot = (v: number) => KT.front(rig, 'R', F, 0.72, -0.4 + 0.2 * (v - 0.5));
    const at = spot(h);
    const halfway = KT.lerpPt(ready(rig, 'R', F, 0.3, -0.62), at, 0.65);
    const chestR = add(ahead(rig, F, 0.22, -0.38), F * 0.04 * L, 0);
    const chestL = within(rig, 'L', add(chestR, -F * 0.12 * L, -0.03 * L));
    const hipR = add(hip(rig, 'R'), F * 0.03 * L, 0);
    const hipL = hip(rig, 'L');
    const rub = (d: number) => 0.05 * L * Math.sin(Math.PI * 2 * 3 * d);
    // Hovers low under it, ready to catch (reaching up to it, near the other shoulder, it would
    // change the arms' draw order).
    const steadyL = ready(rig, 'L', F, 0.5, -0.72);
    route(p, rig, 'R', F, k, c, [
      [0, chestR],
      [0.62, halfway],
      [0.78, halfway],
      [0.98, chestR],
      [1.9, chestR],
      [2.95, at],
      [3.4, at],
      [3.75, add(hipR, 0, rub(0.25))],
      [3.9, add(hipR, 0, -rub(0.25))],
      [4.05, hipR],
      [4.6, chestR],
    ]);
    route(p, rig, 'L', F, k, c, [
      [0, chestL],
      [1.95, chestL],
      [2.95, steadyL],
      [3.4, steadyL],
      [3.75, add(hipL, 0, -rub(0.25))],
      [3.9, add(hipL, 0, rub(0.25))],
      [4.05, hipL],
      [4.6, chestL],
    ]);
    tremble(p, e.t, k, 1 - 0.6 * span(c, 2.0, 2.3, 2.9, 3.1));
    // The start: a squeeze and the head up; then the look round, one way and the other.
    const start = (d: number) => KT.back(c, 0.8 + d, 0.95 + d, 1.8) * (1 - seg(c, 1.1 + d, 1.5 + d));
    const look1 = (d: number) => span(c, 1.05 + d, 1.25 + d, 1.4 + d, 1.55 + d);
    const look2 = (d: number) => span(c, 1.5 + d, 1.7 + d, 1.8 + d, 1.95 + d);
    const careful = (d: number) => span(c, 1.9 + d, 2.3 + d, 3.0 + d, 3.4 + d);
    // The body leads, the head follows it a few frames later.
    const H = 0.07;
    p.squash += -0.035 * start(0) * k;
    p.headRot += F * (-0.1 + 0.12 * start(H) + 0.16 * look1(H) - 0.12 * look2(H) - 0.12 * careful(H) + 0.03 * (h2 - 0.5)) * k;
    p.bodyRot += F * (0.05 * start(0) + 0.04 * look1(0) - 0.03 * look2(0) - 0.06 * careful(0)) * k;
  },
};

const write: EmoteDef = {
  seconds: 5.2,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // Small tight letters (0–1.4) · the pen stops (1.4–1.7) · rubs it out (1.7–2.5) · a look over the
    // shoulder, held (2.5–3.3) · writes again (3.3–5.2).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = laps(e.t, 5.2);
    const writing = c < 1.4 ? c : c < 3.3 ? 1.4 : c - 1.9;
    const wt = n * 3.3 + writing;
    let at = pen(rig, F, pad, wt, { line: 1.1, ret: 0.25, size: 0.7, width: 0.85 });
    const erase = span(c, 1.65, 1.8, 2.4, 2.55);
    at = add(at, F * 0.045 * L * Math.sin((c - 1.7) * TAU * 4) * erase, -0.015 * L * erase);
    penTo(p, rig, F, k, at);
    tremble(p, e.t, k, 0.6);
    const freeze = span(c, 1.4, 1.5, 1.65, 1.75);
    p.headRot += F * (-0.26 + 0.1 * freeze + 0.32 * overShoulder(c, 2.56, 3.16)) * k;
    p.bodyRot += F * (-0.05 + 0.08 * overShoulder(c, 2.48, 3.06)) * k;
    p.squash += -0.02 * freeze * k;
  },
};

const read: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // The book held up in front of the face — hiding behind it. Twice a lap it comes down a little
    // and the eyes peek over it (held), then it goes back up quickly.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 5.6);
    const peek = span(c, 1.6, 1.95, 2.45, 2.6) + span(c, 4.1, 4.45, 4.85, 5.0);
    const mid = add(book(rig, F, 0.42, 0.42), 0, -0.26 * L * peek);
    // Held up at the face: the arms are drawn over the head from the start (switched while low).
    holdBook(p, rig, F, k, k, mid, { x: 0, y: 0 }, 0.18);
    if (k > 0.35) p.armLLayer = p.armRLayer = FRONT;
    tremble(p, e.t, k, 0.8);
    p.headRot += F * (-0.05 + 0.1 * peek) * k;
    p.headY += 0.02 * peek * k;
    p.squash += -0.02 * k;
  },
};

const type: EmoteDef = {
  seconds: 4.6,
  loop: true,
  ease: 0.4,
  apply(p, e) {
    // Types, stops dead (a doubt), deletes it with one quick thumb, types again; the "…" stops and
    // starts with it.
    const { rig, F, k } = e;
    const { c } = laps(e.t, 4.6);
    const doubt = span(c, 1.7, 1.8, 2.2, 2.3);
    const del = span(c, 2.3, 2.35, 2.95, 3.0);
    const tp = taps(e.t, 5.5, 1.2, 5);
    const back = Math.sin(Math.PI * ((e.t * 9) % 1)) ** 2 * del;
    const quiet = Math.max(doubt, del);
    holdPhone(p, rig, F, k, phone(rig, F), { L: tp.L * (1 - quiet), R: tp.R * (1 - quiet) + back });
    tremble(p, e.t, k);
    p.headRot += F * (-0.3 + 0.08 * doubt) * k;
    p.squash += -0.015 * k;
    dots(e, 1.7, 0.5, quiet > 0.1);
  },
};

export const NERVOUS: ActivitySet = { build, write, read, type };
