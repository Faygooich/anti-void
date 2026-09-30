import { hash, mix, seg } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { face, FRONT } from '../poseKit';
import * as KM from '../emoteKit/mime';
import { add, ahead, aimAt, armLen, far, dots, KT, laps, route, span, within } from './kit';
import type { Pt } from './kit';
import type { ActivitySet } from './types';

/*
 * Мим — the invisible made plain: bricks laid in a wall, letters on a pane of glass, a huge book,
 * a typewriter with its carriage. Every move clicks into place (a crisp 0.1–0.15 s smoothstep
 * with a tiny overshoot, KM.click) and holds — stop-motion on purpose, never a one-frame jump.
 */

/** A point that clicks from `a` to `b` at `t0` (crisp, a tiny overshoot). */
const clickTo = (t: number, t0: number, a: Pt, b: Pt, len = 0.14): Pt => {
  const u = KM.click(t, t0, len);
  return { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u) };
};

const build: EmoteDef = {
  seconds: 3.6,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // A wall of glass bricks facing us, built the way his «Невидимая стена» is felt: the hands
    // take turns, each on its own side. One clicks down to the pile by the hip (0.16 s), holds a
    // beat, clicks up to a new spot on the wall (0.18 s) and presses the brick in flat; the other
    // stays flat on the wall meanwhile. The eyes go to the hand that is higher.
    const { rig, F, k } = e;
    const t = e.t;
    const L = armLen(rig);
    const P = 0.9;
    const nb = Math.floor(t / P);
    const spot = (i: number, s: number) => {
      const j = Math.max(i, s);
      const sh = s ? rig.armL : rig.armR;
      return { x: sh.x + (s ? -1 : 1) * L * (0.42 + 0.22 * hash(j * 3.1 + s)), y: sh.y + L * (-0.2 + 0.6 * hash(j * 1.7 + s * 5)) };
    };
    const palm = (s: number) => {
      const m = nb - ((nb - s + 2) % 2); // this hand's latest move (the right on even beats)
      const t0 = m * P;
      const sh = s ? rig.armL : rig.armR;
      const pile = { x: sh.x + (s ? -1 : 1) * 0.3 * L, y: sh.y - 0.88 * L };
      const a = spot(m - 2, s);
      const b = spot(m, s);
      const down = clickTo(t, t0, a, pile, 0.22);
      const up = clickTo(t, t0 + 0.32, down, b, 0.24);
      const press = 0.03 * L * (KM.click(t, t0 + 0.52, 0.08) - KM.click(t, t0 + 0.64, 0.1));
      return add(up, (s ? 1 : -1) * press, 0);
    };
    const r = palm(0);
    const l = palm(1);
    KM.reachSide(p, rig, 'R', far(rig, 'R', r), F, k, { x: 0.5, y: -1 });
    KM.reachSide(p, rig, 'L', far(rig, 'L', l), F, k, { x: -0.5, y: -1 });
    p.headRot += ((0.2 * (l.y - r.y)) / L - F * 0.04) * k;
    p.bodyRot += F * -0.02 * k;
  },
};

const write: EmoteDef = {
  seconds: 5.2,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // A forefinger writes big on an invisible pane at face height: a word of seven straight strokes,
    // each clicked into place and held (0.2–3.0) · steps back and reads it, head tilted (3.3–4.4) ·
    // the finger clicks back to the start of the pane.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { n, c, h } = laps(e.t, 5.2);
    const start = KT.front(rig, 'R', F, 0.78, 0.12);
    const pts: Pt[] = [];
    // Each word different; every one starts at the same place (where the last came back to).
    for (let i = 0; i < 8; i++) pts.push(i === 0 ? start : add(start, F * L * (0.035 * i + 0.02 * Math.sin(i * 2.1 + n)), L * 0.11 * Math.sin(i * 1.9 + h * 3)));
    let at = pts[0]!;
    for (let i = 1; i < 8; i++) at = clickTo(c, 0.2 + (i - 1) * 0.4, at, pts[i]!, 0.15);
    at = clickTo(c, 4.6, at, pts[0]!, 0.2);
    const stepBack = span(c, 3.2, 3.4, 4.3, 4.5);
    route(p, rig, 'R', F, k, 0, [[0, add(at, -F * 0.12 * L * stepBack, 0)]], { hint: { x: 1, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, KT.front(rig, 'L', F, 0.1, -0.95)]]);
    p.bodyRot += F * (-0.03 + 0.1 * stepBack) * k;
    p.headRot += (F * (0.08 - 0.05 * stepBack) + 0.14 * stepBack) * k;
  },
};

const read: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // A huge invisible book held wide open · reading, the head following the lines · the right hand
    // clicks to the mouth, a lick of the finger (2.6–3.1) · then sweeps the page over on a big arc,
    // in three clicks (3.3–4.1) · back to its edge.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 5.6);
    const mid = ahead(rig, F, 0.6, -0.4);
    const edgeR = add(mid, F * 0.34 * L, 0);
    const edgeL = within(rig, 'L', add(mid, -F * 0.3 * L, 0), 0.97);
    const mouth = face(rig, F, -0.28, 0.15);
    const lick = span(c, 2.45, 2.72, 2.92, 3.2);
    let hand = { x: mix(edgeR.x, mouth.x, lick), y: mix(edgeR.y, mouth.y, lick) };
    const arcTop = add(mid, 0, 0.3 * L);
    hand = clickTo(c, 3.3, hand, add(edgeR, 0, 0.12 * L), 0.2);
    hand = clickTo(c, 3.6, hand, arcTop, 0.22);
    hand = clickTo(c, 3.92, hand, add(edgeL, F * 0.06 * L, 0.08 * L), 0.22);
    hand = clickTo(c, 4.4, hand, edgeR, 0.32);
    if (c > 2.45 && c < 3.2) {
      // The lick, in joint space: IK aimed up at the mouth can flip the arm on a big body.
      const arm = KT.armRoute(c, [
        [2.45, aimAt(rig, 'R', edgeR, F, { x: 0.8, y: -1 })],
        [2.72, aimAt(rig, 'R', mouth, F, { x: 0.8, y: -1 })],
        [2.92, aimAt(rig, 'R', mouth, F, { x: 0.8, y: -1 })],
        [3.2, aimAt(rig, 'R', edgeR, F, { x: 0.8, y: -1 })],
      ]);
      KT.setArm(p, 'R', arm, k, c > 2.5 && c < 3.15 ? FRONT : 0);
    } else route(p, rig, 'R', F, k, 0, [[0, hand]], { hint: { x: 0.8, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, edgeL]], { hint: { x: -0.6, y: -1 } });
    // Down the page in crisp little steps, back up to the top in one.
    let line = 0;
    for (let i = 1; i < 5; i++) line += KM.click(c, i * 0.5, 0.1);
    line *= 1 - KM.click(c, 2.5, 0.18);
    p.headRot += F * (-0.12 - 0.022 * line + 0.05 * lick) * k;
  },
};

const type: EmoteDef = {
  seconds: 4.4,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // An invisible typewriter: the fingers strike the keys in turn (each a crisp dip) · at the end of
    // the line — «дзынь!» (a "♪") — the right hand clicks up to the carriage lever and throws it
    // across (1.8–2.3) · and on to the next line.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { n, c } = laps(e.t, 2.2);
    const keys = ahead(rig, F, 0.55, -0.55);
    const striking = seg(c, 0.02, 0.12) * (1 - seg(c, 1.6, 1.7));
    const i = Math.floor(e.t * 6);
    const u = e.t * 6 - i;
    const dip = 0.035 * L * (KM.arch(u, 0, 0.6) * striking);
    const left = i % 2 === 0;
    const lever = add(keys, F * 0.28 * L, 0.2 * L);
    let rh = add(keys, F * 0.1 * L, left ? 0 : -dip);
    rh = clickTo(c, 1.75, rh, lever, 0.14);
    rh = clickTo(c, 1.98, rh, add(lever, -F * 0.3 * L, 0), 0.14);
    rh = clickTo(c, 2.08, rh, add(keys, F * 0.1 * L, 0), 0.12);
    if (e.at(n * 2.2 + 1.72)) e.fx({ kind: 'glyph', text: '♪' });
    route(p, rig, 'R', F, k, 0, [[0, rh]], { hint: { x: 0.8, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, within(rig, 'L', add(keys, -F * 0.1 * L, left ? -dip : 0), 0.97)]], { hint: { x: -0.6, y: -1 } });
    p.headRot += F * (-0.16 + 0.05 * KM.click(c, 1.75, 0.12) - 0.05 * KM.click(c, 2.08, 0.12)) * k;
    p.bodyRot += F * -0.04 * k;
    dots(e, 2.2, 0.6);
  },
};

export const MIME: ActivitySet = { build, write, read, type };
