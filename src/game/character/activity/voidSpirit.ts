import { seg, TAU } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import { add, ahead, aimAt, armLen, dots, KT, laps, route, span, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Дух Пустоты — floats in the lotus and works the void with the hands alone: shapes space into a
 * ball and lets it go, writes glowing signs on the air, keeps a book afloat between the palms.
 * The seat is never touched (the loops move only the arms, the head and the torso's lean), and
 * everything flows — no stops, no clicks.
 */

const build: EmoteDef = {
  seconds: 6,
  loop: true,
  ease: 0.7,
  apply(p, e) {
    // The palms face each other in front of the chest and turn a ball of space between them, which
    // grows (0–2.5) · they send it off, sweeping out and open — a ripple ring (2.6–3.4) · held open
    // (to 4.2) · they drift back together (4.4–6.0).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { n, c } = laps(e.t, 6);
    const ball = ahead(rig, F, 0.55, -0.3);
    const grow = seg(c, 0.2, 2.5) * (1 - seg(c, 4.4, 6.0));
    const r = (0.1 + 0.06 * grow) * L;
    const spin = e.t * TAU * 0.35;
    const shaping = 1 - seg(c, 2.5, 2.8) + seg(c, 5.2, 6.0);
    const inR = add(ball, F * r * Math.cos(spin * 0.4), r * 0.6 * Math.sin(spin));
    const inL = within(rig, 'L', add(ball, -F * r * Math.cos(spin * 0.4), -r * 0.6 * Math.sin(spin)), 0.97);
    // Sent off: the arms open wide and up, each to its own side (set by angle, the same for either
    // facing), blended in joint space from the ball.
    const send = span(c, 2.55, 3.3, 4.2, 5.6);
    const armR = KT.armRoute(send, [[0, aimAt(rig, 'R', inR, F, { x: 0.8, y: -0.8 })], [1, KT.straight(1.95)]]);
    const armL = KT.armRoute(send, [[0, aimAt(rig, 'L', inL, F, { x: -0.8, y: -0.8 })], [1, KT.straight(-1.8)]]);
    KT.setArm(p, 'R', armR, k);
    KT.setArm(p, 'L', armL, k);
    if (e.at(n * 6 + 3.0)) e.fx({ kind: 'ring' });
    p.headRot += F * (-0.14 + 0.16 * span(c, 2.7, 3.4, 4.0, 4.9) - 0.03 * shaping * Math.sin(spin - 0.8)) * k;
    p.bodyRot += F * (0.05 * span(c, 2.6, 3.3, 4.1, 5.0) - 0.03) * k;
  },
};

const write: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.7,
  apply(p, e) {
    // A forefinger draws big flowing signs on the air at shoulder height (a slow figure of eight
    // drifting along), the other hand open, palm up, by the knee; the head follows the finger late.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const w = e.t * TAU * 0.28;
    const c0 = KT.front(rig, 'R', F, 0.7, -0.05);
    const drift = 0.06 * L * Math.sin(e.t * TAU * 0.09);
    const finger = add(c0, F * (0.2 * L * Math.sin(w) + drift), 0.11 * L * Math.sin(2 * w));
    route(p, rig, 'R', F, k, 0, [[0, finger]], { hint: { x: 0.9, y: -0.6 } });
    route(p, rig, 'L', F, k, 0, [[0, within(rig, 'L', KT.front(rig, 'L', F, 0.55, -0.75), 0.97)]], { hint: { x: -1, y: -0.6 } });
    const lag = w - 0.9;
    p.headRot += F * (-0.02 + 0.07 * Math.sin(2 * lag)) * k + 0.05 * Math.sin(lag) * k;
    p.bodyRot += 0.03 * Math.sin(w - 0.4) * k;
  },
};

const read: EmoteDef = {
  seconds: 6.4,
  loop: true,
  ease: 0.7,
  apply(p, e) {
    // A book floats between the open palms (under it, not holding it), bobbing; the right hand
    // drifts up and over it to turn a page, slowly, like a breeze (3.6–5.0).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 6.4);
    const bob = 0.025 * L * Math.sin(e.t * TAU * 0.3);
    const mid = add(ahead(rig, F, 0.55, -0.48), 0, bob);
    const turn = seg(c, 3.6, 4.4) * (1 - seg(c, 4.4, 5.2));
    const over = Math.sin(Math.PI * seg(c, 3.6, 5.2));
    const r = add(mid, F * (0.15 - 0.28 * turn) * L, -0.06 * L + 0.18 * L * over);
    const l = within(rig, 'L', add(mid, -F * 0.15 * L, -0.06 * L + 0.01 * L * Math.sin(e.t * TAU * 0.3 - 0.6)), 0.97);
    route(p, rig, 'R', F, k, 0, [[0, r]], { hint: { x: 0.7, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, l]], { hint: { x: -0.7, y: -1 } });
    p.headRot += F * (-0.2 + 0.05 * over + 0.02 * Math.sin(e.t * 0.6)) * k;
  },
};

const type: EmoteDef = {
  seconds: 4.8,
  loop: true,
  ease: 0.6,
  apply(p, e) {
    // The fingers flutter over an invisible sphere in front of the chest, in soft runs.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 2.4);
    const run = span(c, 0, 0.2, 1.6, 1.9);
    const sphere = ahead(rig, F, 0.5, -0.42);
    const fl = (ph: number) => 0.018 * L * Math.sin(e.t * TAU * 6.5 + ph) * run;
    route(p, rig, 'R', F, k, 0, [[0, add(sphere, F * 0.12 * L + fl(0), 0.02 * L + fl(1.3))]], { hint: { x: 0.8, y: -0.8 } });
    route(p, rig, 'L', F, k, 0, [[0, within(rig, 'L', add(sphere, -F * 0.12 * L + fl(2.1), fl(3.4)), 0.97)]], { hint: { x: -0.8, y: -0.8 } });
    p.headRot += F * (-0.2 + 0.02 * Math.sin(e.t * 0.7)) * k;
    dots(e, 2.4, 0.7);
  },
};

export const VOID_SPIRIT: ActivitySet = { build, write, read, type };
