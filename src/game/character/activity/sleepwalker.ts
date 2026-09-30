import { mix, seg, TAU } from '../animMath';
import type { EmoteDef, Pose } from '../CharacterAnimator';
import { add, ahead, armLen, dots, KT, laps, route, span, taps } from './kit';
import type { ActivitySet } from './types';

/*
 * Лунатик — does it all in his sleep: the arms stay out in front the whole time, the hands feel
 * their way, and the head never once looks at what they do.
 */

/** The sleeper's head: tipped back, drifting slowly the wrong way. */
const asleep = (p: Pose, F: number, t: number, k: number, extra = 0) => {
  p.headRot = mix(p.headRot, F * (0.12 + extra) + 0.12 * Math.sin(t * 0.42), k);
};

/** Both hands at arm's length in front, `up` arm lengths above the shoulders, `gap` apart. */
const outHands = (rig: Parameters<typeof ahead>[0], F: number, reachK: number, up: number, gap: number) => {
  const c = ahead(rig, F, reachK, up);
  const L = armLen(rig);
  return { l: add(c, -F * gap * 0.5 * L, 0.01 * L), r: add(c, F * gap * 0.5 * L, 0) };
};

const build: EmoteDef = {
  seconds: 6,
  loop: true,
  ease: 0.55,
  apply(p, e) {
    // The hands pat an invisible wall in turn (0–1.6) · slide up along it on an arc (1.8–2.8) ·
    // push something into place and hold it there (3.0–3.6) · drift back down (3.8–5.0).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c, h } = laps(e.t, 6);
    const base = outHands(rig, F, 0.92, -0.18, 0.28);
    const pat = (at: number) => 0.05 * L * KT.arch(c, at, at + 0.26);
    const slide = seg(c, 1.8, 2.8) * (1 - seg(c, 3.8, 5.0));
    const lift = (0.14 + 0.06 * h) * L * slide;
    const bow = 0.05 * L * Math.sin(Math.PI * seg(c, 1.8, 2.8)) * (1 - seg(c, 2.8, 3.0));
    const press = 0.04 * L * span(c, 3.0, 3.2, 3.6, 3.9);
    route(p, rig, 'R', F, k, 0, [[0, add(base.r, F * (pat(0.1) + pat(0.9) + press + bow), lift)]], { hint: { x: 0.2, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, add(base.l, F * (pat(0.5) + pat(1.3) + press + bow), lift * 0.92)]], { hint: { x: -0.2, y: -1 } });
    asleep(p, F, e.t, k);
    p.bodyRot += 0.02 * Math.sin(e.t * 0.6) * k;
  },
};

const write: EmoteDef = {
  seconds: 5.4,
  loop: true,
  ease: 0.55,
  apply(p, e) {
    // Writes in the air with the right arm straight out — big slow loops, a line of them left to
    // right, then back — as if on a wall; the other arm stays out; the head lolls to one side.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 5.4);
    const base = outHands(rig, F, 0.9, -0.1, 0.3);
    const along = c < 4.2 ? seg(c, 0, 4.2) : 1 - seg(c, 4.2, 5.4);
    const w = e.t * TAU * 0.75;
    const writing = seg(c, 0.15, 0.5) * (1 - seg(c, 3.9, 4.2));
    const pt = add(base.r, F * 0.02 * L * Math.sin(w), L * (0.18 * along - 0.08 + 0.07 * Math.sin(w * 2) * writing));
    route(p, rig, 'R', F, k, 0, [[0, pt]], { hint: { x: 0.2, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, base.l]], { hint: { x: -0.2, y: -1 } });
    asleep(p, F, e.t, k, 0.05);
    p.headRot += -0.12 * k;
  },
};

const read: EmoteDef = {
  seconds: 6.4,
  loop: true,
  ease: 0.55,
  apply(p, e) {
    // The book held on outstretched arms; the face turned away (asleep). A slow, sleepy page turn:
    // the right hand floats up and over and back (4.0–5.4).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 6.4);
    const base = outHands(rig, F, 0.88, -0.25, 0.3);
    const turn = Math.sin(Math.PI * seg(c, 4.0, 5.4));
    const across = seg(c, 4.0, 4.7) * (1 - seg(c, 4.8, 5.4));
    route(p, rig, 'R', F, k, 0, [[0, add(base.r, -F * 0.2 * L * across, 0.12 * L * turn)]], { hint: { x: 0.2, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, base.l]], { hint: { x: -0.2, y: -1 } });
    asleep(p, F, e.t, k, 0.1);
  },
};

const type: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // The phone at arm's length in both hands; slow taps; the head lolling.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const base = outHands(rig, F, 0.85, -0.28, 0.12);
    const tp = taps(e.t, 2.5, 1.8, 31);
    const d = 0.035 * L;
    route(p, rig, 'R', F, k, 0, [[0, add(base.r, 0, -d * tp.R)]], { hint: { x: 0.2, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, add(base.l, 0, -d * tp.L)]], { hint: { x: -0.2, y: -1 } });
    asleep(p, F, e.t, k, -0.04);
    p.headRot += 0.06 * Math.sin(e.t * 1.1) * k;
    dots(e, 2.4, 0.6);
  },
};

export const SLEEPWALKER: ActivitySet = { build, write, read, type };
