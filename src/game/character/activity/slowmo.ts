import { mix, seg } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { add, ahead, armLen, book, dots, holdBook, holdNotebook, KT, laps, notebook, pageTurn, pen, penTo, phone, route, span, taps, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Неспешный — lives in slow motion, as if under water: long, flowing moves on wide arcs; the body
 * follows the hands a moment later and the head later still. Nothing stops dead.
 */

/** A sway that follows something `lag` seconds later (a slow wave through the body). */
const later = (f: (t: number) => number, t: number, lag: number) => f(t - lag);

const build: EmoteDef = {
  seconds: 7.2,
  loop: true,
  ease: 0.9,
  apply(p, e) {
    // Tai chi of a builder. The hands hold a ball of something at the waist · carry it up and out
    // on a long arc (0.4–2.9) · set it down, slowly (2.9–3.9) · float back down on a wide circle
    // (4.1–6.6), the body and the head drifting after them.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c, h } = laps(e.t, 7.2);
    const low = ahead(rig, F, 0.42, -0.62);
    const high = ahead(rig, F, 0.78, -0.15 + 0.1 * (h - 0.5));
    const lift = (x: number) => seg(x, 0.4, 2.9) * (1 - seg(x, 4.1, 6.6));
    const u = lift(c);
    // Up on an arc bowed outward; back down on a wider, lower one.
    const goingUp = c < 3.5;
    const bow = goingUp ? 0.2 * L : -0.14 * L;
    const ball = add(KT.lerpPt(low, high, u), F * bow * Math.sin(Math.PI * u), 0.06 * L * Math.sin(Math.PI * u));
    const set = 0.05 * L * span(c, 2.9, 3.5, 3.7, 4.2);
    const r = add(ball, F * 0.1 * L, 0.07 * L - set);
    const l = within(rig, 'L', add(ball, -F * 0.1 * L, -0.07 * L - set), 0.97);
    route(p, rig, 'R', F, k, 0, [[0, r]], { hint: { x: 0.7, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, l]], { hint: { x: -0.7, y: -1 } });
    p.bodyRot += F * (-0.05 + 0.08 * later(lift, c, 0.5)) * k;
    p.headRot += F * (-0.12 + 0.12 * later(lift, c, 0.9)) * k;
    p.squash += 0.02 * later(lift, c, 0.3) * k;
  },
};

const write: EmoteDef = {
  seconds: 6.4,
  loop: true,
  ease: 0.8,
  apply(p, e) {
    // Calligraphy in slow motion: wide strokes at a third of the pace, the head floating along with
    // the line a beat behind.
    const { rig, F, k } = e;
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const wt = e.t * 0.36;
    penTo(p, rig, F, k, pen(rig, F, pad, wt, { line: 1.3, ret: 0.3, size: 1.5, width: 1.25 }));
    const P = 1.6;
    const across = (x: number) => {
      const cc = ((x % P) + P) % P;
      return cc < 1.3 ? cc / 1.3 : 1 - seg(cc, 1.3, 1.6);
    };
    p.headRot += F * (-0.24 + 0.06 * across(wt - 0.12)) * k;
    p.bodyRot += F * (-0.04 + 0.025 * across(wt - 0.2)) * k;
  },
};

const read: EmoteDef = {
  seconds: 7,
  loop: true,
  ease: 0.8,
  apply(p, e) {
    // Reads slowly down the page; the page turns over in slow motion — three seconds of it — and
    // the head floats after it.
    const { rig, F, k } = e;
    const { c } = laps(e.t, 7);
    const mid = add(book(rig, F), 0, 0.01 * armLen(rig) * Math.sin(e.t * 0.8));
    const u = c < 3.6 ? 0 : c < 5.4 ? (c - 3.6) / 1.8 : c < 5.6 ? 1 : Math.min(2, 1 + (c - 5.6) / 1.2);
    holdBook(p, rig, F, k, k, mid, pageTurn(rig, F, u));
    const down = seg(c, 0.3, 3.6) * (1 - seg(c, 3.9, 6.2));
    const follow = Math.sin(Math.PI * seg(c, 4.0, 6.4));
    p.headRot += F * (-0.14 - 0.08 * down + 0.06 * follow) * k;
    p.bodyRot += F * (0.03 * follow + 0.02 * Math.sin(e.t * 0.5)) * k;
  },
};

const type: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.8,
  apply(p, e) {
    // Every tap a slow arc of the thumb; the head drifts.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const tp = taps(e.t, 1.3, 3.2, 43);
    const at = phone(rig, F);
    route(p, rig, 'L', F, k, 0, [[0, within(rig, 'L', add(at, -F * 0.05 * L, -0.045 * L * tp.L + 0.02 * L * Math.sin(e.t * 0.7)), 0.97)]], { hint: { x: -0.4, y: -1 } });
    route(p, rig, 'R', F, k, 0, [[0, add(at, F * 0.05 * L, -0.01 * L - 0.045 * L * tp.R + 0.02 * L * Math.sin(e.t * 0.7 - 0.6))]], { hint: { x: 0.6, y: -1 } });
    p.headRot += F * (-0.26 + 0.04 * Math.sin(e.t * 0.55 - 1.2)) * k;
    p.bodyRot += F * mix(-0.04, -0.02, Math.sin(e.t * 0.5) * 0.5 + 0.5) * k;
    dots(e, 3.1, 0.9);
  },
};

export const SLOWMO: ActivitySet = { build, write, read, type };
