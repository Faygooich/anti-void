import { seg, TAU } from '../animMath';
import * as KS from '../emoteKit/sleepy';
import type { EmoteDef } from '../CharacterAnimator';
import { add, armLen, book, dots, holdNotebook, holdPhone, KT, laps, notebook, pen, penTo, phone, route, span, taps, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Смешной — a clown at work: juggles the bricks before laying them, writes with the whole body,
 * reads the book upside down, dances while typing. Big and loose, but every move still lands.
 */

const build: EmoteDef = {
  seconds: 4.2,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Juggling bricks: the hands take turns tossing one up (0–1.8, three tosses, the head following
    // it up and down) · one gets away: the right hand dives down after it and catches it by the knee
    // in a deep bow (2.0–2.35, held) · comes up with a waggle of the hips (2.6–3.4) · back to it.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 4.2);
    const lowL = within(rig, 'L', KT.front(rig, 'L', F, 0.75, -0.5), 0.95);
    const lowR = KT.front(rig, 'R', F, 0.5, -0.5);
    const toss = (side: 'L' | 'R', at: number) => {
      const base = side === 'L' ? lowL : lowR;
      // A dip (0.12 s), a flick up (0.12 s), then the hand waits and catches it coming down.
      return add(base, 0, L * (-0.07 * KT.arch(c, at, at + 0.14) + 0.16 * KT.arch(c, at + 0.1, at + 0.36) - 0.06 * KT.arch(c, at + 0.5, at + 0.7)));
    };
    const knee = KT.front(rig, 'R', F, 0.55, -1.12);
    const dive = span(c, 1.95, 2.18, 2.45, 2.8);
    const rHand = KT.lerpPt(add(toss('R', 0.0), 0, 0), knee, dive);
    const tossR2 = toss('R', 1.2);
    route(p, rig, 'R', F, k, 0, [[0, KT.lerpPt(KT.lerpPt(rHand, tossR2, span(c, 1.1, 1.2, 1.8, 1.95)), knee, dive)]]);
    route(p, rig, 'L', F, k, 0, [[0, toss('L', 0.6)]]);
    // The eyes follow the bricks up and down.
    const up = KT.arch(c, 0.1, 0.62) + KT.arch(c, 0.7, 1.22) + KT.arch(c, 1.3, 1.82);
    const bow = span(c, 1.95, 2.2, 2.45, 2.85);
    const waggle = Math.sin((c - 2.6) * TAU * 2.4) * span(c, 2.6, 2.75, 3.2, 3.45);
    p.headRot += F * (0.13 * up - 0.22 * bow - 0.05) * k;
    p.bodyRot += (F * -0.26 * bow + 0.1 * waggle) * k;
    p.squash += (0.02 * up - 0.03 * bow) * k;
    // The deep bow and the waggle drop a hip: that foot stays on its spot (a knee bends a little).
    KS.feetUnderBow(p, rig, F, k * Math.min(1, bow + Math.abs(waggle)));
  },
};

const write: EmoteDef = {
  seconds: 3.4,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Writing with the whole body: the torso and the head go round with every loop of the pen (the
    // head a beat later); at the end of the line a proud little stretch (2.9–3.3).
    const { rig, F, k } = e;
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = laps(e.t, 3.4);
    const wt = n * 2.8 + Math.min(c, 2.8);
    penTo(p, rig, F, k, pen(rig, F, pad, wt, { line: 1.15, ret: 0.25, lines: 2, size: 1.5, width: 1.1 }));
    const w = wt * TAU;
    const writing = seg(c, 0, 0.25) * (1 - seg(c, 2.8, 3.0));
    const proud = span(c, 2.85, 3.05, 3.15, 3.4);
    p.bodyRot += (F * -0.04 + 0.07 * Math.sin(w * 1.55) * writing) * k;
    p.headRot += (F * -0.24 + 0.11 * Math.sin(w * 1.55 - 0.9) * writing + F * 0.2 * proud) * k;
    p.squash += (0.015 * Math.sin(w * 3.1) * writing + 0.035 * proud) * k;
  },
};

const read: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // The book is upside down: the head tips right over to read it (held, a "?") · he notices, and
    // both hands turn it round (1.9–2.5, the grips swap places over the top) · reads it the right
    // way, nodding (2.6–4.6) · and turns it back again, just in case (4.8–5.4).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { n, c } = laps(e.t, 5.6);
    const mid = book(rig, F, 0.32, -0.92);
    const half = 0.2 * L;
    // The two grips go round the middle of the book: 0 = as held, π = swapped.
    const turn = Math.PI * (seg(c, 1.9, 2.5) - seg(c, 4.8, 5.4));
    const grip = (a: number) => within(rig, a === 0 ? 'R' : 'L', { x: mid.x + F * half * Math.cos(turn + a), y: mid.y + 0.8 * half * Math.sin(turn + a) });
    route(p, rig, 'R', F, k, 0, [[0, grip(0)]]);
    route(p, rig, 'L', F, k, 0, [[0, grip(Math.PI)]]);
    const upside = 1 - seg(c, 1.9, 2.4) + seg(c, 4.9, 5.4);
    // Still puzzled from the end of the last lap (and at the very start).
    const puzzled = 1 - seg(c, 1.7, 2.0) + seg(c, 5.2, 5.5);
    if (e.at(n * 5.6 + 0.9)) e.fx({ kind: 'glyph', text: '?' });
    const nods = Math.sin((c - 2.6) * TAU * 0.9) * span(c, 2.6, 2.8, 4.4, 4.6);
    p.headRot += (F * -0.16 - 0.36 * upside * Math.min(1, puzzled + 0.2) + F * 0.04 * nods) * k;
    p.bodyRot += -0.06 * upside * k;
  },
};

const type: EmoteDef = {
  seconds: 3,
  loop: true,
  ease: 0.35,
  apply(p, e) {
    // Typing and dancing to it: the hips swing, the head bobs on the beat, the thumbs never stop.
    const { rig, F, k } = e;
    const tp = taps(e.t, 7, 1.3, 17);
    holdPhone(p, rig, F, k, phone(rig, F), tp, 0.03);
    const beat = e.t * TAU * 0.8;
    p.bodyRot += (F * -0.03 + 0.08 * Math.sin(beat)) * k;
    p.headRot += (F * -0.26 + 0.07 * Math.sin(beat * 2 - 0.7)) * k;
    p.squash += 0.02 * Math.sin(beat * 2) * k;
    dots(e, 2, 0.5);
  },
};

export const FUNNY: ActivitySet = { build, write, read, type };
