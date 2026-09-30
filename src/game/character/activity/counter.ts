import { seg, TAU } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import * as KC from '../emoteKit/counter';
import { add, armLen, book, dots, holdBook, holdNotebook, holdPhone, KT, laps, notebook, pageTurn, pen, penTo, phone, route, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Счётчик — counts everything, and everything goes in three: РАЗ-два-три. His stance keeps the
 * metronome head going; the loops sway in three-four time on top and let digits rise over the
 * head at the moments that count.
 */

/** Three-four time: the phase of the bar (0..1) and a swell on its first beat. */
const waltz = (t: number, bar: number) => {
  const u = (((t / bar) % 1) + 1) % 1;
  return { u, one: (0.5 + 0.5 * Math.cos(TAU * u)) ** 2, sway: Math.sin(TAU * u) };
};

const build: EmoteDef = {
  seconds: 4.5,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Measures by eye: the right arm straight out, thumb up, head tipped to sight along it; one bar
    // (1.5 s) per thing — the arm steps to it on РАЗ and holds, a digit rises: 1, 2, 3 · then back
    // to the first spot for the next count. The body sways in three.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { n, c } = laps(e.t, 4.5);
    const spots = [1.35, 1.6, 1.85];
    const arm = KT.armRoute(c, [
      [0, KT.straight(F * spots[0]!)],
      [1.25, KT.straight(F * spots[0]!)],
      [1.5, KT.straight(F * spots[1]!)],
      [2.75, KT.straight(F * spots[1]!)],
      [3.0, KT.straight(F * spots[2]!)],
      [4.1, KT.straight(F * spots[2]!)],
      [4.5, KT.straight(F * spots[0]!)],
    ]);
    arm.angle += F * 0.05 * (KC.pulse(c, 1.5, 1.58, 1.8) + KC.pulse(c, 3.0, 3.08, 3.3));
    KT.setArm(p, 'R', arm, k);
    // The left hand counts on its fingers at the chest: a little lift on each count.
    const counts = KT.arch(c, 0.05, 0.3) + KT.arch(c, 1.5, 1.75) + KT.arch(c, 3.0, 3.25);
    route(p, rig, 'L', F, k, 0, [[0, within(rig, 'L', add(KT.front(rig, 'L', F, 0.7, -0.55), 0, 0.04 * L * counts), 0.97)]], { hint: { x: -1, y: -1 } });
    for (const [i, at] of [0.1, 1.55, 3.05].entries()) if (e.at(n * 4.5 + at)) e.fx({ kind: 'glyph', text: String(i + 1) });
    const w = waltz(e.t, 1.5);
    p.bodyRot += (0.06 * w.sway + F * 0.03) * k;
    p.headRot += F * (0.04 + 0.03 * w.one) * k;
  },
};

const write: EmoteDef = {
  seconds: 4.8,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Writes a column of figures, three short lines (0–2.4) · runs the pen tip back up them, a tap on
    // each (2.5–3.4) · writes the sum under a line (3.5–4.6), an "=" rising; now and then a "+".
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c, h } = laps(e.t, 4.8);
    const wt = n * 2.4 + Math.min(c, 2.4);
    let at = pen(rig, F, pad, wt, { line: 0.6, ret: 0.2, lines: 3, size: 0.8, width: 0.55 });
    const check = seg(c, 2.4, 2.55) * (1 - seg(c, 3.35, 3.5));
    const row = seg(c, 2.6, 2.75) + seg(c, 2.9, 3.05);
    const tap = 0.02 * L * (KT.arch(c, 2.55, 2.68) + KT.arch(c, 2.85, 2.98) + KT.arch(c, 3.15, 3.28));
    const tip = add(pad, F * 0.04 * L, L * (0.15 - 0.06 + 0.03 * row) - tap);
    const sum = add(pad, F * L * (0.02 + 0.1 * seg(c, 3.55, 4.4)), L * (0.15 - 0.12) + 0.015 * L * Math.sin(c * TAU * 5) * seg(c, 3.55, 3.7) * (1 - seg(c, 4.3, 4.4)));
    const summing = seg(c, 3.45, 3.55) * (1 - seg(c, 4.5, 4.8));
    at = KT.lerpPt(KT.lerpPt(at, tip, check), sum, summing);
    penTo(p, rig, F, k, at);
    if (e.at(n * 4.8 + 4.35)) e.fx({ kind: 'glyph', text: '=' });
    if (h > 0.6 && e.at(n * 4.8 + 1.2)) e.fx({ kind: 'glyph', text: '+' });
    p.headRot += F * (-0.24 + 0.03 * waltz(e.t, 1.2).one) * k;
  },
};

const read: EmoteDef = {
  seconds: 4.5,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Follows the line with a finger in three counts, a nod on each РАЗ; the page turns every
    // third bar.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 4.5);
    const mid = book(rig, F);
    const bars = Math.floor(c / 1.2);
    const inBar = c - bars * 1.2;
    const turning = c > 3.6;
    const u = turning ? Math.min(2, ((c - 3.6) / 0.9) * 2) : 0;
    holdBook(p, rig, F, k, k, mid, pageTurn(rig, F, u));
    // The right hand's finger steps along the line on the beats — РАЗ, два, три — and goes back to
    // the start of the next line down in the last fifth of the bar.
    const back = seg(inBar, 1.0, 1.2);
    const along = ((seg(inBar, 0.4, 0.52) + seg(inBar, 0.8, 0.92)) / 2) * (1 - back);
    const row = bars + back;
    if (!turning) {
      const finger = add(mid, F * L * (-0.1 + 0.18 * along), 0.06 * L - 0.04 * L * row + 0.02 * L * Math.sin(Math.PI * back));
      route(p, rig, 'R', F, k * seg(c, 0, 0.3) * (1 - seg(c, 3.45, 3.6)), 0, [[0, finger]]);
    }
    const w = waltz(e.t, 1.2);
    p.headRot += F * (-0.18 - 0.05 * w.one) * k;
    p.bodyRot += 0.03 * w.sway * k;
  },
};

const type: EmoteDef = {
  seconds: 3.6,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Types in waltz time: tap-tap-tap, the first of each three harder; the body sways with it.
    const { rig, F, k } = e;
    const beat = 0.3;
    const i = Math.floor(e.t / beat);
    const u = e.t / beat - i;
    const strong = i % 3 === 0 ? 1.4 : 0.8;
    const press = Math.sin(Math.PI * Math.min(1, u / 0.6)) ** 2 * strong;
    holdPhone(p, rig, F, k, phone(rig, F), { L: i % 2 ? 0 : press, R: i % 2 ? press : 0 });
    const w = waltz(e.t, 0.9);
    p.bodyRot += (0.04 * w.sway + F * -0.03) * k;
    p.headRot += F * (-0.24 - 0.04 * w.one) * k;
    dots(e, 1.8, 0.45);
  },
};

export const COUNTER: ActivitySet = { build, write, read, type };
