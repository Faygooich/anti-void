import { seg } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { add, aimAt, armLen, dots, fromBehind, KT, laps, notebook, pen, span, stay, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Дворецкий — flawless: the torso never stirs, the moves are small and exact, and a hand that
 * isn't needed stays behind the back. A hand that is needed comes out by its own side (clear of
 * the torso, where its draw layer changes) and goes back the same way (`outro`).
 */

/** The hands come out by the side and to their work in this long; the loops' own clock starts then. */
const IN = 0.8;
/** …and go back the same way. */
const OUT = 0.7;

const build: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.08,
  outro: OUT,
  apply(p, e) {
    // The right hand only. Its fingertips move a thing «на миллиметр» (0.4–0.55), hold, a hair back
    // (0.9–1.02) · the hand withdraws, the body with it a touch (1.5–1.9), inspects it (held to 2.7),
    // a barely visible nod · 3.2–4.2 on to the next thing, on an arc.
    const { rig, F } = e;
    const L = armLen(rig);
    const lt = Math.max(0, e.t - IN);
    const { c, h, h2 } = laps(lt, 5);
    const spot = (v: number) => KT.front(rig, 'R', F, 0.62 + 0.12 * v, -0.36 + 0.14 * (v - 0.5));
    const a = spot(h);
    const b = spot(h2);
    const nudge = -F * 0.03 * L * seg(c, 0.4, 0.55) + F * 0.012 * L * seg(c, 0.9, 1.02);
    const back = seg(c, 1.5, 1.9) * (1 - seg(c, 3.0, 3.3));
    const moveOn = seg(c, 3.2, 4.2);
    const at = add(KT.lerpPt(a, b, moveOn), nudge * (1 - moveOn) - F * 0.09 * L * back, 0.03 * L * back + 0.06 * L * Math.sin(Math.PI * moveOn));
    fromBehind(p, e, 'R', aimAt(rig, 'R', at, F, { x: 1, y: -1 }), { inT: IN, outT: OUT });
    const k = stay(e, OUT);
    p.bodyRot += F * 0.025 * back * k;
    p.headRot += F * (-0.1 - 0.04 * KT.arch(c, 2.75, 3.05)) * k;
  },
};

const write: EmoteDef = {
  seconds: 4.8,
  loop: true,
  ease: 0.08,
  outro: OUT,
  apply(p, e) {
    // Both hands out; a small ledger at the chest, short exact strokes, and at the end of each line
    // a full stop — «тук».
    const { rig, F } = e;
    const L = armLen(rig);
    const lt = Math.max(0, e.t - IN);
    const pad = notebook(rig, F, 0.72, -0.52);
    const line = 1.08;
    const at = pen(rig, F, pad, lt, { line: 0.9, ret: 0.18, size: 0.55, width: 0.75 });
    const cl = lt % line;
    const dot = 0.022 * L * KT.arch(cl, 0.84, 0.96);
    fromBehind(p, e, 'L', aimAt(rig, 'L', pad, F, { x: -1, y: -1 }), { inT: IN, outT: OUT });
    fromBehind(p, e, 'R', aimAt(rig, 'R', add(at, 0, -dot), F), { inT: IN, outT: OUT, lead: 0.06 });
    p.headRot += F * -0.2 * stay(e, OUT);
  },
};

const read: EmoteDef = {
  seconds: 5.2,
  loop: true,
  ease: 0.08,
  outro: OUT,
  apply(p, e) {
    // The guest list on a card, held in the right hand at eye level; the left stays behind. The eyes
    // go down it in even little nods; once a lap the card is turned over (a small turn of the arm).
    const { rig, F } = e;
    const lt = Math.max(0, e.t - IN);
    const { c } = laps(lt, 5.2);
    const card = KT.aim(rig, 'R', within(rig, 'R', KT.front(rig, 'R', F, 0.85, 0.02), 0.97), F, { x: 1, y: -1 });
    card.angle += F * 0.1 * KT.arch(c, 4.2, 4.9);
    fromBehind(p, e, 'R', card, { inT: IN, outT: OUT });
    let steps = 0;
    for (let i = 1; i < 6; i++) steps += seg(c, i * 0.7, i * 0.7 + 0.12);
    const top = seg(c, 4.2, 4.6);
    p.headRot += F * (-0.06 - 0.022 * steps * (1 - top)) * stay(e, OUT);
  },
};

const type: EmoteDef = {
  seconds: 4.6,
  loop: true,
  ease: 0.08,
  outro: OUT,
  apply(p, e) {
    // The phone lies on the right palm like a tray; the left forefinger taps it, exactly.
    const { rig, F } = e;
    const L = armLen(rig);
    const lt = Math.max(0, e.t - IN);
    const { c } = laps(lt, 4.6);
    // Low enough that the tapping finger stays out of the phone hand's reach of its shoulder: the
    // arms keep their draw order (the renderer puts a hand near the other shoulder on top).
    const palm = KT.front(rig, 'R', F, 0.12, -0.74);
    const i = Math.floor(lt * 3.2);
    const u = lt * 3.2 - i;
    const on = span(c, 0.2, 0.3, 2.9, 3.0) + span(c, 3.4, 3.5, 4.3, 4.4);
    const tap = 0.03 * L * Math.sin(Math.PI * Math.min(1, u / 0.5)) ** 2 * on;
    const finger = within(rig, 'L', add(palm, -F * 0.03 * L, 0.08 * L - tap), 0.97);
    fromBehind(p, e, 'R', aimAt(rig, 'R', palm, F, { x: 1, y: -1 }), { inT: IN, outT: OUT });
    fromBehind(p, e, 'L', aimAt(rig, 'L', finger, F, { x: -1, y: -1 }), { inT: IN, outT: OUT, lead: 0.07 });
    p.headRot += F * -0.18 * stay(e, OUT);
    if (e.out === undefined) dots(e, 2.3, IN + 0.3, on < 0.5);
  },
};

export const BUTLER: ActivitySet = { build, write, read, type };
