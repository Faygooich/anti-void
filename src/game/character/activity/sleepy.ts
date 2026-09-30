import { clamp01, mix, seg } from '../animMath';
import type { EmoteDef, Pose } from '../CharacterAnimator';
import { add, armLen, book, dots, holdBook, holdNotebook, holdPhone, KT, laps, notebook, pageTurn, pen, penTo, phone, ready, route, span, taps } from './kit';
import type { ActivitySet } from './types';

/*
 * Соня — falls asleep over anything: the work slows down, the head sinks, a "z", a start — and on.
 * Her stance tips the head back onto an invisible pillow, so the loops set the head, not add to it.
 */

/** The head's tilt, blended in (her own idle tilt would otherwise stay under it). */
const head = (p: Pose, F: number, rot: number, k: number) => {
  p.headRot = mix(p.headRot, F * rot, k);
};

/** Waking with a start: the head snaps up past where it goes, once. */
const start = (c: number, at: number) => KT.back(c, at, at + 0.18, 2.2) - seg(c, at + 0.18, at + 0.5);

const build: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // 0.2–1.0 lifts a thing slowly · nods off halfway (1.0–2.4): the hand sags, the head drops, a
    // "z" · 2.45 wakes with a start · 2.6–3.1 sets it down · 3.8–5.2 back to the ready pose, slowly.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { n, c, h } = laps(e.t, 5.6);
    const low = ready(rig, 'R', F, 0.4, -0.85);
    const place = KT.front(rig, 'R', F, 0.7, -0.3 + 0.1 * (h - 0.5));
    const mid = KT.lerpPt(low, place, 0.55);
    route(p, rig, 'R', F, k, c, [
      [0, low],
      [1.0, mid],
      [2.4, add(mid, 0, -0.1 * L)],
      [2.58, add(mid, 0, 0.03 * L)],
      [3.1, place],
      [3.7, place],
      [5.2, low],
    ]);
    const doze = seg(c, 1.0, 2.2) * (1 - seg(c, 2.45, 2.6));
    if (e.at(n * 5.6 + 1.7)) e.fx({ kind: 'glyph', text: 'z' });
    head(p, F, -0.14 - 0.3 * doze + 0.12 * start(c, 2.45), k);
    p.bodyRot += F * (-0.03 - 0.06 * doze) * k;
    p.squash += (-0.02 * doze + 0.012 * Math.sin(e.t * 1.1)) * k;
  },
};

const write: EmoteDef = {
  seconds: 6.4,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // Writes slower and slower (0–3.0) while the head sinks onto the notebook · asleep on it, the pen
    // resting (3.0–4.7), a "z" · wakes with a start (4.7) · writes on at the old pace.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = laps(e.t, 6.4);
    // The pen's own clock: full speed, slowing to a stop by 3.0, stopped, full speed after 4.7.
    const slow = (x: number) => x - (x * x) / 3.6;
    const f = c < 1.2 ? c : c < 3.0 ? 1.2 + slow(c - 1.2) : c < 4.7 ? 2.1 : 2.1 + (c - 4.7);
    const wt = n * 3.8 + f;
    const asleep = seg(c, 2.6, 3.1) * (1 - seg(c, 4.7, 4.85));
    penTo(p, rig, F, k, add(pen(rig, F, pad, wt, { line: 1.4, ret: 0.3 }), 0, -0.05 * L * asleep));
    const sink = clamp01((c - 0.8) / 2.2) ** 2 * (1 - seg(c, 4.7, 4.85));
    if (e.at(n * 6.4 + 3.5)) e.fx({ kind: 'glyph', text: 'z' });
    head(p, F, -0.22 - 0.24 * sink + 0.14 * start(c, 4.7), k);
    p.bodyRot += F * (-0.04 - 0.07 * sink) * k;
  },
};

const read: EmoteDef = {
  seconds: 6.8,
  loop: true,
  ease: 0.55,
  apply(p, e) {
    // Reads a little (0–2.0) · the head droops and the book goes down with it, a "z" (2.0–3.9) ·
    // a start, the book jumps up · dazed a moment · turns the page, «where was I?» (4.8–5.6).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { n, c } = laps(e.t, 6.8);
    const doze = seg(c, 2.0, 3.0) * (1 - seg(c, 3.9, 4.05));
    const jolt = 0.03 * L * KT.arch(c, 3.9, 4.2);
    const mid = add(book(rig, F), 0, -0.16 * L * doze + jolt);
    const u = c < 4.8 ? 0 : c < 5.4 ? (c - 4.8) / 0.6 : c < 5.5 ? 1 : 1 + (c - 5.5) / 0.45;
    holdBook(p, rig, F, k, k, mid, pageTurn(rig, F, Math.min(2, u)));
    if (e.at(n * 6.8 + 2.9)) e.fx({ kind: 'glyph', text: 'z' });
    let line = 0;
    for (let i = 1; i < 3; i++) line += seg(c, i * 0.8 - 0.3, i * 0.8);
    head(p, F, -0.18 - 0.03 * line * (1 - seg(c, 2.0, 2.6)) - 0.28 * doze + 0.12 * start(c, 3.9), k);
    p.bodyRot += F * (-0.03 - 0.05 * doze) * k;
    p.squash += 0.012 * Math.sin(e.t * 1.1) * k;
  },
};

const type: EmoteDef = {
  seconds: 5.2,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // Slow thumbs; the head nods off between the words (1.8–3.3, a "z" instead of the "…"), a start
    // (3.4), and on.
    const { rig, F, k } = e;
    const { n, c } = laps(e.t, 5.2);
    const doze = seg(c, 1.8, 3.0) * (1 - seg(c, 3.4, 3.55));
    const tp = taps(e.t, 3.5, 1.6, 23);
    const on = 1 - doze;
    holdPhone(p, rig, F, k, add(phone(rig, F), 0, -0.08 * armLen(rig) * doze), { L: tp.L * on, R: tp.R * on });
    if (e.at(n * 5.2 + 2.9)) e.fx({ kind: 'glyph', text: 'z' });
    head(p, F, -0.26 - 0.18 * doze + 0.12 * start(c, 3.4), k);
    p.bodyRot += F * -0.05 * doze * k;
    dots(e, 2.6, 0.5, span(c, 1.5, 1.6, 3.5, 3.6) > 0);
  },
};

export const SLEEPY: ActivitySet = { build, write, read, type };
