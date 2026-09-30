import { mix, seg, TAU } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { add, ahead, armLen, book, dots, holdBook, holdNotebook, holdPhone, KT, laps, notebook, pageTurn, pen, penTo, phone, ready, route, taps, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Энергичный — everything a bit too quick and springy: a hammer in three blows, pages flying,
 * thumbs like a machine gun. One overshoot per move, never a wobble.
 */

/** A springy bob on the toes (squash only, the feet stay down). */
const bounce = (t: number, hz = 2.2) => 0.018 * Math.sin(t * TAU * hz);

const build: EmoteDef = {
  seconds: 3.2,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // The left hand holds a nail in front; the right fist winds up and drives it in: two blows and a
    // big one (0.15–1.35), then both hands dust each other off (1.45–2.05), the head snaps round to
    // the next spot (2.2–2.45, held) and the hands go there (2.55–3.2) — somewhere else each lap.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c, h, h2 } = laps(e.t, 3.2);
    const nailAt = (v: number) => within(rig, 'L', KT.front(rig, 'L', F, 0.95, -0.52 + 0.3 * (v - 0.5)), 0.95);
    const nail = nailAt(h);
    const next = nailAt(h2);
    const fist = (n: typeof nail) => add(n, F * 0.1 * L, 0.1 * L);
    const clap = within(rig, 'L', ahead(rig, F, 0.5, -0.42), 0.95);
    const wind = KT.straight(F * 2.3);
    const big = KT.straight(F * 2.55);
    route(p, rig, 'R', F, k, c, [
      [0, fist(nail)],
      [0.2, wind],
      [0.33, fist(nail)],
      [0.45, fist(nail)],
      [0.65, wind],
      [0.78, fist(nail)],
      [0.9, fist(nail)],
      [1.2, big],
      [1.34, fist(nail)],
      [1.52, fist(nail)],
      [1.68, add(clap, F * 0.06 * L, 0.02 * L)],
      [1.82, add(clap, F * 0.02 * L, -0.02 * L)],
      [1.96, add(clap, F * 0.07 * L, 0.02 * L)],
      [2.1, add(clap, F * 0.03 * L, 0)],
      [2.5, ready(rig, 'R', F, 0.45, -0.7)],
      [3.2, fist(next)],
    ]);
    route(p, rig, 'L', F, k, c, [
      [0, nail],
      [1.52, nail],
      [1.68, add(clap, -F * 0.05 * L, 0)],
      [1.82, add(clap, 0, 0.02 * L)],
      [1.96, add(clap, -F * 0.06 * L, -0.01 * L)],
      [2.1, add(clap, -F * 0.03 * L, 0)],
      [2.5, ready(rig, 'L', F, 0.45, -0.7)],
      [3.2, next],
    ]);
    // Each blow lands with the whole body: a small bow and a squat.
    const blow = KT.arch(c, 0.27, 0.47) + KT.arch(c, 0.72, 0.92) + 1.4 * KT.arch(c, 1.28, 1.52);
    p.bodyRot += F * (-0.06 * blow - 0.04) * k;
    p.squash += (-0.025 * blow + bounce(e.t) * seg(c, 1.4, 1.6) * (1 - seg(c, 2.9, 3.2))) * k;
    const snap = KT.back(c, 2.18, 2.45, 1.6) * (1 - seg(c, 2.9, 3.2));
    p.headRot += F * (-0.2 * (1 - seg(c, 1.4, 1.7) * (1 - seg(c, 2.9, 3.2))) + 0.12 * snap * (h2 - 0.5) * 2 + 0.03 * blow) * k;
  },
};

const write: EmoteDef = {
  seconds: 3.6,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // Two quick lines in big loops (0.8 s each), then a sweeping underline on an arc under them
    // (2.0–2.45) and a jab of a full stop (2.6); bouncing on the toes all along.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = laps(e.t, 3.6);
    const wt = n * 1.9 + Math.min(c, 1.9);
    let at = pen(rig, F, pad, wt, { line: 0.78, ret: 0.17, lines: 2, size: 1.35, width: 1.15 });
    const under = seg(c, 1.95, 2.45);
    const swoop = { x: pad.x + F * L * (0.0 + 0.24 * under), y: pad.y + L * (0.07 - 0.03 * Math.sin(Math.PI * under)) };
    const toSwoop = seg(c, 1.9, 2.0) * (1 - seg(c, 2.45, 2.6));
    const dot = add(pad, F * 0.26 * L, 0.1 * L - 0.03 * L * KT.arch(c, 2.55, 2.7));
    const toDot = seg(c, 2.45, 2.58) * (1 - seg(c, 3.25, 3.6));
    at = KT.lerpPt(KT.lerpPt(at, swoop, toSwoop), dot, toDot);
    penTo(p, rig, F, k, at);
    p.headRot += F * (-0.27 + 0.05 * KT.arch(c, 2.6, 3.3)) * k;
    p.bodyRot += F * (-0.05 + 0.03 * KT.arch(c, 1.95, 2.5)) * k;
    p.squash += bounce(e.t, 2.4) * k;
  },
};

const read: EmoteDef = {
  seconds: 2.4,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // Speed reading: the eyes race down the page (four quick steps), the page flies over (1.75–2.2);
    // now and then an «ага!» — a sharp nod and a "!".
    const { rig, F, k } = e;
    const { n, c, h } = laps(e.t, 2.4);
    const mid = book(rig, F);
    const u = c < 1.75 ? 0 : c < 2.02 ? (c - 1.75) / 0.27 : c < 2.08 ? 1 : 1 + (c - 2.08) / 0.3;
    holdBook(p, rig, F, k, k, add(mid, 0, 0.012 * armLen(rig) * Math.sin(e.t * TAU * 2.2)), pageTurn(rig, F, Math.min(2, u)));
    let line = 0;
    for (let i = 1; i < 5; i++) line += seg(c, i * 0.36 - 0.12, i * 0.36);
    const top = seg(c, 1.75, 2.25);
    const aha = h > 0.62 ? KT.back(c, 1.4, 1.55, 1.8) * (1 - seg(c, 1.62, 1.8)) : 0;
    if (h > 0.62 && e.at(n * 2.4 + 1.45)) e.fx({ kind: 'glyph', text: '!' });
    p.headRot += F * (-0.16 - 0.035 * line * (1 - top) - 0.14 * aha) * k;
    p.squash += (bounce(e.t) + 0.02 * aha) * k;
  },
};

const type: EmoteDef = {
  seconds: 2,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // Thumbs like a machine gun in long bursts, bouncing to it.
    const { rig, F, k } = e;
    const tp = taps(e.t, 9, 1.1, 3);
    holdPhone(p, rig, F, k, phone(rig, F, 0.52, -0.6), tp, 0.03);
    p.headRot += F * (-0.28 + 0.02 * Math.sin(e.t * TAU * 1.1)) * k;
    p.bodyRot += F * mix(-0.04, -0.02, tp.on) * k;
    p.squash += bounce(e.t, 2.6) * k;
    dots(e, 1.5, 0.4);
  },
};

export const ENERGETIC: ActivitySet = { build, write, read, type };
