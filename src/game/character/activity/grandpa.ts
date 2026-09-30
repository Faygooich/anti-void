import { seg, TAU } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import * as G from '../emoteKit/grandpa';
import { face, FRONT } from '../poseKit';
import { add, aimAt, armLen, dots, fromBehind, KT, laps, notebook, pen, span, stay, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Дед у подъезда — a kind grumbler: «кто ж так строит», the notebook held far off (the eyes aren't
 * what they were), the paper at arm's length, one finger for the phone. Hunched as always; a hand
 * he doesn't need stays clasped behind his back, and one he needs comes out by his side and goes
 * back the same way (as the Butler's do).
 */

const IN = 0.8;
const OUT = 0.7;

/** «Tut-tut»: a slow shake of the head, fading out. */
const tut = (c: number, a: number, len: number) => 0.07 * Math.sin((c - a) * TAU * 1.6) * span(c, a, a + 0.2, a + len - 0.3, a + len);

const build: EmoteDef = {
  seconds: 5.4,
  loop: true,
  ease: 0.08,
  outro: OUT,
  apply(p, e) {
    // The hand on his looking side takes up the cane (as when he walks); the other stays behind.
    // Leans in to look (0–1.2) · shakes his head — «кто ж так строит» (1.2–2.4) · pokes at it with
    // the cane, twice (2.6–3.45) · straightens up with a sigh (3.8–5.4).
    const { rig, F } = e;
    const L = armLen(rig);
    const lt = Math.max(0, e.t - IN);
    const { c } = laps(lt, 5.4);
    const a = G.lead(F);
    const sh = a === 'R' ? rig.armR : rig.armL;
    const rest = { x: sh.x + F * 0.45 * L, y: sh.y - 0.8 * L };
    const poke = 0.14 * L * (KT.arch(c, 2.6, 2.95) + KT.arch(c, 3.1, 3.45));
    const cane = add(rest, F * poke, 0.05 * poke);
    fromBehind(p, e, a, aimAt(rig, a, cane, F, { x: -F * 0.5, y: -1 }), { inT: IN, outT: OUT });
    const k = stay(e, OUT);
    const lean = span(c, 0.1, 0.9, 3.8, 4.8);
    p.bodyRot += F * (-0.05 * lean - 0.03 * poke / L) * k;
    p.headRot += (F * (-0.06 - 0.04 * lean) + tut(c, 1.2, 1.2)) * k;
    p.squash += -0.02 * KT.arch(c, 3.9, 4.9) * k;
  },
};

const write: EmoteDef = {
  seconds: 6,
  loop: true,
  ease: 0.08,
  outro: OUT,
  apply(p, e) {
    // The notebook held as far off as the arm goes; the letters drawn slowly and hard (0–3.5) ·
    // the pen hand pushes the invisible glasses up the nose (3.6–4.5) · writes on.
    const { rig, F } = e;
    const L = armLen(rig);
    const lt = Math.max(0, e.t - IN);
    const { n, c } = laps(lt, 6);
    // Held low and away, at the end of a straight arm; he looks down his nose at it.
    const pad = notebook(rig, F, 0.66, -0.98);
    const wt = n * 4.9 + Math.min(c, 3.5) + Math.max(0, c - 4.6);
    const at = add(pen(rig, F, pad, wt, { line: 2.0, ret: 0.45, size: 1.1, width: 0.8 }), 0, -0.012 * L * (0.5 + 0.5 * Math.sin(wt * TAU * 3.1)));
    let penArm = aimAt(rig, 'R', at, F);
    let layer = 0;
    if (c > 3.55 && c < 4.6) {
      const nose = aimAt(rig, 'R', face(rig, F, 0.02, 0.12), F, { x: 1, y: -0.4 });
      const up = aimAt(rig, 'R', face(rig, F, 0.1, 0.12), F, { x: 1, y: -0.4 });
      penArm = KT.armRoute(c, [
        [3.55, penArm],
        [3.95, nose],
        [4.15, up],
        [4.25, up],
        [4.6, penArm],
      ]);
      if (c > 3.6 && c < 4.55) layer = FRONT;
    }
    fromBehind(p, e, 'L', aimAt(rig, 'L', pad, F, { x: -1, y: -1 }), { inT: IN, outT: OUT });
    fromBehind(p, e, 'R', penArm, { inT: IN, outT: OUT, lead: 0.06, layer });
    const k = stay(e, OUT);
    p.headRot += F * (-0.14 + 0.04 * span(c, 3.9, 4.1, 4.3, 4.6)) * k;
  },
};

const read: EmoteDef = {
  seconds: 6.4,
  loop: true,
  ease: 0.08,
  outro: OUT,
  apply(p, e) {
    // A newspaper spread wide at arm's length · can't make it out: pushes it further off, head back
    // (2.4–3.2, held) · shakes his head at what's written (3.8–4.8) · brings it back.
    const { rig, F } = e;
    const L = armLen(rig);
    const lt = Math.max(0, e.t - IN);
    const { c } = laps(lt, 6.4);
    const away = span(c, 2.4, 3.0, 4.9, 5.8);
    const l = within(rig, 'L', add(KT.front(rig, 'L', F, 1.0, -0.2), F * 0.1 * L * away, 0), 0.97);
    const r = add(KT.front(rig, 'R', F, 0.9, -0.22), F * 0.12 * L * away, 0.02 * L * away);
    fromBehind(p, e, 'L', aimAt(rig, 'L', l, F, { x: -1, y: -1 }), { inT: IN, outT: OUT });
    fromBehind(p, e, 'R', aimAt(rig, 'R', r, F, { x: 1, y: -1 }), { inT: IN, outT: OUT, lead: 0.06 });
    const k = stay(e, OUT);
    p.headRot += (F * (-0.12 + 0.1 * away) + tut(c, 3.8, 1.0)) * k;
    p.bodyRot += F * 0.05 * away * k;
  },
};

const type: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.08,
  outro: OUT,
  apply(p, e) {
    // The phone in one hand, one finger of the other poking at it, slowly; the head pushed
    // forward to squint at it; now and then a "?" — what did it do now?
    const { rig, F } = e;
    const L = armLen(rig);
    const lt = Math.max(0, e.t - IN);
    const { n, c, h } = laps(lt, 5);
    // Low: the poking finger must stay far enough from the phone hand's shoulder that the arms
    // don't swap their draw order.
    const phoneAt = KT.front(rig, 'R', F, 0.18, -0.74);
    const i = Math.floor(lt * 1.6);
    const u = lt * 1.6 - i;
    const on = span(c, 0.3, 0.5, 3.4, 3.6);
    const poke = 0.035 * L * Math.sin(Math.PI * Math.min(1, u / 0.45)) ** 2 * on;
    const finger = within(rig, 'L', add(phoneAt, -F * 0.03 * L, 0.07 * L - poke), 0.97);
    fromBehind(p, e, 'R', aimAt(rig, 'R', phoneAt, F, { x: 1, y: -1 }), { inT: IN, outT: OUT });
    fromBehind(p, e, 'L', aimAt(rig, 'L', finger, F, { x: -1, y: -1 }), { inT: IN, outT: OUT, lead: 0.07 });
    const k = stay(e, OUT);
    if (e.out === undefined && h > 0.5 && e.at(IN + n * 5 + 3.8)) e.fx({ kind: 'glyph', text: '?' });
    p.headRot += F * (-0.22 - 0.03 * seg(c, 3.6, 3.9) * (1 - seg(c, 4.4, 4.8))) * k;
    p.bodyRot += F * -0.05 * k;
    p.headY += -0.015 * k;
    if (e.out === undefined) dots(e, 2.5, IN + 0.5, on < 0.5);
  },
};

export const GRANDPA: ActivitySet = { build, write, read, type };
