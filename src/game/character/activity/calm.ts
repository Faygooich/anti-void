import { mix, seg } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { add, aimAt, armLen, book, dots, holdBook, holdNotebook, holdPhone, KT, lap, notebook, pageTurn, pen, penTo, phone, ready, span, taps } from './kit';
import type { ActivitySet } from './types';

/*
 * Спокойный — the manner every other set is measured against, and the one a temperament without
 * a set of its own plays: unhurried, soft, nothing wobbles twice.
 */

const build: EmoteDef = {
  seconds: 4.6,
  loop: true,
  ease: 0.55,
  apply(p, e) {
    // A lap of 4.6 s: 0.1–0.55 bends to pick a thing up (low, in front) · holds the grip · 0.75–1.55
    // carries it up on an arc, the other hand comes to steady it · 1.55–2.05 sets it down (a small
    // press, held) · 2.05–2.5 hands off, leans back and admires it, held to 3.1 · a nod · 3.1–3.9 back
    // to the ready pose. Where it goes varies from lap to lap.
    const { rig, F, k } = e;
    const { c, h } = lap(e.t, 4.6);
    const readyR = ready(rig, 'R', F);
    const readyL = ready(rig, 'L', F);
    const pick = KT.front(rig, 'R', F, 0.5, -1.02);
    const place = KT.front(rig, 'R', F, 0.85, -0.12 + 0.24 * (h - 0.5));
    const pressed = add(place, 0, -0.05 * armLen(rig));
    const off = KT.front(rig, 'R', F, 0.5, -0.62);
    const hintR = { x: 0.7, y: -1 };
    const aimR = (pt: { x: number; y: number }) => aimAt(rig, 'R', pt, F, hintR);
    const r = KT.armRoute(c, [
      [0, aimR(readyR)],
      [0.55, aimR(pick)],
      [0.75, aimR(pick)],
      [1.15, aimR(add(KT.lerpPt(pick, place, 0.5), F * 0.18 * armLen(rig), 0.12 * armLen(rig)))],
      [1.55, aimR(place)],
      [1.8, aimR(pressed)],
      [2.05, aimR(pressed)],
      [2.5, aimR(off)],
      [3.1, aimR(off)],
      [3.9, aimR(readyR)],
    ]);
    KT.setArm(p, 'R', r, k);
    // The other hand comes to steady the thing while it is carried and set down.
    const steady = add(place, -F * 0.12 * armLen(rig), -0.04 * armLen(rig));
    const hintL = { x: -0.5, y: -1 };
    const aimL = (pt: { x: number; y: number }) => aimAt(rig, 'L', pt, F, hintL);
    const l = KT.armRoute(c, [
      [0, aimL(readyL)],
      [0.9, aimL(readyL)],
      [1.5, aimL(steady)],
      [2.1, aimL(steady)],
      [2.55, aimL(add(readyL, F * 0.1 * armLen(rig), 0.15 * armLen(rig)))],
      [3.1, aimL(add(readyL, F * 0.1 * armLen(rig), 0.15 * armLen(rig)))],
      [3.95, aimL(readyL)],
    ]);
    KT.setArm(p, 'L', l, k);
    const bend = span(c, 0.1, 0.6, 0.8, 1.5);
    const admire = span(c, 2.05, 2.55, 3.1, 3.8);
    p.bodyRot += F * (-0.24 * bend + 0.07 * admire) * k;
    const look = span(c, 0.18, 0.7, 0.85, 1.6);
    const watch = span(c, 1.2, 1.6, 1.9, 2.25);
    p.headRot += F * (-0.16 * look + 0.06 * watch + 0.1 * span(c, 2.12, 2.65, 3.1, 3.7) - 0.08 * KT.arch(c, 3.15, 3.5)) * k;
    p.squash += (-0.02 * bend + 0.015 * admire) * k;
  },
};

const write: EmoteDef = {
  seconds: 5.9,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // The notebook in the left hand, head bowed over it; three lines in neat loops (1.3 s each and a
    // quick return), then a pause to think: the pen lifts, the head comes up (held), two taps of the
    // pen on the page, and on to the next three lines.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c, h } = lap(e.t, 5.9);
    const writeT = n * 4.74 + Math.min(c, 4.74);
    const at = pen(rig, F, pad, writeT);
    const think = span(c, 4.74, 5.0, 5.55, 5.9);
    const tap = 0.012 * L * (KT.arch(c, 5.2, 5.32) + KT.arch(c, 5.36, 5.48));
    const lifted = add(at, -F * 0.03 * L, 0.07 * L * think - tap);
    penTo(p, rig, F, k, lifted);
    const glance = 0.02 * (h - 0.5) * think;
    p.headRot += F * (-0.28 + 0.015 * Math.sin(writeT * 0.9) + 0.18 * seg(c, 4.8, 5.15) * (1 - seg(c, 5.45, 5.85)) + glance) * k;
    p.bodyRot += F * (-0.05 + 0.025 * think) * k;
  },
};

const read: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.55,
  apply(p, e) {
    // An open book in both hands. The eyes go down the page a line at a time (small eased nods, the
    // head held between them), then the right hand turns the page — up, over, back under a flatter
    // arc — while the head goes back up to the top of the new page.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = lap(e.t, 5.6);
    const bob = 0.006 * Math.sin(e.t * 1.3);
    const mid = add(book(rig, F), 0, bob * L);
    const u = c < 4.2 ? 0 : c < 4.9 ? (c - 4.2) / 0.7 : c < 5.02 ? 1 : 1 + (c - 5.02) / 0.5;
    holdBook(p, rig, F, k, k, mid, pageTurn(rig, F, Math.min(2, u)));
    let line = 0;
    for (let i = 1; i < 6; i++) line += seg(c, i * 0.72 - 0.25, i * 0.72);
    const top = seg(c, 4.3, 5.2);
    p.headRot += F * (-0.17 - 0.026 * line * (1 - top) + 0.05 * KT.arch(c, 4.3, 5.1)) * k;
    p.bodyRot += F * (-0.03 + 0.015 * Math.sin(e.t * 0.7)) * k;
  },
};

const type: EmoteDef = {
  seconds: 6.4,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // A phone in both hands at the belly, head bowed; thumbs tap in words and pauses. Once a lap the
    // head comes up for a look around (typing stops, held), then goes back down.
    const { rig, F, k } = e;
    const { c, h } = lap(e.t, 6.4);
    const up = span(c, 4.3, 4.65, 5.25 + 0.3 * h, 5.7 + 0.3 * h);
    const tp = taps(e.t, 5.5, 1.4);
    const quiet = 1 - up;
    holdPhone(p, rig, F, k, phone(rig, F, 0.25, -0.9 + 0.05 * up), { L: tp.L * quiet, R: tp.R * quiet });
    p.headRot += F * (-0.3 + 0.26 * up + 0.012 * Math.sin(e.t * 2.1)) * k;
    p.bodyRot += F * mix(-0.05, 0, up) * k;
    dots(e, 2.2, 0.6, up > 0.2);
  },
};

export const CALM: ActivitySet = { build, write, read, type };
