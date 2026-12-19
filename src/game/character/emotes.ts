import type { CodeEmoteId } from '../../types/character';
import { bump, hash, hold, mix, seg, smooth, TAU } from './animMath';
import type { EmoteDef, Pose } from './CharacterAnimator';
import {
  ahead,
  armTo,
  backOfHead,
  BEHIND,
  FRONT,
  handOnChest,
  handToFace,
  handToTemple,
  headTop,
  reach,
} from './poseKit';
import * as KB from './emoteKit/base';
import * as KC from './emoteKit/counter';
import * as KS from './emoteKit/sleepy';
import * as G from './emoteKit/grandpa';
import * as KM from './emoteKit/mime';
import { face, handOnHip, hip, sideSign, smallOfBack, temple } from './poseKit';
import * as KT from './emoteKit/tragic';
import * as CR from './emoteKit/cereteel';
import * as TS from './emoteKit/tsundere';

/*
 * Every emote as a function of time. `e.k` is the envelope (0 → 1 → 0), so each emote blends in
 * from whatever pose the Матия had. Angle conventions are the same as in motionStyles.ts:
 * `F * π/2` points a limb forward, `-F * x` on the torso or head bends it forward/down.
 */

type NumKey =
  | 'bodyY'
  | 'bodyRot'
  | 'squash'
  | 'headRot'
  | 'headY'
  | 'armL'
  | 'armR'
  | 'armLBend'
  | 'armRBend'
  | 'legL'
  | 'legR'
  | 'legLBend'
  | 'legRBend'
  | 'tail'
  | 'spin'
  | 'figureRot'
  | 'figureY';

function to(p: Pose, key: NumKey, value: number, k: number): void {
  p[key] = mix(p[key], value, k);
  // An arm placed by angle alone straightens out (no curl left over from the stance).
  if (key === 'armL' || key === 'armR') {
    const side = key === 'armL' ? 'L' : 'R';
    p[`arm${side}Bend`] = mix(p[`arm${side}Bend`], 0, k);
    p[`arm${side}Scale`] = mix(p[`arm${side}Scale`], 1, k);
    p[`arm${side}Elbow`] = mix(p[`arm${side}Elbow`], 0, k);
    if (k > 0.5) p[`arm${side}Layer`] = 0;
  }
}

/** «Хлопушка»: the popper is held in the front hand (the renderer draws it there too). */
export const popperHand = (F: number): 'L' | 'R' => (F >= 0 ? 'R' : 'L');

/** A sine wave with frequency `hz`. */
const osc = (t: number, hz: number, phase = 0): number => Math.sin(t * TAU * hz + phase);

/** Lying down: tilt the whole figure `rot` around the feet, lifted by half the body's thickness. */
/** A soft rise and fall across [a, b] that starts and ends at rest (a sine bump jolts at its ends). */
const hump = (t: number, a: number, b: number): number => seg(t, a, (a + b) / 2) * (1 - seg(t, (a + b) / 2, b));

/** 0 → 1 over [a, b] with one soft overshoot: o = 1 → 4 %, 1.7 → 10 %, 2.5 → 19 %. */
const TS_arrive = (t: number, a: number, b: number, o = 1): number => {
  const v = smooth((t - a) / (b - a)) - 1;
  return 1 + v * v * ((o + 1) * v + o);
};

function lie(p: Pose, rot: number, k: number): void {
  p.figureRot = mix(p.figureRot, rot, k);
  p.figureY = mix(p.figureY, 0.14 * Math.abs(Math.sin(rot)), k);
}

export const EMOTES: Record<CodeEmoteId, EmoteDef> = {
  // ─── The first five temperaments ──────────────────────────────────────────────────────────
  wave: {
    // Wind-up, the hand swings up past the shoulder with a small overshoot, three waves that
    // shrink, a held beat with the hand up, then it comes down. Body and head lean away from the
    // raised arm as a counterweight, a little late.
    seconds: 2,
    ease: 0.12,
    apply(p, e) {
      const t = e.t;
      const a = Math.min(1.3, e.A);
      const antic = KB.span(t, 0, 0.12, 0.12, 0.3);
      const up = KB.back(t, 0.1, 0.62, 0.9) * (1 - seg(t, 1.52, 1.95));
      const w = KB.span(t, 0.5, 0.65, 1.02, 1.2);
      const amp = mix(0.42, 0.22, seg(t, 0.45, 1.15)) * (0.75 + 0.25 * a);
      const ph = (t - 0.45) * 14;
      to(p, 'armR', -0.12 * antic + (2.3 + 0.12 * a) * up + Math.sin(ph) * amp * w, e.k);
      p.armRBend = mix(p.armRBend, -0.25 * w * Math.cos(ph), e.k); // the hand trails the arm
      // The free arm lifts a touch in sympathy, later.
      p.armL -= 0.12 * KB.span(t, 0.25, 0.7, 1.5, 1.95) * e.k;
      p.bodyRot += 0.05 * a * KB.span(t, 0.2, 0.6, 1.5, 1.95) * e.k;
      p.headRot += 0.1 * KB.span(t, 0.28, 0.7, 1.58, 2) * e.k;
      p.squash += 0.02 * KB.span(t, 0.15, 0.45, 1.5, 1.9) * e.k;
    },
  },
  hop: {
    // Crouch with the arms swung KB.back, spring up with the arms flying up and out and the legs
    // tucked, a short float at the top, land with a squash, the head nods once and settles.
    seconds: 1,
    ease: 0.1,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const a = Math.min(1.4, e.A);
      const crouch = KB.span(t, 0, 0.17, 0.17, 0.26);
      const lift = 0.15 * a * (seg(t, 0.2, 0.4) - seg(t, 0.43, 0.6));
      const air = KB.span(t, 0.25, 0.33, 0.47, 0.57);
      const stretch = KB.span(t, 0.17, 0.26, 0.32, 0.44);
      const land = KB.span(t, 0.56, 0.62, 0.64, 0.84);
      p.bodyY += lift * e.k;
      p.squash += (-0.06 * crouch + 0.05 * stretch - 0.07 * land) * e.k;
      p.bodyRot += (-F * 0.1 * crouch + F * 0.04 * air - F * 0.05 * land) * e.k;
      // Arms: KB.back on the crouch, up and out in the air (the left a frame behind), down on landing.
      const armsUp = KB.back(t, 0.08, 0.44, 1.2) * (1 - seg(t, 0.52, 0.86));
      const armsUpL = KB.back(t, 0.1, 0.47, 1.2) * (1 - seg(t, 0.54, 0.9));
      to(p, 'armR', -F * 0.3 * crouch + (1.2 + 0.2 * a) * armsUp, e.k);
      to(p, 'armL', -F * 0.3 * crouch - (1.1 + 0.2 * a) * armsUpL, e.k);
      // Legs tuck while the feet are off the floor.
      p.legL += F * 0.18 * air * e.k;
      p.legR -= F * 0.08 * air * e.k;
      p.legLBend = mix(p.legLBend, -F * 0.55 * air, e.k);
      p.legRBend = mix(p.legRBend, -F * 0.4 * air, e.k);
      // The head follows: down late on the crouch, up in the air, one nod on the landing.
      p.headRot += (-F * 0.1 * KB.span(t, 0.04, 0.2, 0.2, 0.3) + F * 0.08 * KB.span(t, 0.28, 0.4, 0.45, 0.58) - F * 0.12 * KB.span(t, 0.6, 0.68, 0.7, 0.92)) * e.k;
    },
  },
  nod: {
    // A clear "yes": the chin lifts, one deep nod with a held beat at the bottom, a smaller second
    // one, and KB.back up with a touch of overshoot. The body bows a little behind the head.
    seconds: 1.2,
    ease: 0.12,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const lift = KB.span(t, 0, 0.14, 0.14, 0.26);
      const n1 = KB.span(t, 0.18, 0.34, 0.44, 0.58);
      const n2 = KB.span(t, 0.6, 0.71, 0.75, 0.88);
      const over = KB.span(t, 0.84, 0.94, 0.96, 1.15);
      p.headRot += (F * 0.08 * lift - F * 0.32 * n1 - F * 0.2 * n2 + F * 0.04 * over) * e.k;
      p.headY -= 0.02 * (n1 + 0.6 * n2) * e.k;
      p.bodyRot -= F * 0.05 * KB.span(t, 0.24, 0.42, 0.7, 1.05) * e.k;
      p.squash -= 0.015 * KB.span(t, 0.2, 0.36, 0.7, 1.0) * e.k;
    },
  },
  shiver: {
    // Brrr: shoulders up, head sinks, hands clutch the chest, and the whole body trembles in
    // uneven fits, then one big shudder and the shoulders drop with a sigh.
    seconds: 1.7,
    ease: 0.15,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const hunch = KB.span(t, 0, 0.28, 1.3, 1.62);
      const tr = KB.span(t, 0.42, 0.54, 1.1, 1.2) * (0.75 + 0.25 * Math.sin(t * 7));
      const shudder = KB.span(t, 1.08, 1.16, 1.2, 1.32);
      const tor = e.rig.torso;
      const hug = { x: F * 0.16 * tor.right, y: tor.bottom + 0.62 * (tor.top - tor.bottom) };
      reach(p, e.rig, 'R', hug, F, e.k * hunch, { hint: { x: 1, y: -1 }, layer: FRONT });
      const hugL = { x: hug.x - F * 0.05 * tor.right, y: hug.y - 0.08 * (tor.top - tor.bottom) };
      reach(p, e.rig, 'L', hugL, F, e.k * KB.span(t, 0.04, 0.3, 1.26, 1.58), { hint: { x: -1, y: -1 }, layer: FRONT });
      p.squash -= (0.05 * hunch - 0.02 * shudder) * e.k;
      p.headY -= 0.03 * hunch * e.k;
      p.headRot -= F * 0.08 * KB.span(t, 0.05, 0.35, 1.25, 1.6) * e.k;
      p.bodyRot += (0.04 * osc(t, 9) * tr + 0.06 * osc(t, 7, 0.4) * shudder) * e.k;
      p.headRot += (0.06 * osc(t, 9, 1.3) * tr + 0.1 * osc(t, 7, 1.6) * shudder) * e.k;
      p.armL += 0.05 * osc(t, 11) * tr * e.k;
      p.armR -= 0.05 * osc(t, 10.3, 0.7) * tr * e.k;
    },
  },
  wiggle: {
    // A little dance: knees give, arms out, the torso sways side to side on a bouncy beat with the
    // head swinging the other way a beat late, then KB.back to rest.
    seconds: 1.8,
    ease: 0.12,
    apply(p, e) {
      const t = e.t;
      const a = Math.min(1.3, e.A);
      const set = KB.span(t, 0, 0.3, 1.42, 1.75);
      const w = KB.span(t, 0.18, 0.4, 0.98, 1.2);
      const ph = (t - 0.25) * TAU * 2.2;
      const s = Math.sin(ph);
      // The dance takes the torso and head over from the idle sway, so the beat stays clean.
      to(p, 'bodyRot', 0.15 * a * s * w, e.k * set);
      to(p, 'headRot', -0.13 * a * Math.sin(ph - 0.7) * w, e.k * set);
      p.bodyY += 0.02 * a * s * s * w * e.k;
      p.squash -= (0.035 * set - 0.015 * Math.cos(2 * ph) * w) * e.k;
      to(p, 'armL', -(0.95 + 0.3 * Math.sin(ph - 0.4) * w) * set, e.k);
      to(p, 'armR', (0.85 - 0.3 * Math.sin(ph - 0.25) * w) * set, e.k);
      p.armLBend = mix(p.armLBend, -0.35 * set, e.k);
      p.armRBend = mix(p.armRBend, 0.35 * set, e.k);
      p.tail += 0.5 * Math.sin(ph * 1.5) * w * e.k;
    },
  },
  stretch: {
    // Hunch a little, then both arms sweep up overhead (the left leads), the body grows tall and
    // the head tips KB.back; hold, reaching a bit further and leaning to one side; let go with a sigh.
    seconds: 2.3,
    ease: 0.15,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const antic = KB.span(t, 0, 0.18, 0.2, 0.4);
      const upL = KB.back(t, 0.25, 0.88, 0.6) * (1 - seg(t, 1.55, 2.05));
      const upR = KB.back(t, 0.31, 0.95, 0.6) * (1 - seg(t, 1.58, 2.1));
      const drift = 0.05 * seg(t, 0.9, 1.25);
      to(p, 'armL', 0.1 * antic - (2.45 + drift) * upL, e.k);
      to(p, 'armR', -0.1 * antic + (2.52 + drift) * upR, e.k);
      const tall = KB.span(t, 0.35, 0.95, 1.5, 1.75);
      const sigh = KB.span(t, 1.6, 1.78, 1.8, 2.2);
      p.squash += (-0.03 * antic + 0.07 * tall - 0.035 * sigh) * e.k;
      p.bodyRot += (0.07 * KB.span(t, 0.92, 1.22, 1.55, 1.9) - F * 0.04 * antic) * e.k;
      p.headRot += (F * 0.18 * KB.span(t, 0.42, 1.05, 1.55, 1.9) - F * 0.1 * sigh) * e.k;
      p.headY -= 0.015 * sigh * e.k;
    },
  },
  shrug: {
    // Dunno: a tiny dip, then the shoulders pop up with the forearms curling palms-up out to the
    // sides and the head tilting over; hold it; the arms drop KB.back to the sides.
    seconds: 1.35,
    ease: 0.12,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const antic = KB.span(t, 0, 0.1, 0.1, 0.2);
      const popR = KB.back(t, 0.12, 0.36, 1.2) * (1 - seg(t, 0.8, 1.2));
      const popL = KB.back(t, 0.15, 0.39, 1.2) * (1 - seg(t, 0.83, 1.24));
      const drift = 0.06 * seg(t, 0.36, 0.72);
      to(p, 'armR', (0.38 + drift) * popR, e.k);
      to(p, 'armL', -(0.35 + drift) * popL, e.k);
      p.armRBend = mix(p.armRBend, 1.25 * popR, e.k);
      p.armLBend = mix(p.armLBend, -1.2 * popL, e.k);
      p.headY -= 0.04 * popR * e.k;
      p.headRot += 0.15 * KB.span(t, 0.2, 0.45, 0.85, 1.2) * e.k;
      p.squash += (0.03 * popR - 0.02 * antic) * e.k;
      p.bodyRot += F * 0.04 * popR * e.k;
    },
  },
  spin: {
    // Crouch, then a quick pirouette with the arms flung out and the feet leaving the floor for a
    // moment, land, and finish with a ta-da (arms up in a V) held, then KB.back to rest.
    seconds: 1.68,
    ease: 0.12,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const a = Math.min(1.4, e.A);
      const crouch = KB.span(t, 0, 0.18, 0.18, 0.3);
      p.spin = mix(p.spin, Math.cos(TAU * seg(t, 0.2, 0.74)), e.k);
      p.bodyY += 0.05 * a * (seg(t, 0.24, 0.44) - seg(t, 0.5, 0.7)) * e.k;
      const land = KB.span(t, 0.66, 0.74, 0.74, 0.9);
      const tadaR = KB.back(t, 0.72, 0.96, 1);
      const tadaL = KB.back(t, 0.75, 1.0, 1);
      p.squash += (-0.05 * crouch + 0.03 * KB.span(t, 0.22, 0.34, 0.5, 0.62) - 0.04 * land + 0.03 * tadaR * (1 - seg(t, 1.28, 1.62))) * e.k;
      p.bodyRot -= F * 0.08 * crouch * e.k;
      p.headRot += (-F * 0.08 * KB.span(t, 0.03, 0.2, 0.2, 0.34) + F * 0.1 * KB.span(t, 0.8, 1.0, 1.28, 1.62)) * e.k;
      // Arms: flung out in the turn, up in a V for the finish.
      to(p, 'armR', mix(1.15, 2.25, tadaR) * KB.span(t, 0.2, 0.4, 1.28, 1.64), e.k);
      to(p, 'armL', -mix(1.05, 2.15, tadaL) * KB.span(t, 0.22, 0.43, 1.31, 1.68), e.k);
    },
  },

  // ─── Соня ─────────────────────────────────────────────────────────────────────────────────
  perfectYawn: {
    seconds: 3,
    ease: 0.2,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0–0.4 a slow breath in (shoulders sag, chin dips) · 0.4–1.0 the yawn opens: arms rise wide,
      // the left one first, the head tips KS.back a beat later · 1.0–1.6 held at the top, trembling ·
      // 1.6–2.4 arms float down, heavy; the head falls forward past rest · 2.5 a satisfied nod.
      const antic = KS.span(t, 0, 0.35, 0.35, 0.75);
      const upL = KS.back(t, 0.35, 1.0, 0.8) * (1 - seg(t, 1.6, 2.45));
      const upR = KS.back(t, 0.45, 1.1, 0.8) * (1 - seg(t, 1.7, 2.55));
      const creep = 0.12 * seg(t, 1.0, 1.6);
      const trem = 0.025 * Math.sin(t * 38) * hold(t, 1.05, 1.6, 0.15);
      to(p, 'armL', 0.1 * antic - (2.2 + creep) * upL - trem, e.k);
      to(p, 'armR', -0.1 * antic + (2.05 + creep) * upR + trem, e.k);
      const headBack = KS.back(t, 0.5, 1.15, 0.6) * (1 - seg(t, 1.75, 2.3));
      const droop = KS.span(t, 1.95, 2.35, 2.4, 2.95);
      const nod = KS.span(t, 2.4, 2.55, 2.55, 2.8);
      p.headRot += F * (-0.08 * antic + 0.34 * headBack - 0.14 * droop - 0.1 * nod) * e.k;
      p.headY += 0.015 * headBack * e.k;
      p.bodyRot += F * 0.06 * upL * e.k;
      p.squash += (-0.03 * antic + 0.07 * upL - 0.03 * droop) * e.k;
    },
  },
  goodNight: {
    seconds: 6.5,
    loop: true,
    ease: 0.3,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const r = e.rig;
      // 0.1–0.8 hugs an invisible pillow to the chest, the cheek sinks onto it · 0.9–2.0 dozes off
      // standing: a slow sway that grows, the head droops · 1.85–2.3 a last sway back, then topples
      // forward like a tree, face first into the pillow (the hands carry it under the face) · 2.9
      // lazy feet kicking in the air, slowing down · from ~5 s asleep: breathing, a "z", now and then
      // a dreaming kick.
      const near = F > 0 ? 'R' : 'L';
      const far = F > 0 ? 'L' : 'R';
      const hug = seg(t, 0.1, 0.62);
      const hugFar = seg(t, 0.18, 0.72);
      const cheek = seg(t, 0.35, 0.9);
      const doze = seg(t, 0.9, 2.0);
      const sway = 0.05 * doze * Math.sin((t - 0.9) * 2.4) * (1 - seg(t, 1.85, 2.2));
      const wind = KS.span(t, 1.85, 2.1, 2.12, 2.35);
      // Accelerates like something tipping over, and still stops softly (a pillow).
      const fall = Math.pow(smooth((t - 2.15) / 0.8), 1.7);
      const cushion = KS.settle(t, 2.95, 2.2, 8);
      lie(p, -F * (1.45 * fall + 0.05 * cushion), e.k);
      // The pillow: hugged at the chest, carried up under the face on the way down.
      const up = seg(t, 2.05, 2.85);
      const chestX = F * (r.torso.right + 0.24);
      const faceX = r.head.x + F * 0.3 * r.head.w;
      const faceY = r.head.y - 0.45 * r.head.h;
      reach(p, r, near, { x: mix(chestX, faceX, up), y: mix(0.6 * r.torso.top, faceY, up) }, F, e.k * hug, { layer: FRONT });
      reach(p, r, far, { x: mix(chestX, faceX - F * 0.08, up), y: mix(0.3 * r.torso.top, faceY - 0.05, up) }, F, e.k * hugFar);
      p.bodyRot += F * (sway + 0.07 * wind) * e.k;
      p.headRot += -F * (0.14 * cheek + 0.16 * doze * (1 - up) - 0.05 * wind) * e.k;
      p.headRot += -F * 0.6 * sway * e.k;
      // Lying: the feet kick lazily in the air, one after the other, slowing down as sleep comes.
      const lying = seg(t, 2.9, 3.25);
      const kicking = lying * (1 - seg(t, 4.6, 6.0));
      const u = Math.max(0, t - 3.0);
      const kL = 0.5 - 0.5 * Math.cos(u * 3.1);
      const kR = 0.5 - 0.5 * Math.cos(Math.max(0, u - 0.45) * 3.1);
      const dream = KS.every(t, 5.3, 0.9, -2.1) * seg(t, 6.2, 6.8);
      p.legL += -F * (0.75 * kL * kicking + 0.35 * dream) * e.k;
      p.legR += -F * 0.65 * kR * kicking * e.k;
      const asleep = seg(t, 4.2, 5.5);
      p.squash += (0.03 * Math.sin(t * 1.25) + 0.01 * Math.sin(t * 0.43)) * asleep * e.k;
      p.squash -= 0.04 * KS.span(t, 2.87, 2.97, 2.97, 3.2) * e.k;
      const z = 4.6 + 2.8 * Math.max(0, Math.floor((t - 4.6) / 2.8));
      if (e.at(z)) e.fx({ kind: 'glyph', text: 'z' });
      p.frameState = 'idle';
    },
  },
  bigStretch: {
    seconds: 3.8,
    ease: 0.2,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0–0.4 scrunch (anticipation) · 0.35–1.0 arms shoot up, tall · 1.0–1.35 held, quivering ·
      // 1.35–1.85 over to one side, held · 2.15–2.8 across to the other through a small dip, held ·
      // 3.05–3.5 let go: the arms flop down and swing once, a big exhale.
      const antic = KS.span(t, 0, 0.35, 0.35, 0.6);
      const upL = KS.back(t, 0.35, 1.0, 0.7) * (1 - seg(t, 3.05, 3.45));
      const upR = KS.back(t, 0.42, 1.06, 0.7) * (1 - seg(t, 3.1, 3.5));
      const quiver = 0.02 * Math.sin(t * 40) * hold(t, 1.0, 1.4, 0.12);
      const flop = KS.settle(t, 3.4, 2.2, 7);
      const sideA = KS.back(t, 1.35, 1.85, 0.6);
      const sideB = KS.back(t, 2.15, 2.85, 0.6);
      const home = seg(t, 3.05, 3.55);
      const lean = (0.28 * sideA - 0.56 * sideB) * (1 - home);
      // The arms open a little as the body passes upright, so the hands travel on a U, not a line.
      const open = 0.3 * Math.sin(Math.PI * KS.clamp01((t - 2.15) / 0.7)) ** 2;
      to(p, 'armL', 0.1 * antic - (2.68 - open) * upL - quiver + 0.12 * flop, e.k);
      to(p, 'armR', -0.1 * antic + (2.62 - open) * upR + quiver - 0.1 * flop, e.k);
      p.bodyRot += F * lean * e.k;
      p.headRot += F * (0.14 * upL - 0.35 * lean * 0.5) * e.k;
      const dip = Math.sin(Math.PI * KS.clamp01((t - 2.15) / 0.7));
      p.squash += (-0.04 * antic + 0.07 * upL - 0.03 * dip - 0.03 * KS.span(t, 3.1, 3.3, 3.35, 3.75)) * e.k;
    },
  },
  shush: {
    seconds: 2,
    ease: 0.15,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0–0.2 hears something: the head comes up · 0.1–0.65 the finger rises to the lips ·
      // 0.6 leans in with it — "shhh", held with a second, smaller push at 1.05 · 1.4–1.85 down.
      const hear = KS.span(t, 0, 0.18, 0.2, 0.5);
      const rest = KS.snapArm(p, 'R');
      handToFace(p, e.rig, 'R', F, e.k * KS.back(t, 0.1, 0.65, 0.6), -0.2, 0.02 * seg(t, 0.55, 1.35));
      // Over the head from the very start of the rise, while the arm still hangs clear of it.
      if (e.k > 0.5 && t > 0.1 && t < 1.5) p.armRLayer = FRONT;
      KS.releaseArm(p, 'R', rest, seg(t, 1.35, 1.8), seg(t, 1.5, 1.9));
      const push = KS.back(t, 0.55, 0.75, 1.2) * (1 - seg(t, 1.35, 1.8)) + 0.4 * KS.span(t, 1.0, 1.08, 1.08, 1.3);
      const pushHead = KS.back(t, 0.62, 0.84, 1.2) * (1 - seg(t, 1.42, 1.9));
      p.bodyRot += -F * 0.08 * push * e.k;
      p.headRot += F * (0.1 * hear - 0.12 * pushHead) * e.k;
      p.squash += 0.02 * hear * e.k;
    },
  },
  nodOff: {
    seconds: 2.6,
    still: true,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0–0.8 the head droops · 0.85–1.05 half catches itself · 1.05–1.75 sinks deeper, the body
      // slumps after it · 1.75–1.9 jerks awake (the fast accent, one small overshoot) · wobbles once, settles.
      const droop1 = seg(t, 0, 0.8);
      const catch1 = KS.span(t, 0.85, 1.0, 1.0, 1.2);
      const droop2 = seg(t, 1.05, 1.75);
      const wake = seg(t, 1.75, 1.88);
      const sag = (0.32 * droop1 - 0.08 * catch1 + 0.34 * droop2) * (1 - wake);
      const jolt = KS.back(t, 1.75, 1.9, 2.2) * (1 - seg(t, 1.95, 2.5));
      p.headRot += F * (-sag + 0.06 * jolt + 0.05 * KS.settle(t, 1.9, 2.2, 6)) * e.k;
      const slump = seg(t, 0.2, 1.1) * 0.5 + 0.5 * seg(t, 1.15, 1.8);
      p.bodyRot += -F * 0.08 * slump * (1 - seg(t, 1.76, 1.95)) * e.k;
      p.squash += (-0.03 * slump * (1 - wake) + 0.03 * KS.span(t, 1.75, 1.85, 1.9, 2.2)) * e.k;
    },
  },

  // ─── Выжатый ──────────────────────────────────────────────────────────────────────────────
  fiveMoreMinutes: {
    seconds: 3,
    apply(p, e) {
      to(p, 'armR', e.F * 1.35 + 0.08 * osc(e.t, 2.5), e.k);
      to(p, 'headRot', -e.F * 0.32, e.k);
      p.squash -= 0.05 * e.k;
      p.bodyRot += 0.05 * osc(e.t, 0.5) * e.k;
    },
  },
  faceDesk: {
    seconds: 5,
    loop: true,
    ease: 0.25,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const r = e.rig;
      // The "facedesk": 0.05–0.6 a breath in, leaning back · 0.45–1.0 folds deep over an invisible
      // desk, the arms flung out along it, the head a beat behind · 1.0 first thunk of the forehead · then a cycle
      // every 2.6 s: lies there, slowly lifts the head (the palms stay on the desk), holds that
      // "why", and drops it — thunk — with one small bounce. What follows varies: a second, smaller
      // thunk, a limp slap of the palm on the desk, or a long sigh.
      const near = F > 0 ? 'R' : 'L';
      const far = F > 0 ? 'L' : 'R';
      const breath = KS.span(t, 0.05, 0.35, 0.4, 0.6);
      const bow = KS.back(t, 0.45, 1.0, 0.6);
      const headDown = 0.7 * seg(t, 0.6, 0.88) + 0.3 * seg(t, 0.88, 1.0);
      const hands = seg(t, 0.5, 0.95);
      const handsFar = seg(t, 0.56, 1.02);
      const rest = seg(t, 1.0, 1.6);
      let jolt = KS.settle(t, 1.0, 3, 9);
      // The cycle.
      const I = 1.3;
      const P = 2.6;
      const n = Math.floor((t - I) / P);
      const v = t < I ? -1 : t - I - n * P;
      const kind = hash(n * 13 + 5);
      // Up slowly, hold, a tiny extra lift (the wind-up), then it falls — accelerating, like a weight.
      const drop = Math.pow(smooth((v - 1.28) / 0.18), 1.6);
      const lift = seg(v, 0.45, 1.05) * (1 - drop) + 0.12 * KS.span(v, 1.1, 1.22, 1.22, 1.3);
      jolt += KS.settle(v, 1.46, 3, 9);
      let lift2 = 0;
      let pat = 0;
      let sigh = 0;
      if (kind < 0.4) {
        lift2 = KS.span(v, 1.7, 1.95, 2.02, 2.12);
        jolt += 0.6 * KS.settle(v, 2.12, 3, 11);
      } else if (kind < 0.75) {
        pat = KS.span(v, 1.7, 1.84, 1.86, 1.96) + 0.7 * KS.span(v, 2.02, 2.14, 2.16, 2.26);
      } else {
        sigh = KS.span(v, 1.6, 2.0, 2.05, 2.5);
        if (e.at(t - v + 1.7)) e.fx({ kind: 'glyph', text: '…' });
      }
      to(p, 'bodyRot', F * (0.05 * breath - 0.95 * bow + 0.2 * lift + 0.08 * lift2 + 0.05 * sigh), e.k);
      to(p, 'headRot', F * (0.08 * breath - 0.4 * headDown + 0.42 * lift + 0.22 * lift2 + 0.08 * sigh + 0.07 * jolt), e.k);
      p.squash += (0.03 * breath + 0.04 * sigh + 0.012 * Math.sin(t * 1.4) * rest) * e.k;
      p.squash -= 0.025 * (KS.span(v, 1.44, 1.52, 1.52, 1.7) + KS.span(t, 0.98, 1.06, 1.06, 1.25)) * e.k;
      // Palms flat on the desk: fixed points in the room, turned into torso space so they stay put
      // while the back bends and lifts.
      const deskY = 0.12;
      const c = Math.cos(-p.bodyRot);
      const s = Math.sin(-p.bodyRot);
      const local = (x: number, y: number) => ({ x: x * c - y * s, y: x * s + y * c });
      reach(p, r, near, local(F * 1.02, deskY + 0.18 * pat), F, e.k * hands);
      reach(p, r, far, local(F * 0.9, deskY + 0.01), F, e.k * handsFar);
      KS.feetUnderBow(p, r, F, e.k);
    },
  },
  fridayDance: {
    seconds: 4,
    loop: true,
    apply(p, e) {
      const beat = osc(e.t, 0.8);
      to(p, 'bodyRot', 0.14 * beat, e.k);
      to(p, 'armL', -1.5 + 0.35 * beat, e.k);
      to(p, 'armR', 1.5 + 0.35 * beat, e.k);
      to(p, 'headRot', -e.F * 0.12 - 0.1 * beat, e.k);
      to(p, 'legL', 0.15 * Math.max(0, beat), e.k);
      to(p, 'legR', -0.15 * Math.max(0, -beat), e.k);
      p.bodyY += 0.03 * Math.abs(osc(e.t, 0.8)) * e.k;
    },
  },
  rubFace: {
    seconds: 2.6,
    ease: 0.15,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0.1–0.55 both hands come up (the left leads), the head drops into them · 0.6–1.65 two slow,
      // heavy rubs down the KS.face, the right hand a little behind · held, KS.face in hands · 1.85–2.15
      // the hands drag off the KS.face · the arms drop, the head comes up with a small shake.
      const restL = KS.snapArm(p, 'L');
      const restR = KS.snapArm(p, 'R');
      const rubs = (x: number): number =>
        seg(x, 0.6, 0.95) - seg(x, 0.95, 1.12) + seg(x, 1.12, 1.47) - seg(x, 1.47, 1.62) + 1.3 * seg(x, 1.85, 2.15);
      handToFace(p, e.rig, 'L', F, e.k * KS.back(t, 0.1, 0.5, 0.4), 0.02 - 0.2 * rubs(t), -0.22);
      handToFace(p, e.rig, 'R', F, e.k * KS.back(t, 0.18, 0.58, 0.4), 0.02 - 0.2 * rubs(t - 0.1), 0.22);
      const dragL = seg(t, 1.85, 2.3);
      // …and they fall: the shoulders swing down first, the curl unwinds after.
      KS.releaseArm(p, 'L', restL, seg(t, 2.05, 2.4), seg(t, 2.15, 2.5));
      KS.releaseArm(p, 'R', restR, seg(t, 2.12, 2.46), seg(t, 2.22, 2.56));
      const into = seg(t, 0.35, 0.6) * (1 - seg(t, 2.0, 2.35));
      const shake = KS.settle(t, 2.15, 2.8, 5);
      to(p, 'headRot', -F * (0.14 * into + 0.06 * rubs(t - 0.06) * into + 0.08 * dragL * (1 - into)) + 0.08 * shake, e.k);
      p.squash -= 0.04 * seg(t, 0.2, 0.7) * (1 - seg(t, 2.1, 2.5)) * e.k;
      p.bodyRot += -F * 0.05 * into * e.k;
    },
  },
  neckRoll: {
    seconds: 2,
    still: true,
    ease: 0.2,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0–0.4 the head drops forward · 0.4–1.2 rolls round, low through the middle, to tipped KS.back ·
      // held a moment with the shoulders up · 1.35–1.8 KS.back upright (a small overshoot), shoulders drop.
      const drop = seg(t, 0, 0.4);
      const roll = seg(t, 0.4, 1.2);
      const home = KS.back(t, 1.35, 1.8, 0.8);
      const angle = mix(mix(0, -0.26, drop), 0.2, roll) * (1 - home);
      p.headRot += F * angle * e.k;
      p.headY -= (0.01 * drop + 0.02 * Math.sin(Math.PI * roll)) * (1 - home) * e.k;
      p.bodyRot += -F * 0.4 * 0.08 * angle * e.k;
      p.squash += (0.025 * KS.span(t, 1.0, 1.25, 1.35, 1.6) - 0.02 * KS.span(t, 1.45, 1.65, 1.7, 1.95)) * e.k;
    },
  },

  // ─── Лунатик ──────────────────────────────────────────────────────────────────────────────
  greetWardrobe: {
    seconds: 3,
    ease: 0.3,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0–0.4 stops, the head lifts as if it sensed someone · 0.4–0.9 a slow polite bow, the arms
      // sinking with it, held · 1.15–1.55 comes up, the right hand offered · 1.55–2.35 three
      // shrinking pumps of a handshake with the void · lets go, a small nod. All the while the KS.face
      // looks away, over the shoulder.
      const sense = seg(t, 0, 0.4);
      const bow = KS.back(t, 0.4, 0.9, 0.6) * (1 - seg(t, 1.15, 1.55));
      const bowHead = seg(t, 0.48, 1.0) * (1 - seg(t, 1.2, 1.62));
      const offer = KS.back(t, 1.15, 1.55, 0.7) * (1 - seg(t, 2.35, 2.75));
      const pump = Math.sin((t - 1.55) * TAU * 2.6) * mix(0.2, 0.08, seg(t, 1.55, 2.3)) * hold(t, 1.55, 2.35, 0.12);
      to(p, 'bodyRot', -F * 0.35 * bow, e.k);
      to(p, 'headRot', F * (0.12 + 0.12 * sense + 0.22 * bowHead) - F * 0.1 * KS.span(t, 2.45, 2.6, 2.6, 2.85), e.k);
      to(p, 'armL', F * mix(1.45, 0.35, Math.max(bow, 0.9 * offer)), e.k);
      to(p, 'armR', F * (mix(1.5, 0.45, bow * (1 - offer)) - 0.2 * offer + pump), e.k);
      p.squash += 0.012 * pump * e.k;
      KS.feetUnderBow(p, e.rig, F, e.k);
    },
  },
  sweep: {
    seconds: 4,
    loop: true,
    apply(p, e) {
      const s = osc(e.t, 0.6);
      reach(p, e.rig, 'L', ahead(e.rig, e.F, 0.3 + 0.12 * s, -0.5), e.F, e.k, { layer: FRONT });
      reach(p, e.rig, 'R', ahead(e.rig, e.F, 0.55 + 0.2 * s, -0.85), e.F, e.k, { layer: FRONT });
      to(p, 'bodyRot', -e.F * 0.12 + 0.07 * s, e.k);
      to(p, 'headRot', -e.F * 0.1, e.k);
    },
  },
  openFridge: {
    seconds: 4.4,
    ease: 0.3,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0–0.45 the hand drifts to the handle · 0.6–1.2 pulls the heavy door open, leaning KS.back ·
      // 1.3 leans in and stares… a long time · 2.0–2.6 the other hand reaches in, hesitates, comes
      // KS.back empty · 3.1–3.55 pushes the door shut (a small overshoot) · the arms float KS.back out.
      const handle = seg(t, 0, 0.45);
      const open = KS.back(t, 0.6, 1.2, 0.8) * (1 - seg(t, 3.1, 3.55));
      const shut = KS.back(t, 3.1, 3.55, 1.4) * (1 - seg(t, 3.7, 4.2));
      const pull = KS.span(t, 0.6, 0.9, 0.95, 1.4);
      const peer = seg(t, 1.25, 1.8) * (1 - seg(t, 3.0, 3.5));
      const grab = KS.span(t, 2.0, 2.45, 2.55, 3.0);
      to(p, 'armR', F * (1.5 - 0.25 * handle * (1 - open) - 1.1 * open + 0.2 * shut), e.k);
      to(p, 'armL', F * (1.45 - 0.35 * peer + 0.55 * grab), e.k);
      p.bodyRot += F * (0.07 * pull - 0.16 * peer - 0.05 * grab + 0.04 * shut) * e.k;
      to(p, 'headRot', F * (0.14 - 0.26 * peer + 0.05 * Math.sin(t * 2.2) * peer), e.k);
    },
  },
  waterPlants: {
    seconds: 3.6,
    ease: 0.3,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // Holds an invisible watering can in both hands · 0.5–0.9 tilts it (the KS.back hand up, the
      // front hand down), leaning in, and pours, held · 1.4 straightens it · 1.7–2.1 bends lower
      // to the next pot · 2.1–2.8 pours again, longer · 2.8–3.2 straightens up.
      const lift = KS.back(t, 0, 0.45, 0.6) * (1 - seg(t, 3.1, 3.55));
      const pour1 = KS.back(t, 0.5, 0.9, 0.7) * (1 - seg(t, 1.35, 1.7));
      const lower = seg(t, 1.6, 2.15) * (1 - seg(t, 2.8, 3.25));
      const pour2 = KS.back(t, 2.05, 2.45, 0.7) * (1 - seg(t, 2.8, 3.15));
      const pour = pour1 + pour2;
      const trickle = 0.02 * Math.sin(t * 9) * pour;
      to(p, 'armR', F * (1.5 - 0.35 * lift - 0.2 * lower + 0.3 * pour + trickle), e.k);
      to(p, 'armL', F * (1.45 - 0.15 * lift - 0.2 * lower - 0.18 * pour), e.k);
      p.bodyRot += F * (0.04 * lift * (1 - pour) - 0.1 * pour - 0.14 * lower) * e.k;
      p.headRot += -F * (0.08 * pour + 0.1 * lower) * e.k;
    },
  },
  straightenPicture: {
    seconds: 2,
    still: true,
    ease: 0.25,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      // 0–0.45 both hands rise to a picture ahead and above · 0.5 tilts it one way, 0.8 too far the
      // other, 1.1 level — the head tilting to judge, a little late · a small nod · hands KS.back out.
      const upR = KS.back(t, 0.05, 0.45, 0.6) * (1 - seg(t, 1.45, 1.9));
      const upL = KS.back(t, 0.1, 0.5, 0.6) * (1 - seg(t, 1.5, 1.95));
      const tilt = seg(t, 0.5, 0.75) - 1.6 * seg(t, 0.8, 1.05) + 0.6 * seg(t, 1.1, 1.3);
      const judge = seg(t - 0.1, 0.5, 0.75) - 1.6 * seg(t - 0.1, 0.8, 1.05) + 0.6 * seg(t - 0.1, 1.1, 1.3);
      // The right hand holds the frame's upper corner, the left (lower, so it clears the head) the other.
      to(p, 'armR', F * (1.5 + 0.7 * upR + 0.17 * tilt * upR), e.k);
      to(p, 'armL', F * (1.45 + 0.4 * upL - 0.17 * tilt * upL), e.k);
      p.headRot += F * (0.1 * upR + 0.07 * judge - 0.07 * KS.span(t, 1.35, 1.5, 1.5, 1.7)) * e.k;
    },
  },

  // ─── Трагик ───────────────────────────────────────────────────────────────────────────────
  faint: {
    seconds: 4,
    still: true,
    ease: 0.2,
    apply(p, e) {
      // 0.05–0.45 KT.back of the hand to the brow, chin up, rising a little ("ah…"); the other hand
      // flutters out · 1.0–1.2 the knees give (a sag) · 1.2–1.78 the swoon: falls KT.back, faster and
      // faster, one small bounce on the floor · lies limp, hand still on the brow, the free arm flung
      // above the head; it lifts weakly and flops (2.2–2.65) · 2.85–3.65 gets up, the head last · composes by 4.0.
      const t = e.t;
      const F = e.F;
      const k = e.k;
      const u = Math.min(1, Math.max(0, (t - 1.2) / 0.58));
      const land = KT.arch(t, 1.78, 2.02);
      const rise = seg(t, 2.85, 3.65);
      const down = (u * u - 0.05 * land) * (1 - rise);
      lie(p, F * 1.45 * down, k);
      // The hand stays on the brow all the way down and up — the pose of the whole piece.
      const brow = seg(t, 0.05, 0.45) * (1 - seg(t, 3.45, 3.85));
      handToFace(p, e.rig, 'R', F, k * brow, 0.18, 0.04);
      // Chin up at the brow, a sag before the fall, then the head lolls KT.back and comes up last.
      const chin = seg(t, 0.1, 0.55) * (1 - seg(t, 3.3, 3.9));
      const lag = KT.arch(t, 2.9, 3.75);
      p.headRot += F * (0.14 * chin + 0.12 * lag - 0.08 * KT.arch(t, 0.95, 1.3)) * k;
      p.squash += (0.03 * hold(t, 0.1, 0.95, 0.3) - 0.05 * KT.arch(t, 0.95, 1.3) + 0.03 * KT.arch(t, 3.35, 3.9)) * k;
      p.bodyRot += (-F * 0.06 * KT.arch(t, 0.95, 1.3) + F * 0.05 * hold(t, 0.2, 0.95, 0.3)) * k;
      // The free arm: fluttering out, flung loose as it falls, lying out; one weak lift, a flop.
      const flutter = hold(t, 0.35, 1.15, 0.25);
      const limp = seg(t, 1.15, 1.7) * (1 - seg(t, 2.95, 3.6));
      const lift = seg(t, 2.2, 2.48) * (1 - seg(t, 2.52, 2.64)) + 0.06 * KT.arch(t, 2.64, 2.8);
      const armL = mix(-0.55 - 0.05 * Math.sin(t * 9), F * (1.9 - 0.65 * lift), limp);
      to(p, 'armL', armL, k * Math.max(flutter, limp));
    },
  },
  soliloquy: {
    seconds: 5,
    loop: true,
    apply(p, e) {
      // "To be or not to be…": the skull held out on a palm, gazed at; the other hand on the heart.
      // 1.9–2.45 that hand is flung out and up to the heavens, head thrown KT.back (held to 3.5);
      // 3.5–4.4 it sinks KT.back to the heart with a sigh. The loop wraps at the rest pose, and every
      // declamation is a little different.
      const F = e.F;
      const k = e.k;
      const c = e.t % 5;
      const big = 0.85 + 0.3 * hash(Math.floor(e.t / 5) + 17);
      const drift = Math.sin((TAU * c) / 5);
      const skull = KT.front(e.rig, 'R', F, 0.8, 0.12 + 0.04 * drift);
      // Over the head's layer: the skull is held out in KT.front of the face (switched while hanging).
      reach(p, e.rig, 'R', skull, F, k, { hint: { x: 0, y: -1 }, layer: FRONT });
      const fling = KT.back(c, 1.9, 2.5, 1.2) * (1 - seg(c, 3.5, 4.4));
      handOnChest(p, e.rig, 'L', F, k * (1 - Math.min(1, fling)));
      armTo(p, 'L', -2.45 * big, 0, k * fling);
      const up = seg(c, 2.0, 2.6) * (1 - seg(c, 3.55, 4.5));
      const sigh = KT.arch(c, 3.9, 4.8);
      to(p, 'headRot', -F * 0.14 + F * 0.38 * big * up - F * 0.06 * sigh + 0.04 * drift, k);
      p.bodyRot += (F * 0.07 * up + 0.025 * drift) * k;
      p.squash += (0.03 * up - 0.03 * sigh) * k;
    },
  },
  whyMe: {
    seconds: 3.4,
    apply(p, e) {
      // 0.05–0.4 looks down at the dropped ice cream, the hand still reaching after it (held to
      // 0.95) · 0.9–1.2 a crouch, arms swing KT.back · 1.08–1.6 both arms thrown to the sky, head
      // KT.back, fists shaking once in a while ("WHY?!") to 2.3 · 2.35–2.8 the arms drop heavily,
      // a slump · envelope out.
      const t = e.t;
      const F = e.F;
      const k = e.k;
      const look = seg(t, 0.05, 0.4) * (1 - seg(t, 0.95, 1.25));
      const antic = KT.arch(t, 0.88, 1.24);
      const upL = KT.back(t, 1.08, 1.56, 1.1) * (1 - seg(t, 2.35, 2.75));
      const upR = KT.back(t, 1.14, 1.62, 1.1) * (1 - seg(t, 2.4, 2.8));
      const shake = 0.05 * Math.sin((t - 1.55) * TAU * 5) * hold(t, 1.6, 2.3, 0.15);
      const drop = KT.settle(t, 2.72, 2.2, 7);
      const slump = seg(t, 2.4, 2.8);
      to(p, 'armL', -0.2 * look + 0.25 * antic - 2.6 * upL + shake - 0.12 * drop, k);
      to(p, 'armR', F * 0.55 * look - F * 0.25 * antic + 2.5 * upR - shake + 0.12 * drop, k);
      const headUp = KT.back(t, 1.2, 1.62, 1.2) * (1 - seg(t, 2.4, 2.9));
      to(p, 'headRot', -F * 0.42 * look - F * 0.1 * antic + F * 0.45 * headUp - F * 0.28 * slump, k);
      p.bodyRot += F * (-0.08 * look - 0.06 * antic + 0.14 * upL - 0.1 * slump) * k;
      p.squash += (-0.05 * antic + 0.04 * upL - 0.03 * slump) * k;
    },
  },
  heartbreak: {
    seconds: 2.4,
    apply(p, e) {
      handOnChest(p, e.rig, 'R', e.F, e.k);
      const hit = bump(e.t, 0.15, 1.4);
      p.bodyRot += e.F * 0.3 * hit * e.k;
      p.legL += -e.F * 0.25 * hit * e.k;
      p.headRot += e.F * 0.25 * hit * e.k;
      p.bodyY -= 0.02 * hit * e.k;
    },
  },
  wipeTear: {
    seconds: 1.6,
    still: true,
    ease: 0.2,
    apply(p, e) {
      // 0.05–0.4 a knuckle to the eye, the head bowing · a dab (0.45), a still beat, another
      // (0.8) · 1.0 a sniff, the head comes up bravely · the hand goes down.
      const t = e.t;
      const F = e.F;
      const eye = seg(t, 0.03, 0.45) * (1 - seg(t, 1.1, 1.5));
      const dab = KT.arch(t, 0.42, 0.6) + KT.arch(t, 0.78, 0.96);
      handToFace(p, e.rig, 'R', F, e.k * eye, 0.02 - 0.05 * dab, 0.12);
      const sniff = KT.arch(t, 1.0, 1.3);
      p.headRot += F * (-0.12 * seg(t, 0.1, 0.45) * (1 - seg(t, 1.0, 1.35)) + 0.06 * sniff) * e.k;
      p.squash += 0.025 * sniff * e.k;
    },
  },

  // ─── Дворецкий ────────────────────────────────────────────────────────────────────────────
  disapprove: {
    seconds: 2.9,
    apply(p, e) {
      // 0.15–0.55 draws himself up, chin rising — looks down his nose (held) · 0.85–1.35 turns
      // his KT.back on it · 1.45 a tiny "hmph" · 1.75–2.0 a glance KT.back over the shoulder, and
      // away again · 2.1–2.6 turns round, the chin comes down last. Not a word.
      const t = e.t;
      const F = e.F;
      const k = e.k;
      const turn = seg(t, 0.85, 1.35) * (1 - seg(t, 2.1, 2.6)) - 0.2 * KT.arch(t, 1.72, 2.05);
      p.spin = mix(p.spin, Math.cos(Math.PI * turn), k);
      const chin = seg(t, 0.15, 0.55) * (1 - seg(t, 2.3, 2.85));
      p.headRot = mix(p.headRot, F * (0.24 * chin + 0.03 * seg(t, 0.55, 1.4) + 0.07 * KT.arch(t, 1.4, 1.65)), k);
      // Drawn up by the neck, not the body: a taller torso would plant the turning feet.
      p.headY += (0.02 * chin + 0.01 * KT.arch(t, 1.4, 1.65)) * k;
      p.bodyRot += F * 0.03 * chin * k;
    },
  },
  dustSpeck: {
    seconds: 2.4,
    ease: 0.15,
    apply(p, e) {
      // The right hand leaves the KT.back by the side (0–0.3), swings under and up to the left
      // shoulder (0.62), two crisp flicks (0.75, 0.98), a look at the fingertips in KT.front
      // (1.45–1.95) with one tiny shake, then out by the side (2.12) and behind the KT.back (2.38).
      // Moved in joint space (KT.armRoute): the arm never flips its curve on the way across.
      const t = e.t;
      const F = e.F;
      const rig = e.rig;
      const behind = KT.aim(rig, 'R', smallOfBack(rig, F), F, { x: 1, y: -0.4 });
      const side = KT.straight(0.75);
      const shoulder = KT.aim(rig, 'R', { x: rig.armL.x * 0.85, y: rig.armL.y - 0.05 }, F, { x: 0, y: -1 });
      const flicked = KT.aim(rig, 'R', { x: rig.armL.x * 0.85 - 0.08, y: rig.armL.y - 0.08 }, F, { x: 0, y: -1 });
      const tips = KT.aim(rig, 'R', KT.front(rig, 'R', F, 0.6, -0.4), F, { x: 1, y: -1 });
      const a = KT.armRoute(t, [
        [0, behind],
        [0.28, side],
        [0.36, side],
        [0.62, shoulder],
        [1.2, shoulder],
        [1.45, tips],
        [1.95, tips],
        [2.12, side],
        [2.18, side],
        [2.38, behind],
      ]);
      const flick = (t0: number) => seg(t, t0, t0 + 0.07) * (1 - seg(t, t0 + 0.1, t0 + 0.24));
      const f = flick(0.75) + flick(0.98);
      const arm = { angle: mix(a.angle, flicked.angle, f), bend: mix(a.bend, flicked.bend, f), scale: mix(a.scale, flicked.scale, f) };
      arm.angle += F * 0.08 * KT.arch(t, 1.7, 1.84);
      KT.setArm(p, 'R', arm, e.k, t > 0.3 && t < 2.15 ? 0 : BEHIND);
      p.headRot += -F * (0.16 * seg(t, 0.4, 0.7) * (1 - seg(t, 1.2, 1.45)) + 0.1 * hold(t, 1.35, 1.95, 0.2)) * e.k;
      p.headRot += F * 0.06 * KT.arch(t, 2.0, 2.4) * e.k;
    },
  },
  announceGuest: {
    seconds: 3,
    ease: 0.15,
    apply(p, e) {
      // 0–0.35 draws himself up · the right hand out by the side (0.3), then swung forward and up
      // to a presenting open arm (0.85), a small overshoot · held to 1.6 · 1.6–2.05 a crisp bow,
      // the hand sweeping to the waist · 2.25–2.55 up again · the hand out and behind (2.92).
      const t = e.t;
      const F = e.F;
      const rig = e.rig;
      const behind = KT.aim(rig, 'R', smallOfBack(rig, F), F, { x: 1, y: -0.4 });
      const side = KT.straight(0.75);
      const present = KT.straight(F * 2.0);
      const waist = KT.aim(rig, 'R', { x: F * 0.1, y: rig.torso.top * 0.42 }, F, { x: 1, y: -0.5 });
      const a = KT.armRoute(t, [
        [0.05, behind],
        [0.3, side],
        [0.36, side],
        [0.85, present],
        [1.6, present],
        [2.0, waist],
        [2.3, waist],
        [2.6, side],
        [2.66, side],
        [2.92, behind],
      ]);
      a.angle += F * 0.1 * KT.settle(t, 0.85, 2, 7);
      KT.setArm(p, 'R', a, e.k, t > 0.33 && t < 2.63 ? 0 : BEHIND);
      const bow = KT.back(t, 1.6, 2.05, 1) * (1 - seg(t, 2.25, 2.6));
      const headBow = seg(t, 1.66, 2.12) * (1 - seg(t, 2.3, 2.7));
      p.squash += 0.04 * seg(t, 0, 0.35) * (1 - seg(t, 1.5, 1.8)) * e.k;
      p.bodyRot += -F * 0.28 * bow * e.k;
      p.headRot += F * (0.12 * seg(t, 0.2, 0.6) * (1 - seg(t, 1.5, 1.8)) - 0.22 * headBow) * e.k;
    },
  },
  pourTea: {
    seconds: 3.4,
    ease: 0.15,
    apply(p, e) {
      // Both hands leave the KT.back by the sides; the left holds the cup low in KT.front, the right
      // the pot at chest height (0.64). 0.8–1.9 the pot rises high — the stream gets longer, not
      // a drop spilled; held · 2.0 a neat flick cuts the stream · 2.3–2.8 the cup is offered with
      // a small bow · both hands out and behind the KT.back by 3.3.
      const t = e.t;
      const F = e.F;
      const rig = e.rig;
      const behindL = KT.aim(rig, 'L', smallOfBack(rig, F), F, { x: -1, y: -0.4 });
      const behindR = KT.aim(rig, 'R', smallOfBack(rig, F), F, { x: 1, y: -0.4 });
      const cup = KT.aim(rig, 'L', KT.front(rig, 'L', F, 0.8, -0.6), F, { x: -1, y: -1 });
      const offer = KT.aim(rig, 'L', KT.front(rig, 'L', F, 0.92, -0.35), F, { x: -1, y: -1 });
      const pot = KT.aim(rig, 'R', KT.front(rig, 'R', F, 0.6, -0.1), F, { x: 1, y: -1 });
      const high = KT.aim(rig, 'R', KT.front(rig, 'R', F, 0.5, 0.85), F, { x: 1, y: -1 });
      const aL = KT.armRoute(t, [
        [0.02, behindL],
        [0.26, KT.straight(-0.75)],
        [0.32, KT.straight(-0.75)],
        [0.6, cup],
        [2.3, cup],
        [2.6, offer],
        [2.8, offer],
        [3.0, KT.straight(-0.75)],
        [3.05, KT.straight(-0.75)],
        [3.3, behindL],
      ]);
      const aR = KT.armRoute(t, [
        [0.06, behindR],
        [0.3, KT.straight(0.75)],
        [0.36, KT.straight(0.75)],
        [0.64, pot],
        [0.8, pot],
        [1.9, high],
        [2.25, high],
        [2.55, pot],
        [2.75, pot],
        [2.95, KT.straight(0.75)],
        [3.0, KT.straight(0.75)],
        [3.26, behindR],
      ]);
      // The flick: a quick turn of the pot, one small KT.settle.
      aR.angle += F * (0.2 * KT.arch(t, 1.98, 2.12) + 0.06 * KT.settle(t, 2.12, 2.5, 8));
      KT.setArm(p, 'L', aL, e.k, t > 0.29 && t < 3.03 ? 0 : BEHIND);
      KT.setArm(p, 'R', aR, e.k, t > 0.33 && t < 2.98 ? (t > 0.72 && t < 2.68 ? FRONT : 0) : BEHIND);
      const bow = KT.arch(t, 2.3, 2.9);
      p.bodyRot += -F * 0.08 * bow * e.k;
      p.headRot += -F * (0.16 * seg(t, 0.3, 0.7) * (1 - seg(t, 2.8, 3.2)) + 0.08 * bow) * e.k;
    },
  },
  fixCuff: {
    seconds: 1.6,
    still: true,
    ease: 0.15,
    apply(p, e) {
      // Hands out from behind the KT.back (0.26), meet at the waist in KT.front (0.52); the right one
      // tugs the left cuff twice (0.6, 0.76) and both rest a beat; a straightening of the KT.back
      // (1.1); hands out by the sides and behind again (1.55).
      const t = e.t;
      const F = e.F;
      const rig = e.rig;
      const cuffAt = KT.front(rig, 'L', F, 0.85, -0.8);
      const behindL = KT.aim(rig, 'L', smallOfBack(rig, F), F, { x: -1, y: -0.4 });
      const behindR = KT.aim(rig, 'R', smallOfBack(rig, F), F, { x: 1, y: -0.4 });
      const cuffL = KT.aim(rig, 'L', cuffAt, F, { x: -1, y: -1 });
      const cuffR = KT.aim(rig, 'R', { x: cuffAt.x + F * 0.06, y: cuffAt.y + 0.03 }, F, { x: 1, y: -1 });
      const tugR = KT.aim(rig, 'R', { x: cuffAt.x + F * 0.1, y: cuffAt.y + 0.02 }, F, { x: 1, y: -1 });
      const tug = (t0: number) => seg(t, t0, t0 + 0.07) * (1 - seg(t, t0 + 0.09, t0 + 0.18));
      const pull = tug(0.6) + tug(0.76);
      const aL = KT.armRoute(t, [
        [0, behindL],
        [0.24, KT.straight(-0.75)],
        [0.27, KT.straight(-0.75)],
        [0.5, cuffL],
        [1.12, cuffL],
        [1.3, KT.straight(-0.75)],
        [1.33, KT.straight(-0.75)],
        [1.55, behindL],
      ]);
      const aR = KT.armRoute(t, [
        [0.03, behindR],
        [0.27, KT.straight(0.75)],
        [0.3, KT.straight(0.75)],
        [0.54, cuffR],
        [1.1, cuffR],
        [1.28, KT.straight(0.75)],
        [1.31, KT.straight(0.75)],
        [1.53, behindR],
      ]);
      const r = { angle: mix(aR.angle, tugR.angle, pull), bend: mix(aR.bend, tugR.bend, pull), scale: mix(aR.scale, tugR.scale, pull) };
      KT.setArm(p, 'L', aL, e.k, t > 0.25 && t < 1.32 ? 0 : BEHIND);
      KT.setArm(p, 'R', r, e.k, t > 0.28 && t < 1.3 ? 0 : BEHIND);
      p.headRot += F * (-0.12 * seg(t, 0.35, 0.6) * (1 - seg(t, 1.1, 1.32)) + 0.04 * KT.arch(t, 1.12, 1.55)) * e.k;
      p.squash += 0.02 * KT.arch(t, 1.1, 1.5) * e.k;
    },
  },

  // ─── Дива ─────────────────────────────────────────────────────────────────────────────────
  airKiss: {
    seconds: 2,
    ease: 0.2,
    apply(p, e) {
      // 0.05–0.38 fingertips from the hip to the lips, the head tilted coyly · held, leaning in
      // (to 0.62) · 0.62–0.92 the kiss is blown: the hand sweeps out and up on an arc, a small
      // overshoot, ♥ at 0.8 · held with the chin up and a little shrug to 1.3 · KT.back to the hip.
      const t = e.t;
      const F = e.F;
      const k = e.k;
      const rig = e.rig;
      // Moved in joint space (KT.armRoute) so the curve never flips, whichever way the art faces.
      const hipK = KT.aim(rig, 'R', hip(rig, 'R'), F, { x: 1, y: 0.2 });
      const lips = KT.aim(rig, 'R', face(rig, F, -0.22, 0.04), F, { x: 1, y: 0 });
      const out = KT.straight(F * 2.2);
      const a = KT.armRoute(t, [
        [0.05, hipK],
        [0.38, lips],
        [0.62, lips],
        [0.92, out],
        [1.3, out],
        [1.7, hipK],
      ]);
      a.angle += F * 0.1 * (KT.back(t, 0.62, 0.92, 1.3) - seg(t, 0.62, 0.92));
      KT.setArm(p, 'R', a, k, t > 0.12 && t < 1.66 ? FRONT : 0);
      const lean = seg(t, 0.25, 0.4) * (1 - seg(t, 0.62, 0.78));
      const after = seg(t, 0.74, 1.0) * (1 - seg(t, 1.3, 1.75));
      p.bodyRot += F * (-0.05 * lean + 0.05 * after) * k;
      p.headRot += F * (0.1 * seg(t, 0.05, 0.4) * (1 - seg(t, 0.62, 0.8)) - 0.06 * lean + 0.16 * seg(t, 0.8, 1.05) * (1 - seg(t, 1.35, 1.8))) * k;
      p.squash += 0.025 * KT.arch(t, 0.98, 1.32) * k;
      to(p, 'armL', -0.3 - 0.12 * seg(t, 0.7, 1.0), k * hold(t, 0.1, 1.7, 0.3));
      if (e.at(0.8)) e.fx({ kind: 'glyph', text: '♥' });
    },
  },
  paparazzi: {
    seconds: 3.6,
    loop: true,
    ease: 0.2,
    apply(p, e) {
      // A new pose under every flash: each lasts 0.9 s — struck in 0.3 s with a small overshoot,
      // the flash (✦) as it lands, then held with a slow drift. Four poses in turn: hand behind
      // the head, hands on the hips, an arm up in a wave, a look over the shoulder.
      const F = e.F;
      const rig = e.rig;
      const c = e.t - 0.2;
      const n = Math.floor(c / 0.9);
      const u = c - n * 0.9;
      const x = Math.min(1, Math.max(0, u / 0.3));
      const q = x * x * x * (x * (6 * x - 15) + 10); // smootherstep: no jolt even on big moves
      const over = 0.07 * KT.arch(u, 0.2, 0.5); // a small overshoot of the angles (bends would curl)
      const drift = KT.arch(u, 0.3, 0.9);
      const pose = (i: number, x: Pose): void => {
        if (i < 0) return; // before the first flash: as she stood
        switch (i % 4) {
          case 0:
            reach(x, rig, 'L', backOfHead(rig, F), F, 1, { hint: { x: -1, y: 0.4 } });
            handOnHip(x, rig, 'R', F, 1);
            x.bodyRot += F * 0.06;
            x.headRot += F * 0.16;
            x.squash += 0.02;
            break;
          case 1:
            handOnHip(x, rig, 'L', F, 1);
            handOnHip(x, rig, 'R', F, 1);
            x.headRot += F * 0.22;
            x.bodyRot += 0.05;
            x.squash += 0.03;
            break;
          case 2:
            armTo(x, 'L', -2.6, 0, 1);
            handOnHip(x, rig, 'R', F, 1);
            x.bodyRot -= 0.07;
            x.headRot += F * 0.08 - 0.06;
            break;
          default:
            handToFace(x, rig, 'R', F, 1, -0.32, 0.05);
            armTo(x, 'L', -0.55, 0, 1);
            x.bodyRot -= F * 0.1;
            x.headRot += F * 0.28;
            break;
        }
      };
      const a: Pose = { ...p };
      const b: Pose = { ...p };
      pose(n - 1, a);
      pose(n, b);
      // Arm angles taken nearest the standing pose (IK may return the same angle ± 2π).
      for (const x of [a, b]) for (const key of ['armL', 'armR'] as const) x[key] -= TAU * Math.round((x[key] - p[key]) / TAU);
      for (const key of ['armL', 'armR', 'bodyRot', 'headRot'] as const) {
        p[key] = mix(p[key], mix(a[key], b[key], q) + (b[key] - a[key]) * over, e.k);
      }
      for (const key of ['armLBend', 'armRBend', 'armLScale', 'armRScale', 'squash'] as const) {
        p[key] = mix(p[key], mix(a[key], b[key], q), e.k);
      }
      p.bodyRot += F * 0.02 * drift * e.k;
      p.headRot += F * 0.03 * drift * e.k;
      // A hand going to or from the face is over the head for the whole move (switched at the hip).
      if (e.k > 0.35) {
        const moving = q > 0.02 && q < 0.98;
        p.armLLayer = moving ? Math.max(a.armLLayer, b.armLLayer) : q < 0.5 ? a.armLLayer : b.armLLayer;
        p.armRLayer = moving ? Math.max(a.armRLayer, b.armRLayer) : q < 0.5 ? a.armRLayer : b.armRLayer;
      }
      if (n >= 0 && e.at(0.2 + n * 0.9 + 0.28)) e.fx({ kind: 'glyph', text: '✦' });
    },
  },
  autograph: {
    seconds: 3,
    apply(p, e) {
      // 0.05–0.42 takes the notebook (left hand) and the pen (right) in KT.front, head down to it ·
      // 0.45–1.35 signs with little loops · 1.35–1.68 a flourish up and out on an arc, chin up
      // (held) · 1.95–2.35 hands the notebook KT.back with a gracious nod · envelope out.
      const t = e.t;
      const F = e.F;
      const k = e.k;
      const rig = e.rig;
      const pad = KT.front(rig, 'L', F, 0.8, -0.6);
      const hand = KT.back(t, 0.05, 0.38, 1) * (1 - seg(t, 2.5, 2.95));
      const give = KT.back(t, 1.95, 2.35, 1.2);
      reach(p, rig, 'L', KT.lerpPt(pad, KT.front(rig, 'L', F, 1.2, -0.35), give), F, k * hand, { hint: { x: -1, y: -1 } });
      const write = hold(t, 0.45, 1.4, 0.12);
      const w = t - 0.45;
      const pen = {
        x: pad.x + F * (0.02 + 0.07 * seg(t, 0.45, 1.35) + 0.022 * Math.sin(w * TAU * 3.2) * write),
        y: pad.y + 0.07 + 0.015 * Math.sin(w * TAU * 6.4 + 1) * write,
      };
      const flourish = KT.back(t, 1.35, 1.68, 1.4);
      const high = KT.front(rig, 'R', F, 0.75, 0.6);
      const penAt = { x: mix(pen.x, high.x, flourish) + F * 0.12 * KT.arch(t, 1.35, 1.68), y: mix(pen.y, high.y, flourish) };
      const penK = seg(t, 0.1, 0.42) * (1 - seg(t, 1.95, 2.4));
      reach(p, rig, 'R', penAt, F, k * penK);
      const look = seg(t, 0.12, 0.45) * (1 - seg(t, 1.38, 1.62));
      p.headRot += F * (-0.2 * look + 0.18 * seg(t, 1.42, 1.75) * (1 - seg(t, 1.95, 2.2)) - 0.1 * KT.arch(t, 2.0, 2.5)) * k;
      p.bodyRot += F * (0.05 * seg(t, 1.4, 1.7) * (1 - seg(t, 1.95, 2.2)) - 0.05 * KT.arch(t, 1.95, 2.55)) * k;
    },
  },
  hairFlip: {
    seconds: 1.7,
    ease: 0.15,
    apply(p, e) {
      // 0.05–0.3 the head dips, the left hand goes up to the hair · 0.3–0.55 the flip: the body
      // leads, the head is thrown KT.back a few frames later with a small overshoot, the hand sweeps
      // out and up high · held, chin up, to 0.95 · the arm floats down by 1.45; the right hand
      // never leaves the hip.
      const t = e.t;
      const F = e.F;
      const k = e.k;
      const rig = e.rig;
      const toHair = seg(t, 0.02, 0.3) * (1 - seg(t, 1.0, 1.45));
      // F = -1 for the solver: the left arm goes up by its own side (-x), never across the KT.front.
      reach(p, rig, 'L', temple(rig, 'L', 0.15), -1, k * toHair, { hint: { x: -1, y: -0.3 } });
      const sweep = KT.back(t, 0.3, 0.56, 1.3) * (1 - seg(t, 1.0, 1.45));
      armTo(p, 'L', -2.35, 0, k * Math.min(1, sweep));
      const dip = KT.arch(t, 0.02, 0.42);
      const flip = KT.back(t, 0.34, 0.6, 1.5) * (1 - seg(t, 1.0, 1.55));
      p.headRot += F * (-0.16 * dip + 0.42 * flip) * k;
      p.bodyRot += F * (-0.05 * dip + 0.1 * KT.back(t, 0.26, 0.5, 1) * (1 - seg(t, 0.95, 1.45))) * k;
      p.squash += 0.03 * flip * k;
    },
  },
  checkWatched: {
    seconds: 1.6,
    still: true,
    ease: 0.15,
    apply(p, e) {
      // A glance one way (held), a glance the other way (held) — nobody? — then she pulls herself
      // up and pops a hip, just in case someone is.
      const t = e.t;
      const F = e.F;
      const g1 = seg(t, 0.05, 0.25) * (1 - seg(t, 0.55, 0.75));
      const g2 = seg(t, 0.58, 0.78) * (1 - seg(t, 1.0, 1.2));
      const preen = seg(t, 1.02, 1.28) * (1 - seg(t, 1.35, 1.6));
      p.headRot += (F * 0.15 * g1 - F * 0.12 * g2 + F * 0.1 * preen) * e.k;
      p.bodyRot += (F * 0.03 * g1 - F * 0.02 * g2 + 0.05 * preen) * e.k;
      p.squash += 0.03 * preen * e.k;
    },
  },

  // ─── Мим ──────────────────────────────────────────────────────────────────────────────────
  mimeBox: {
    seconds: 4.4,
    ease: 0.15,
    apply(p, e) {
      // Trapped in a box, with mime stops: wind up → right palm on the wall (0.52, hold) → left
      // palm (0.97, hold) → the palms climb the walls in three clicks each → the ceiling (2.3):
      // squashed under it → it presses lower, the palms pat faster → frozen, a look round (3.3–3.6)
      // → gives up, the arms drop. The palms flatten on the glass (a small curl at the wrist).
      const t = e.t;
      const ready = seg(t, 0.02, 0.3);
      const wallR = KM.click(t, 0.3, 0.24);
      const wallL = KM.click(t, 0.75, 0.24);
      const climbR = KM.click(t, 1.3, 0.14) + KM.click(t, 1.55, 0.14) + KM.click(t, 1.8, 0.14);
      const climbL = KM.click(t, 1.42, 0.14) + KM.click(t, 1.67, 0.14) + KM.click(t, 1.92, 0.14);
      const offR = KM.arch(t, 1.28, 1.46) + KM.arch(t, 1.53, 1.71) + KM.arch(t, 1.78, 1.96);
      const offL = KM.arch(t, 1.4, 1.58) + KM.arch(t, 1.65, 1.83) + KM.arch(t, 1.9, 2.08);
      const ceilR = KM.back(t, 2.05, 2.3, 1.2);
      const ceilL = KM.back(t, 2.12, 2.37, 1.2);
      const lower = seg(t, 2.45, 3.3);
      const pats = hold(t, 2.45, 3.25, 0.12);
      const patF = 2.4 + 1.6 * seg(t, 2.45, 3.25);
      const patR = 0.11 * Math.sin(TAU * patF * (t - 2.45)) * pats;
      const patL = 0.11 * Math.sin(TAU * patF * (t - 2.45) + Math.PI) * pats;
      const drop = KM.back(t, 3.62, 4.05, 0.8);
      const aR = mix(0.9 * ready, 1.55, wallR) + 0.3 * climbR + 0.45 * ceilR - 0.4 * lower + patR;
      const aL = mix(-0.85 * ready, -1.55, wallL) - 0.3 * climbL - 0.42 * ceilL + 0.4 * lower + patL;
      to(p, 'armR', mix(aR, 0.3, drop), e.k);
      to(p, 'armL', mix(aL, -0.3, drop), e.k);
      // Palms: flat on the walls (tips up), lifted off for each KM.click, flat on the ceiling (tips out).
      const palmR = mix(0.5 * wallR * (1 - 0.8 * offR), -0.45, ceilR) * (1 - drop);
      const palmL = mix(-0.5 * wallL * (1 - 0.8 * offL), 0.45, ceilL) * (1 - drop);
      p.armRBend = mix(p.armRBend, palmR, e.k);
      p.armLBend = mix(p.armLBend, palmL, e.k);
      // Body: a small wind-up crouch, squashed by the ceiling, a sigh at the end.
      const crouch = KM.arch(t, 0, 0.4);
      const squashed = seg(t, 2.1, 2.4) * 0.06 + 0.03 * lower;
      to(p, 'squash', 1 - 0.03 * crouch - squashed * (1 - seg(t, 3.65, 4.1)) - 0.03 * KM.arch(t, 3.7, 4.2), e.k);
      to(p, 'bodyRot', 0, e.k);
      // Head: follows each palm out (late), ducks under the ceiling, one look left and right.
      const look = 0.1 * seg(t, 0.36, 0.6) * (1 - seg(t, 0.8, 1.05)) - 0.1 * seg(t, 0.82, 1.05) * (1 - seg(t, 1.2, 1.45));
      const duck = -e.F * 0.12 * seg(t, 2.15, 2.5) * (1 - seg(t, 3.7, 4.15));
      const glance = 0.13 * Math.sin((TAU * (t - 3.25)) / 0.7) * hold(t, 3.25, 3.95, 0.12);
      to(p, 'headRot', look + duck + glance, e.k);
    },
  },
  stairsDown: {
    seconds: 3.8,
    still: true,
    ease: 0.2,
    apply(p, e) {
      // Walks down invisible stairs in place: five steps down (each: a leg reaches forward, the
      // body drops a stair and settles), a peek round at the bottom, four steps KM.back up.
      const t = e.t;
      const F = e.F;
      let depth = 0;
      let liftL = 0;
      let liftR = 0;
      let nod = 0;
      const down = [0.3, 0.58, 0.86, 1.14, 1.42];
      const up = [2.25, 2.55, 2.85, 3.15];
      down.forEach((t0, i) => {
        depth += 0.12 * seg(t, t0 + 0.06, t0 + 0.24);
        const lift = seg(t, t0, t0 + 0.1) * (1 - seg(t, t0 + 0.12, t0 + 0.26));
        if (i % 2) liftR += lift;
        else liftL += lift;
        nod += KM.arch(t, t0 + 0.14, t0 + 0.36);
      });
      up.forEach((t0, i) => {
        depth -= 0.15 * seg(t, t0 + 0.05, t0 + 0.25);
        const lift = seg(t, t0, t0 + 0.12) * (1 - seg(t, t0 + 0.14, t0 + 0.28));
        if (i % 2) liftL += lift;
        else liftR += lift;
        nod += KM.arch(t, t0 + 0.12, t0 + 0.34);
      });
      p.figureY = mix(p.figureY, -depth, e.k);
      to(p, 'legL', F * 0.5 * liftL, e.k);
      to(p, 'legR', F * 0.5 * liftR, e.k);
      // Arms swing against the legs, a little apart like holding balance.
      to(p, 'armL', -0.18 + F * 0.3 * (liftR - 0.5 * liftL), e.k);
      to(p, 'armR', 0.18 + F * 0.3 * (liftL - 0.5 * liftR), e.k);
      to(p, 'bodyRot', 0, e.k);
      // The head nods a beat after each KM.step lands; at the bottom it peeks one way, then the other.
      const peek = 0.12 * Math.sin((TAU * (t - 1.72)) / 0.5) * hold(t, 1.72, 2.22, 0.1);
      to(p, 'headRot', -F * 0.05 * nod + peek, e.k);
    },
  },
  invisibleWall: {
    seconds: 4,
    loop: true,
    apply(p, e) {
      // Facing us behind a pane of glass: palms up on it either side of the head, walking across
      // it in mime stops — one hand at a time lifts off, clicks to a new spot (≈0.12 s, a tiny
      // overshoot) and presses flat while the other stays put. Crisp on purpose, never a teleport.
      const t = e.t;
      const F = e.F;
      const P = 0.42;
      const n = Math.floor(t / P);
      const len = e.rig.armR.length;
      const spot = (i: number, s: number) => {
        const j = Math.max(i, s);
        const sg = s ? -1 : 1;
        const sh = s ? e.rig.armL : e.rig.armR;
        return { x: sh.x + sg * len * (0.45 + 0.2 * hash(j * 3.1 + s)), y: sh.y + len * ((s ? -0.05 : 0.05) + 0.55 * hash(j * 1.7 + s * 5)) };
      };
      const palm = (s: number) => {
        const m = n - ((n - s + 2) % 2); // the latest move of this hand (R on even beats, L on odd)
        const u = KM.click(t, m * P, 0.14);
        const a = spot(m - 2, s);
        const b = spot(m, s);
        // Lifting off the glass: the hand draws in a little on the way.
        const off = 0.12 * len * KM.arch(t, m * P, m * P + 0.14) * (s ? 1 : -1);
        return { x: mix(a.x, b.x, u) + off, y: mix(a.y, b.y, u) };
      };
      const r = palm(0);
      const l = palm(1);
      KM.reachSide(p, e.rig, 'R', r, F, e.k, { x: 0.5, y: -1 });
      KM.reachSide(p, e.rig, 'L', l, F, e.k, { x: -0.5, y: -1 });
      // Every cycle a lean in and a peer through the glass; the head leans toward the higher palm.
      const peer = hold(t % 4, 2.3, 3.5, 0.3);
      to(p, 'bodyRot', -F * 0.07 * peer, e.k);
      to(p, 'headRot', (0.25 * (l.y - r.y)) / len - F * 0.08 * peer, e.k);
      p.squash += 0.02 * peer * e.k;
    },
  },
  balloon: {
    seconds: 4.4,
    ease: 0.2,
    apply(p, e) {
      // Hands to the mouth → three puffs, the balloon hand stepping out with each → the knot, a
      // twirl → the string hand goes up and the balloon lifts him: tiptoe, then off the floor,
      // looking up, legs dangling → drifts KM.back down, a soft landing, the arm comes down.
      const t = e.t;
      const F = e.F;
      const k = e.k;
      const mouth = seg(t, 0.05, 0.4);
      let grow = 0;
      let breath = 0;
      let blowHead = 0;
      for (const c of [0.55, 1.0, 1.45]) {
        grow += KM.back(t, c + 0.04, c + 0.28, 1.2);
        breath += 0.04 * KM.arch(t, c - 0.26, c) - 0.03 * KM.arch(t, c, c + 0.3);
        blowHead += KM.arch(t, c - 0.22, c + 0.03) - KM.arch(t, c + 0.03, c + 0.33);
      }
      const tie = seg(t, 1.8, 2.05);
      const twirl = hold(t, 2.02, 2.36, 0.06);
      const up = KM.back(t, 2.35, 2.75, 1);
      const armDown = seg(t, 3.85, 4.25);
      const dropL = seg(t, 2.3, 2.7);
      p.squash += breath * k;
      p.headRot += F * 0.06 * blowHead * k;
      // The left hand holds the neck at the mouth, then lets go and hangs a little out.
      handToFace(p, e.rig, 'L', F, k * mouth * (1 - dropL), -0.24, -0.05);
      armTo(p, 'L', -0.35, 0.1, k * dropL * (1 - armDown));
      // The right hand is the balloon's far side: it steps out and up with each puff, comes KM.back
      // for the knot, twirls it, then goes straight up holding the string.
      const mouthPt = KM.face(e.rig, F, -0.2, 0.08 * F);
      const g = mix(grow / 3, 0, tie);
      const spin = TAU * 5.8 * (t - 2.02);
      const balloonPt = {
        x: mouthPt.x + F * e.rig.head.w * (0.62 * g + 0.06 * Math.cos(spin) * twirl),
        y: mouthPt.y + e.rig.head.h * (0.3 * g + 0.08 * Math.sin(spin) * twirl),
      };
      reach(p, e.rig, 'R', balloonPt, F, k * mouth * (1 - up), { hint: { x: 0.5 + F * 0.3, y: -1 }, layer: FRONT });
      armTo(p, 'R', F * 2.95, -0.1 * F * KM.arch(t, 2.35, 2.9), k * up * (1 - armDown));
      // Over the head from the mouth until the arm is KM.back down at the side (clear of the head).
      if (k * mouth > 0.35 && armDown < 0.7) p.armRLayer = FRONT;
      // Lifted: tiptoe, then off the floor, drifting; down again with a small landing squash.
      const tiptoe = seg(t, 2.6, 2.85) * (1 - seg(t, 3.85, 4.1));
      const float = seg(t, 2.9, 3.4) * (1 - seg(t, 3.5, 3.95));
      p.bodyY += (0.04 * tiptoe + 0.16 * float + 0.012 * Math.sin(TAU * 1.3 * (t - 3.1)) * float) * k;
      p.squash += (0.03 * float - 0.05 * KM.arch(t, 3.88, 4.2)) * k;
      const dangle = seg(t, 3.0, 3.45) * (1 - seg(t, 3.5, 3.9));
      to(p, 'legL', -0.06 - F * 0.05 * dangle, dangle * k);
      to(p, 'legR', 0.06 + F * 0.1 * dangle, dangle * k);
      p.headRot += F * 0.28 * seg(t, 2.5, 3.0) * (1 - seg(t, 3.7, 4.2)) * k;
      to(p, 'bodyRot', 0, k);
    },
  },
  tipHat: {
    seconds: 1.5,
    still: true,
    ease: 0.2,
    apply(p, e) {
      // Hand up to the brim (0.4) → lifts the invisible hat with a small nod (hold 0.55–0.8) →
      // puts it KM.back → hand down. Small enough for an idle gag.
      const t = e.t;
      const F = e.F;
      const top = headTop(e.rig);
      const hand = seg(t, 0.05, 0.42) * (1 - seg(t, 1.0, 1.42));
      const lift = KM.back(t, 0.42, 0.6, 1.3) * (1 - seg(t, 0.8, 0.98));
      const target = { x: top.x + F * 0.14 * e.rig.head.w, y: top.y + e.rig.head.h * (0.04 + 0.26 * lift) };
      reach(p, e.rig, 'R', target, F, hand * e.k, { layer: FRONT });
      const nod = seg(t, 0.46, 0.68) * (1 - seg(t, 0.84, 1.08));
      p.headRot -= F * 0.13 * nod * e.k;
      p.bodyRot -= F * 0.05 * seg(t, 0.42, 0.62) * (1 - seg(t, 0.8, 1.02)) * e.k;
      to(p, 'armL', -0.3 - 0.12 * nod, e.k);
    },
  },

  // ─── Неспешный ────────────────────────────────────────────────────────────────────────────
  taiChi: {
    seconds: 9,
    loop: true,
    ease: 1,
    apply(p, e) {
      // Cloud hands, facing us: the arms float up into the form, then take turns — one rises out
      // to its side while the other sinks, crossing over, slowing where they turn; the hands trail
      // the arms like in water (a soft curl against the motion). The weight shifts toward the
      // rising arm; the head follows it late. Soft knees; the feet stay where they are.
      const t = e.t;
      const F = e.F;
      const flow = seg(t, 0.1, 1.8);
      const base = (TAU / 5) * (t - 1.2);
      const th = base + 0.22 * Math.sin(2 * base); // slower where the arms turn over
      const vel = Math.cos(th) * (1 + 0.44 * Math.cos(2 * base)); // ∝ how fast th moves
      const size = 1 + 0.08 * Math.sin((TAU * t) / 7.3); // no two sweeps alike
      armTo(p, 'R', 0.9 + 0.95 * size * Math.sin(th), -0.35 * vel, flow * e.k);
      armTo(p, 'L', -0.9 + 0.95 * size * Math.sin(th), -0.35 * vel, flow * e.k);
      to(p, 'bodyRot', 0.035 * Math.sin(th - 0.3) * flow, e.k);
      to(p, 'headRot', 0.07 * Math.sin(th - 0.8) * flow, e.k);
      // Soft knees: the figure sinks a little and the feet are solved KM.back onto the floor.
      const sink = 0.03 * seg(t, 0.2, 1.4);
      p.bodyY -= sink * e.k;
      for (const side of ['L', 'R'] as const) {
        const leg = side === 'L' ? e.rig.legL : e.rig.legR;
        KM.step(p, e.rig, side, { x: leg.x, y: leg.y - leg.length + sink }, F, e.k);
      }
    },
  },
  lateWave: {
    seconds: 4.4,
    ease: 0.35,
    apply(p, e) {
      // Nothing… the head slowly notices (0.3–1.2)… the arm floats up, the hand trailing like in
      // water (up by 2.2)… one long, slow wave there and KM.back… hold… and down again, trailing.
      const t = e.t;
      const up = KM.back(t, 0.8, 2.2, 0.6) * (1 - seg(t, 3.45, 4.2));
      const w = hold(t, 2.05, 3.55, 0.4);
      const ph = TAU * 0.6 * (t - 2.05);
      const flap = 0.34 * Math.sin(ph) * w;
      const trail = -0.4 * KM.arch(t, 0.8, 2.3) + 0.35 * KM.arch(t, 3.45, 4.25) - 0.42 * Math.cos(ph) * w;
      armTo(p, 'R', 2.3 * up + flap, trail, e.k);
      p.headRot += (0.09 * seg(t, 0.3, 1.2) + 0.04 * Math.sin(ph - 0.7) * w) * e.k;
      p.bodyRot += 0.04 * seg(t, 1.0, 2.4) * (1 - seg(t, 3.5, 4.3)) * e.k;
    },
  },
  slowJump: {
    seconds: 3.4,
    ease: 0.25,
    apply(p, e) {
      // A slow crouch (0.65) → a long stretch up, the right arm leading, the left late → floats at
      // the top, looking up (1.6–2.1) → sinks, arms coming down → lands with a soft squash and a nod.
      const t = e.t;
      const F = e.F;
      const crouch = seg(t, 0.05, 0.65) * (1 - seg(t, 0.7, 1.0));
      const air = seg(t, 0.75, 1.6) * (1 - seg(t, 2.05, 2.8));
      const drift = 0.02 * seg(t, 1.45, 1.75) * (1 - seg(t, 2.05, 2.6)); // hangs at the top 1.75–2.05
      const land = KM.arch(t, 2.72, 3.2);
      p.squash += (-0.08 * crouch + 0.04 * KM.arch(t, 0.75, 1.55) - 0.07 * land) * e.k;
      p.bodyRot += (-F * 0.14 * crouch - F * 0.07 * land) * e.k;
      p.bodyY += (0.55 * air + drift) * e.k;
      const upR = seg(t, 0.7, 1.5) * (1 - seg(t, 2.05, 2.75));
      const upL = seg(t, 0.8, 1.7) * (1 - seg(t, 2.12, 2.85));
      to(p, 'armR', -0.2 * crouch + 2.4 * upR, e.k);
      to(p, 'armL', 0.2 * crouch - 2.2 * upL, e.k);
      to(p, 'legL', -F * 0.3, air * e.k);
      to(p, 'legR', F * 0.35, seg(t, 0.85, 1.7) * (1 - seg(t, 2.0, 2.7)) * e.k);
      p.headRot += (F * 0.12 * seg(t, 1.2, 1.7) * (1 - seg(t, 2.1, 2.6)) - F * 0.1 * KM.arch(t, 2.85, 3.35)) * e.k;
      p.tail += 0.4 * air * e.k;
    },
  },
  slowGasp: {
    seconds: 3.6,
    ease: 0.4,
    apply(p, e) {
      // A small lean in ("hm?") → a slow rear KM.back, the left hand to the mouth first, the right
      // after, the head a beat behind the body → hold (2.2–2.8) → the hands lower, the body follows.
      const t = e.t;
      const F = e.F;
      const lean = KM.arch(t, 0, 0.5);
      const rear = seg(t, 0.35, 2.0) * (1 - seg(t, 2.8, 3.4));
      const headBack = seg(t, 0.65, 2.3) * (1 - seg(t, 3.05, 3.6));
      const handL = seg(t, 0.4, 1.9) * (1 - seg(t, 2.7, 3.35));
      const handR = seg(t, 0.62, 2.15) * (1 - seg(t, 2.78, 3.45));
      handToFace(p, e.rig, 'L', F, handL * e.k, -0.12, -0.3);
      handToFace(p, e.rig, 'R', F, handR * e.k, -0.16, 0.3);
      p.bodyRot += F * (-0.04 * lean + 0.15 * rear) * e.k;
      p.headRot += F * (-0.03 * KM.arch(t, 0.1, 0.62) + 0.13 * headBack) * e.k;
      p.squash += 0.04 * rear * e.k;
    },
  },
  slowScratch: {
    seconds: 3,
    still: true,
    ease: 0.3,
    apply(p, e) {
      // The hand drifts up to the KM.back of the head, three lazy scratches, and drifts down again.
      const t = e.t;
      const F = e.F;
      const up = seg(t, 0.1, 1.0) * (1 - seg(t, 2.2, 2.95));
      const strokes = hold(t, 0.95, 2.25, 0.25);
      const sc = Math.sin(TAU * 1.15 * (t - 0.95)) * strokes;
      const nape = backOfHead(e.rig, F);
      const target = { x: nape.x, y: nape.y + 0.07 * e.rig.head.h * sc };
      reach(p, e.rig, 'R', target, F, up * e.k, { layer: BEHIND, hint: { x: F * 0.6, y: 1 } });
      // Behind the torso only once the hand is up by the head (clear of the body both ways).
      p.armRLayer = up * e.k > 0.75 ? BEHIND : 0;
      p.headRot += (-F * 0.09 * seg(t, 0.35, 1.3) * (1 - seg(t, 2.2, 2.95)) + 0.025 * Math.sin(TAU * 1.15 * (t - 1.05)) * strokes) * e.k;
    },
  },

  // ─── Изучающий людей ──────────────────────────────────────────────────────────────────────
  tooFriendly: {
    seconds: 3,
    ease: 0.2,
    apply(p, e) {
      // "Be friendly", from the manual: arms open wide (the left a beat late), the head tilts in
      // three exact clicks — a little too far — and it holds that a little too long, arms creeping
      // wider; then "procedure complete": the head clicks KM.back upright and the arms drop.
      const t = e.t;
      const F = e.F;
      const drop = seg(t, 2.5, 2.88);
      const openR = KM.back(t, 0.05, 0.42, 1.2);
      const openL = KM.back(t, 0.12, 0.5, 1.2);
      const creep = 0.12 * seg(t, 1.3, 2.4);
      to(p, 'armR', (1.35 + creep) * openR * (1 - drop), e.k);
      to(p, 'armL', -(1.3 + creep) * openL * (1 - drop), e.k);
      const tilt = 0.17 * (KM.click(t, 0.62, 0.12) + KM.click(t, 0.88, 0.12) + KM.click(t, 1.14, 0.12)) + 0.04 * seg(t, 1.3, 2.4);
      to(p, 'headRot', tilt * (1 - seg(t, 2.42, 2.6)), e.k);
      to(p, 'bodyRot', -F * 0.05 * seg(t, 0.3, 0.8) * (1 - drop), e.k);
      p.squash += 0.02 * seg(t, 0.4, 1.0) * (1 - drop) * e.k;
    },
  },
  laughX3: {
    seconds: 1.6,
    ease: 0.1,
    apply(p, e) {
      // Hands on the belly and exactly three identical "ha"s — a quick jolt up, a slower sink.
      // Then the hands drop and it stands stock-still: silence.
      const t = e.t;
      const F = e.F;
      let h = 0;
      for (const c of [0.14, 0.43, 0.72]) h += seg(t, c, c + 0.08) * (1 - seg(t, c + 0.1, c + 0.27));
      const hands = seg(t, 0, 0.13) * (1 - seg(t, 1.0, 1.22));
      const handsL = seg(t, 0.03, 0.16) * (1 - seg(t, 1.02, 1.24));
      const r = e.rig.torso;
      const belly = { x: F * 0.12 * (r.right - r.left), y: r.bottom + 0.34 * (r.top - r.bottom) };
      reach(p, e.rig, 'R', belly, F, hands * e.k, { hint: { x: 1, y: -0.5 } });
      reach(p, e.rig, 'L', { x: belly.x - 0.02, y: belly.y - 0.01 }, F, handsL * e.k, { hint: { x: -1, y: -0.5 } });
      p.bodyY += 0.03 * h * e.k;
      p.squash += 0.04 * h * e.k;
      to(p, 'headRot', F * 0.12 * h, e.k);
      to(p, 'bodyRot', F * 0.04 * h, e.k);
    },
  },
  loading: {
    seconds: 2,
    loop: true,
    ease: 0.1,
    apply(p, e) {
      // Freezes; the head turns round and round like a loading spinner.
      to(p, 'armL', -0.06, e.k);
      to(p, 'armR', 0.06, e.k);
      to(p, 'bodyRot', 0, e.k);
      to(p, 'squash', 1, e.k);
      p.headRot = mix(p.headRot, -e.F * e.t * 4, seg(e.t, 0, 0.1) * e.k);
    },
  },
  glitch: {
    seconds: 1.4,
    ease: 0.05,
    apply(p, e) {
      // A buzz, and wrong frames on purpose — these snaps are the point. Each wrong frame is held
      // long enough to be seen (≥ 6 frames): an arm jumps up, the facing flips, a dropped frame
      // bumps the body; then it stands as if nothing happened.
      const t = e.t;
      const buzz = hold(t, 0.05, 1.15, 0.05);
      p.bodyRot += 0.04 * Math.sin(t * 90) * buzz * e.k;
      p.headRot += 0.06 * Math.sin(t * 77) * buzz * e.k;
      if (t > 0.32 && t < 0.58) {
        p.armR = 2.3;
        p.armRBend = 0;
        p.armRScale = 1;
      }
      if (t > 0.45 && t < 0.58) p.headRot += 0.35;
      if (t > 0.72 && t < 0.83) p.spin = -1;
      if (t > 0.95 && t < 1.05) p.bodyY += 0.06;
    },
  },

  // ─── Счётчик ──────────────────────────────────────────────────────────────────────────────
  countHeads: {
    seconds: 3.4,
    ease: 0.15,
    apply(p, e) {
      // Points at each Матия around in turn: raise and aim at the first (0.05–0.45) → "1" with a
      // little jab, hold → swing on to the second (1.0–1.3) → "2", hold → the third (1.8–2.1) →
      // "3", hold → a satisfied nod (2.4–2.95) while the arm comes down (2.75–3.3). The finger
      // arrives with a small overshoot; the head follows it a few frames late.
      const t = e.t;
      const aimAt = (u: number): number => 1.15 + 0.5 * KC.back(u, 1.0, 1.3, 1.4) + 0.5 * KC.back(u, 1.8, 2.1, 1.4);
      const raise = KC.back(t, 0.05, 0.45, 1.2) * (1 - seg(t, 2.75, 3.3));
      let jab = 0;
      for (const c of [0.45, 1.3, 2.1]) jab += KC.pulse(t, c - 0.06, c + 0.3, 0.06, 0.22);
      to(p, 'armR', mix(p.armR, e.F * (aimAt(t) + 0.1 * jab), raise), e.k);
      const look = seg(t, 0.1, 0.55) * (1 - seg(t, 2.8, 3.35));
      const nod = KC.pulse(t, 2.4, 2.95, 0.15, 0.3);
      to(p, 'headRot', e.F * (0.35 * (aimAt(t - 0.08) - 1.5) * look - 0.14 * nod), e.k);
      p.bodyRot -= e.F * 0.03 * jab * e.k;
      if (e.at(0.45)) e.fx({ kind: 'glyph', text: '1' });
      if (e.at(1.3)) e.fx({ kind: 'glyph', text: '2' });
      if (e.at(2.1)) e.fx({ kind: 'glyph', text: '3' });
    },
  },
  mentalMath: {
    seconds: 1.7,
    loop: true,
    apply(p, e) {
      // One sum per cycle: the finger writes a figure in the air in front of the face (0.1–0.85),
      // underlines it with a jab (0.88–1.1) — a symbol floats up — and the head tilts, weighing
      // the result, while the hand rests (1.1–1.7). The other hand sits on the hip. Each cycle's
      // figure is a little different; every term is KC.back at its start by the end of the cycle.
      const T = 1.7;
      const n = Math.floor(e.t / T);
      const c = e.t - n * T;
      const h = hash(n + 11);
      const len = e.rig.armR.length;
      const w = seg(c, 0.1, 0.85);
      const r = 0.17 * len;
      const jab = KC.pulse(c, 0.88, 1.35, 0.1, 0.25);
      const at = ahead(e.rig, e.F, 1.15, 0.35);
      const x = at.x + e.F * (r * (0.7 + 0.5 * h) * Math.sin(TAU * w) + 0.22 * len * jab);
      const y = at.y - r * (0.65 * (1 - Math.cos(TAU * w)) - 0.5 * Math.sin(2 * TAU * w)) - 0.05 * len * jab;
      reach(p, e.rig, 'R', { x, y }, e.F, e.k);
      KC.handOnHip(p, e.rig, 'L', e.F, e.k);
      const weigh = KC.pulse(c, 1.05, 1.68, 0.22, 0.3);
      to(p, 'headRot', e.F * (0.07 * KC.pulse(c, 0.02, 1.0, 0.2, 0.25) - 0.03 * jab) + 0.09 * weigh, e.k);
      if (e.at(n * T + 0.98)) e.fx({ kind: 'glyph', text: ['+', '7', '×', '3', '=', '21', '−', '4'][n % 8]! });
    },
  },
  countdown: {
    seconds: 3.9,
    ease: 0.2,
    apply(p, e) {
      // 0.0–0.4 the hand comes up in front of the face, fingers up. "3" 0.55, "2" 1.35, "1" 2.15:
      // each count pumps the hand down and KC.back, the head nodding along. 2.35–2.7 wind-up: a
      // crouch, the hand drops, the free arm swings KC.back. "0" 2.8: launch — both arms fly up (the
      // left a few frames later), a small hop, landing with a squash at 3.2; arms up till 3.45,
      // then down.
      const t = e.t;
      let beat = 0;
      let nod = 0;
      for (const c of [0.55, 1.35, 2.15]) {
        beat += KC.pulse(t, c - 0.08, c + 0.3, 0.08, 0.22);
        nod += KC.pulse(t, c - 0.03, c + 0.38, 0.1, 0.25);
      }
      const antic = seg(t, 2.35, 2.65) * (1 - seg(t, 2.68, 2.82));
      const show = seg(t, 0.02, 0.4) * (1 - seg(t, 2.62, 2.85));
      const hand = ahead(e.rig, e.F, 0.78 - 0.1 * beat, 0.62 - 0.2 * beat - 0.45 * antic);
      reach(p, e.rig, 'R', hand, e.F, e.k * show);
      to(p, 'armL', mix(p.armL, -e.F * 0.45, antic), e.k);
      const upR = KC.back(t, 2.7, 3.02, 1.2) * (1 - seg(t, 3.45, 3.85));
      const upL = KC.back(t, 2.76, 3.12, 1.2) * (1 - seg(t, 3.5, 3.88));
      to(p, 'armR', 2.8, e.k * upR);
      to(p, 'armL', -2.7, e.k * upL);
      const hop = seg(t, 2.8, 2.99) - seg(t, 3.01, 3.2);
      p.bodyY += 0.12 * hop * e.k;
      p.squash += (-0.06 * antic + 0.04 * hop - 0.07 * KC.pulse(t, 3.17, 3.45, 0.05, 0.22)) * e.k;
      p.bodyRot -= e.F * 0.08 * antic * e.k;
      p.headRot += e.F * (-0.09 * nod - 0.08 * antic + 0.16 * upR) * e.k;
      if (e.at(0.55)) e.fx({ kind: 'glyph', text: '3' });
      if (e.at(1.35)) e.fx({ kind: 'glyph', text: '2' });
      if (e.at(2.15)) e.fx({ kind: 'glyph', text: '1' });
      if (e.at(2.85)) e.fx({ kind: 'glyph', text: '0' });
    },
  },
  mindPalace: {
    seconds: 4.6,
    ease: 0.2,
    apply(p, e) {
      // 0.0–0.45 fingertips to the temples (the left a few frames later), head bowed — concentrating,
      // held to 1.2. 1.2–1.5 the right hand leaves for the air in front; the left stays. 1.55–3.0
      // flicks through invisible pictures: four quick flicks toward itself, a slower return and a
      // pause after each, a digit each. 3.05–3.3 stops, the hand sinks a little (a hush) — 3.3
      // "Found it!": the finger shoots up with a small rise, held to 3.95; then KC.back to rest.
      const t = e.t;
      const len = e.rig.armR.length;
      const tL = seg(t, 0.07, 0.47) * (1 - seg(t, 3.35, 3.75));
      const tR = seg(t, 0.02, 0.42) * (1 - seg(t, 1.2, 1.5));
      handToTemple(p, e.rig, 'L', e.F, e.k * tL);
      handToTemple(p, e.rig, 'R', e.F, e.k * tR);
      let flick = 0;
      let flickHead = 0;
      for (let i = 0; i < 4; i++) {
        const s = 1.55 + 0.38 * i;
        flick += seg(t, s, s + 0.12) - seg(t, s + 0.16, s + 0.34);
        flickHead += seg(t, s + 0.05, s + 0.2) - seg(t, s + 0.22, s + 0.4);
        if (e.at(s + 0.1)) e.fx({ kind: 'glyph', text: String(Math.floor(hash(i + 3) * 10)) });
      }
      const sw = seg(t, 1.2, 1.5) * (1 - seg(t, 3.25, 3.4));
      const hush = KC.pulse(t, 3.05, 3.4, 0.2, 0.08);
      reach(
        p,
        e.rig,
        'R',
        {
          x: e.F * len * (1.15 - 0.5 * flick),
          y: e.rig.armR.y + len * (0.3 + 0.1 * Math.sin(Math.PI * flick) - 0.12 * hush),
        },
        e.F,
        e.k * sw,
        { layer: FRONT },
      );
      const found = KC.back(t, 3.28, 3.46, 1.3) * (1 - seg(t, 3.95, 4.45));
      to(p, 'armR', e.F * 2.65, e.k * found);
      // From the KC.temple to the found finger the right arm stays drawn over the head: facing left,
      // its path crosses the face.
      if (e.k * Math.max(tR, sw, found) > 0.35) p.armRLayer = FRONT;
      const bow = seg(t, 0.05, 0.5) * (1 - seg(t, 1.3, 1.7));
      const foundHead = seg(t, 3.3, 3.6) * (1 - seg(t, 4.0, 4.5)); // the head comes up a few frames late
      to(p, 'headRot', e.F * (-0.13 * bow - 0.05 * flickHead + 0.12 * foundHead), e.k);
      p.bodyY += 0.03 * found * e.k;
      p.squash += 0.035 * found * e.k;
      if (e.at(3.33)) e.fx({ kind: 'glyph', text: '!' });
    },
  },
  tapFoot: {
    seconds: 1.6,
    still: true,
    apply(p, e) {
      // Keeps time with the foot: the toe lifts (0.2 s), a tiny beat up there, taps down (0.1 s) —
      // at 0.5, 0.9 and 1.3 — and the head nods on every tap, a couple of frames late.
      let tap = 0;
      let nod = 0;
      for (const c of [0.5, 0.9, 1.3]) {
        tap += KC.pulse(e.t, c - 0.3, c, 0.18, 0.1);
        nod += KC.pulse(e.t, c - 0.02, c + 0.24, 0.07, 0.17);
      }
      p.legR += e.F * 0.2 * tap * e.k;
      p.headRot -= e.F * 0.07 * nod * e.k;
      p.bodyRot += e.F * 0.015 * tap * e.k;
    },
  },

  // ─── Дух Пустоты ──────────────────────────────────────────────────────────────────────────
  dissolve: {
    seconds: 2,
    ease: 0.2,
    apply(p, e) {
      // 0.0–0.25 a gathering breath: widens and sinks a little. 0.25–0.7 turns edge-on and stretches
      // up into a thin line, the arms drawn in (the right a few frames later). 0.7–1.0 almost gone:
      // a thin line drifting up. 1.0–1.45 unfolds with a small overshoot — a touch wider than itself
      // — a ring below, the arms floating KC.back out.
      const t = e.t;
      const antic = seg(t, 0.02, 0.22) * (1 - seg(t, 0.25, 0.5));
      const thin = seg(t, 0.25, 0.7) * (1 - KC.back(t, 1.0, 1.45, 1.6));
      p.spin *= mix(1, 0.03, thin * e.k);
      p.squash += (-0.05 * antic + 0.1 * thin) * e.k;
      p.bodyY += 0.07 * seg(t, 0.3, 1.0) * (1 - seg(t, 1.05, 1.6)) * e.k;
      to(p, 'armL', -0.05, e.k * seg(t, 0.25, 0.6) * (1 - seg(t, 1.0, 1.5)));
      to(p, 'armR', 0.05, e.k * seg(t, 0.32, 0.68) * (1 - seg(t, 1.08, 1.6)));
      p.headRot += e.F * (-0.06 * antic + 0.08 * thin) * e.k;
      if (e.at(1.1)) e.fx({ kind: 'ring' });
    },
  },
  dive: {
    seconds: 3.6,
    still: true,
    ease: 0.2,
    apply(p, e) {
      // Dives into the white floor like into water and surfaces in the same spot.
      // 0.0–0.5 rises a little and sweeps both arms overhead (the left leads), legs closing
      // together; 0.5–0.65 a beat at the top, stretched tall. 0.6–1.1 tips over forward, head
      // first, and slides into the floor (a ring). 1.72–2.02 out of sight it turns upright again.
      // 1.95–2.8 surfaces arms first and bobs up a touch too far (a ring); 2.75–3.3 settles with
      // one shake and the arms float down.
      const t = e.t;
      to(p, 'armL', -2.95, e.k * seg(t, 0.05, 0.45) * (1 - seg(t, 2.85, 3.35)));
      to(p, 'armR', 2.9, e.k * seg(t, 0.1, 0.5) * (1 - seg(t, 2.8, 3.3)));
      const legs = e.k * seg(t, 0, 0.45) * (1 - seg(t, 2.9, 3.5));
      to(p, 'legL', 0, legs);
      to(p, 'legR', 0, legs);
      p.legLTurn = mix(p.legLTurn, 0, legs);
      p.legRTurn = mix(p.legRTurn, 0, legs);
      p.legLX = mix(p.legLX, 0, legs);
      p.legRX = mix(p.legRX, 0, legs);
      const tall = seg(t, 0.05, 0.5) * (1 - seg(t, 0.65, 1.0));
      p.bodyY += 0.12 * tall * e.k;
      p.squash += 0.05 * tall * e.k + 0.05 * KC.settle(t, 2.7, 2.6, 5) * e.k;
      const tip = seg(t, 0.6, 1.15) * (1 - seg(t, 1.72, 2.02));
      p.figurePivot = mix(p.figurePivot, 0.5, e.k);
      p.figureRot += -e.F * Math.PI * tip * e.k;
      const under = seg(t, 0.72, 1.75) * (1 - KC.back(t, 1.95, 2.8, 1.2));
      p.figureY = mix(p.figureY, -2.4 * under, e.k);
      p.headRot += e.F * 0.12 * KC.settle(t, 2.75, 2.6, 5) * e.k;
      if (e.at(0.95)) e.fx({ kind: 'ring' });
      if (e.at(2.1)) e.fx({ kind: 'ring' });
    },
  },
  ripple: {
    seconds: 2.4,
    ease: 0.2,
    apply(p, e) {
      // 0.0–0.45 leans forward and reaches down toward the floor below, the head looking down;
      // 0.55 touches the surface of the void — the hand and body dip — a ring; watches it spread.
      // 1.05 a second, lighter touch — another ring; watches. 1.6–2.4 straightens, the head last.
      const t = e.t;
      const lean = seg(t, 0.02, 0.45) * (1 - seg(t, 1.6, 2.2));
      const dip = KC.pulse(t, 0.45, 0.85, 0.1, 0.25) + 0.6 * KC.pulse(t, 0.97, 1.35, 0.08, 0.25);
      to(p, 'armR', e.F * (1.05 - 0.28 * dip), e.k * KC.back(t, 0.02, 0.45, 1) * (1 - seg(t, 1.65, 2.25)));
      to(p, 'armL', -e.F * 0.4, e.k * seg(t, 0.08, 0.5) * (1 - seg(t, 1.6, 2.2)));
      p.bodyRot -= e.F * (0.3 * lean + 0.05 * dip) * e.k;
      p.bodyY -= 0.04 * dip * e.k;
      const look = seg(t, 0.1, 0.55) * (1 - seg(t, 1.75, 2.35));
      p.headRot -= e.F * (0.22 * look + 0.06 * KC.pulse(t, 0.5, 0.9, 0.1, 0.25)) * e.k;
      if (e.at(0.55)) e.fx({ kind: 'ring' });
      if (e.at(1.05)) e.fx({ kind: 'ring' });
    },
  },
  welcome: {
    seconds: 2.9,
    ease: 0.25,
    apply(p, e) {
      // 0.0–0.35 gathers: the arms draw in a little. 0.35–1.0 opens wide — the left a few frames
      // ahead — a touch past level, settling; the head rises. Held to 1.35. 1.35–1.85 a slow bow
      // from the waist, the head following late; held to 2.1. 2.1–2.9 rises, arms float down.
      const t = e.t;
      const gather = seg(t, 0, 0.3) * (1 - seg(t, 0.35, 0.6));
      const openL = KC.back(t, 0.33, 0.95, 1.3) * (1 - seg(t, 2.15, 2.85));
      const openR = KC.back(t, 0.4, 1.02, 1.3) * (1 - seg(t, 2.2, 2.88));
      to(p, 'armL', mix(p.armL, -0.1, gather), e.k);
      to(p, 'armR', mix(p.armR, 0.1, gather), e.k);
      to(p, 'armL', -1.6, e.k * openL);
      to(p, 'armR', 1.55, e.k * openR);
      p.bodyRot -= e.F * 0.32 * KC.pulse(t, 1.35, 2.55, 0.5, 0.45) * e.k;
      p.headRot += e.F * (0.08 * KC.pulse(t, 0.45, 1.5, 0.35, 0.2) - 0.18 * KC.pulse(t, 1.45, 2.7, 0.5, 0.45)) * e.k;
    },
  },
  somersault: {
    seconds: 2.7,
    still: true,
    ease: 0.1,
    apply(p, e) {
      // A lazy full turn in the air, around the middle of the body. 0.0–0.3 tucks: sinks a little,
      // curls, arms hug in, head down. 0.3–2.25 turns over backwards, slow at both ends, a couple
      // of degrees past upright and KC.back. 2.15–2.55 unfolds with a small stretch.
      const t = e.t;
      const tuck = KC.pulse(t, 0.02, 2.3, 0.3, 0.35);
      const r = KC.back(t, 0.3, 2.25, 0.3);
      // Past half a turn the same angle is written as r − 1 turns, so the envelope fades toward
      // upright by the short way if the gag is cut off.
      p.figurePivot = 0.85;
      p.figureRot += e.F * TAU * (r > 0.5 ? r - 1 : r) * e.k;
      p.bodyY += 0.2 * KC.pulse(t, 0.15, 2.45, 0.6, 0.55) * e.k;
      to(p, 'armL', e.F * 0.75, e.k * tuck);
      to(p, 'armR', e.F * 0.6, e.k * KC.pulse(t, 0.06, 2.36, 0.3, 0.35));
      p.headRot -= e.F * 0.2 * tuck * e.k;
      p.squash += (-0.05 * tuck + 0.04 * KC.pulse(t, 2.15, 2.6, 0.12, 0.3)) * e.k;
    },
  },

  // ─── Суетливый ────────────────────────────────────────────────────────────────────────────
  startStop: {
    seconds: 3.4,
    ease: 0.15,
    apply(p, e) {
      // Starts one thing after another and drops each. 0.0–0.3 the right arm shoots up to wave;
      // two waves — 0.75 freezes mid-wave, head darting aside (no…). 0.9–1.15 the hands fly
      // together over the head; two claps at 1.25 and 1.45 — freezes, hands apart. 1.7–1.82 a quick
      // crouch, one hop, lands 2.2 with a squash — and stops. 2.35–2.55 a shrug, held to 2.95.
      const t = e.t;
      // The right arm stays up from the wave into the clap; the left joins it for the clap.
      const upR = KC.back(t, 0.0, 0.48, 1.1) * (1 - seg(t, 1.62, 1.84));
      const clapW = seg(t, 0.88, 1.12) * (1 - seg(t, 1.62, 1.82));
      const flap = Math.sin((t - 0.3) * 14) * 0.3 * seg(t, 0.22, 0.34) * (1 - seg(t, 0.62, 0.75));
      let gap = 1;
      for (const c of [1.25, 1.45]) gap -= KC.pulse(t, c - 0.08, c + 0.09, 0.08, 0.08);
      // Clapping over the head: the hands meet above it, the right a hair higher.
      to(p, 'armR', mix(2.5 + flap, 2.75 - 0.32 * gap, seg(t, 0.88, 1.12)), e.k * upR);
      p.armRBend = mix(p.armRBend, -0.25 * Math.cos((t - 0.3) * 14) * seg(t, 0.22, 0.34) * (1 - seg(t, 0.62, 0.75)), e.k * upR);
      to(p, 'armL', -2.8 + 0.3 * gap, e.k * clapW);
      const antic = seg(t, 1.7, 1.8) * (1 - seg(t, 1.82, 1.9));
      const hop = seg(t, 1.82, 2.0) - seg(t, 2.02, 2.2);
      const land = KC.pulse(t, 2.18, 2.45, 0.05, 0.2);
      p.bodyY += 0.1 * hop * e.k;
      const hopArms = KC.pulse(t, 1.8, 2.32, 0.15, 0.2);
      to(p, 'armL', -1.25, e.k * hopArms);
      to(p, 'armR', 1.35, e.k * KC.pulse(t, 1.83, 2.35, 0.15, 0.2));
      const shrug = KC.back(t, 2.35, 2.55, 1.2) * (1 - seg(t, 2.95, 3.35));
      to(p, 'armL', -0.55, e.k * shrug);
      to(p, 'armR', 0.6, e.k * shrug);
      p.squash += (-0.06 * antic + 0.04 * hop - 0.06 * land + 0.03 * shrug) * e.k;
      p.headRot += (e.F * 0.12 * KC.pulse(t, 0.75, 1.1, 0.08, 0.15) - e.F * 0.1 * KC.pulse(t, 1.55, 1.85, 0.08, 0.15) + 0.14 * shrug) * e.k;
    },
  },
  forgotWhy: {
    seconds: 3.4,
    ease: 0.15,
    apply(p, e) {
      // 0.0–0.3 "Oh, I know!": the finger shoots up (overshoot), a '!'. 0.3–0.7 holds it — and the
      // thought is gone: 0.7–1.15 the finger sags, the head tilts, a '?'. 1.15–1.45 the hand goes
      // to the KC.temple and taps it twice (1.55, 1.8), looking one way, then the other. 2.35–2.6
      // gives up: a shrug, held to 2.95; then KC.back to rest.
      const t = e.t;
      const len = e.rig.armR.length;
      const finger = KC.back(t, 0.02, 0.45, 1.1) * (1 - seg(t, 1.15, 1.45));
      to(p, 'armR', e.F * mix(2.4, 1.55, seg(t, 0.7, 1.15)), e.k * finger);
      const tw = seg(t, 1.15, 1.45) * (1 - seg(t, 2.25, 2.5));
      let tap = 0;
      for (const c of [1.55, 1.8]) tap += KC.pulse(t, c, c + 0.2, 0.08, 0.12);
      const at = KC.temple(e.rig, 'R', 0.05);
      reach(p, e.rig, 'R', { x: at.x + 0.07 * len * tap, y: at.y }, e.F, e.k * tw, { hint: { x: 1, y: -0.3 }, layer: FRONT });
      // Over the head from the moment the hand heads for the KC.temple (facing left it crosses the face).
      if (e.k * (finger + tw) > 0.35 && t > 1.0 && t < 2.45) p.armRLayer = FRONT;
      const shrug = KC.back(t, 2.35, 2.6, 1.2) * (1 - seg(t, 2.95, 3.35));
      to(p, 'armL', -0.6, e.k * shrug);
      to(p, 'armR', 0.65, e.k * shrug);
      p.squash += (0.02 * finger * (1 - seg(t, 0.6, 1.0)) + 0.03 * shrug) * e.k;
      p.headRot += (e.F * 0.1 * finger * (1 - seg(t, 0.6, 1.0)) + 0.12 * KC.pulse(t, 0.75, 1.5, 0.3, 0.2)
        + 0.1 * KC.pulse(t, 1.5, 1.95, 0.12, 0.15) - 0.1 * KC.pulse(t, 1.95, 2.4, 0.12, 0.15) + 0.12 * shrug) * e.k;
      if (e.at(0.2)) e.fx({ kind: 'glyph', text: '!' });
      if (e.at(1.05)) e.fx({ kind: 'glyph', text: '?' });
    },
  },
  lookThere: {
    seconds: 2.6,
    apply(p, e) {
      to(p, 'armR', e.F * 1.7 + 0.08 * osc(e.t, 8), e.k);
      // The pointing arm is drawn over the head.
      if (e.k > 0.35) p.armRLayer = FRONT;
      to(p, 'headRot', -e.F * 0.1, e.k);
      p.bodyY += 0.06 * Math.abs(osc(e.t, 2)) * hold(e.t, 0.3, 2.1) * e.k;
    },
  },
  twirl: {
    seconds: 1.4,
    loop: true,
    apply(p, e) {
      p.spin = mix(1, Math.cos((TAU * e.t) / 1.4), e.k);
      to(p, 'armL', -1.3, e.k);
      to(p, 'armR', 1.3, e.k);
      p.bodyY += 0.02 * Math.abs(osc(e.t, 1.4)) * e.k;
      to(p, 'headRot', 0.15, e.k);
    },
  },
  shuffleFeet: {
    seconds: 1.3,
    still: true,
    apply(p, e) {
      p.legL += e.F * 0.18 * Math.max(0, osc(e.t, 2.5)) * e.k;
      p.legR += e.F * 0.18 * Math.max(0, -osc(e.t, 2.5)) * e.k;
      p.bodyY += 0.01 * Math.abs(osc(e.t, 2.5)) * e.k;
    },
  },

  // ─── Дед у подъезда ───────────────────────────────────────────────────────────────────────
  // His rest pose (the grandpa style) is hunched with both hands clasped behind the back. A
  // gesture brings the arm on the side he looks toward out to hang at his side first — only there
  // does it leave the layer behind the torso (G.freedLayer) — and puts it back the same way.
  // Slow, heavy moves with long holds; the head keeps his "chin up" rest tilt (F * 0.14).
  inMyDay: {
    // "In my day…": draws himself up, raises a forefinger, wags it three times (smaller each
    // time) while leaning in on the listener, jabs the last word home and holds it, puts the hand
    // away.
    // 0–0.4 draws up · 0.15–0.45 hand out · 0.4–0.95 finger up (overshoot) · 0.9–1.9 three wags ·
    // 1.95–2.07 jab, hold to 2.45 · 2.45–3.1 hand back behind.
    seconds: 3.35,
    ease: 0.2,
    apply(p, e) {
      const { t, F, k } = e;
      const a = G.lead(F);
      const s = F; // sideSign(a)
      const up = seg(t, 0.02, 0.4) * (1 - seg(t, 2.5, 3.05));
      const out = seg(t, 0.15, 0.45) * (1 - seg(t, 2.75, 3.1));
      const raise = G.arrive(t, 0.4, 0.95, 1.2) * (1 - seg(t, 2.45, 2.9));
      const wagW = seg(t, 0.85, 1.0) * (1 - seg(t, 1.75, 1.95));
      const wag = Math.sin((t - 0.9) * TAU * 2.1) * mix(1, 0.55, G.clamp01((t - 0.9) / 1.0)) * wagW;
      const jab = G.arrive(t, 1.95, 2.08, 1.5);
      G.unclasp(p, a, out, k);
      G.limb(p, a, s * (2.4 - 0.3 * jab + 0.12 * wag), s * (0.4 + 0.5 * wag + 0.25 * jab), raise * k);
      G.freedLayer(p, a, k, 0);
      // Leans in on the listener while lecturing; the head nods the wags a few frames late and
      // drops a firm nod on the jab.
      const lean = seg(t, 0.8, 1.3) * (1 - seg(t, 2.45, 3.05));
      const nod = Math.sin((t - 0.95) * TAU * 2.1) * wagW;
      const firm = seg(t, 1.99, 2.13) * (1 - seg(t, 2.45, 2.95));
      p.bodyRot += F * (0.1 * up - 0.07 * lean - 0.04 * jab * (1 - seg(t, 2.45, 2.95))) * k;
      p.headRot = mix(p.headRot, F * (0.14 + 0.06 * up - 0.035 * nod - 0.09 * firm), k);
      p.squash += (0.025 * up + 0.01 * firm) * k;
    },
  },
  backAche: {
    // "Oof, my back": sags, straightens in three creaky steps with the hands pressing the small of
    // the back, arches with the chin up, holds — then the back gives with a tiny creak and he sinks
    // back into his hunch with a long exhale. The steps are deliberate staccato (0.14 s each).
    // 0–0.35 sags · 0.5 / 0.9 / 1.3 creaks up · 1.55–1.95 arch, hold to 2.3 · 2.3 creak ·
    // 2.45–3.25 relief.
    seconds: 3.6,
    ease: 0.2,
    apply(p, e) {
      const { t, F, k } = e;
      const sag = seg(t, 0.02, 0.35) * (1 - seg(t, 0.45, 0.75));
      const creakUp = (x: number): number => (seg(x, 0.5, 0.64) + seg(x, 0.9, 1.04) + seg(x, 1.3, 1.44)) / 3;
      const arch = seg(t, 1.55, 1.95);
      const down = seg(t, 2.45, 3.25);
      const give = G.pulse(t, 2.3, 0.07, 0.3);
      const straight = (0.3 * creakUp(t) + 0.14 * arch) * (1 - down);
      p.bodyRot += F * (straight - 0.06 * sag - 0.03 * give) * k;
      // The head follows each step late and dips a little after it (one small settle).
      const lag = (0.3 * creakUp(t - 0.07) + 0.14 * seg(t, 1.62, 2.05)) * (1 - seg(t, 2.52, 3.35));
      const settle = [0.5, 0.9, 1.3].reduce((acc, a) => acc + G.pulse(t, a + 0.1, 0.08, 0.2), 0);
      const exhale = G.pulse(t, 2.5, 0.35, 0.6);
      p.headRot = mix(p.headRot, F * (0.14 + 0.35 * lag - 0.03 * settle + 0.08 * arch * (1 - down) - 0.12 * exhale), k);
      p.squash += (0.03 * arch * (1 - down) - 0.02 * sag - 0.04 * exhale) * k;
    },
  },
  pardon: {
    // "Eh? What's that?": starts, cups the ear with his hand and leans in, creeping closer while
    // he listens, bobs a "hm?" — and gives up, hand back behind.
    // 0–0.15 start · 0.12–0.42 hand out · 0.4–0.8 hand to the ear (overshoot), lean in ·
    // 0.8–2.0 listening (creeps closer), "?" at 1.45 · 2.0–2.7 hand back behind.
    seconds: 2.9,
    ease: 0.2,
    apply(p, e) {
      const { t, F, k, rig } = e;
      const a = G.lead(F);
      const startle = G.pulse(t, 0.02, 0.1, 0.3);
      const out = seg(t, 0.12, 0.42) * (1 - seg(t, 2.3, 2.7));
      const cup = G.arrive(t, 0.4, 0.8, 0.5) * (1 - seg(t, 1.95, 2.35));
      const lean = seg(t, 0.45, 1.0) * (1 - seg(t, 2.0, 2.65));
      const creep = seg(t, 0.95, 1.95) * (1 - seg(t, 2.0, 2.65));
      const bob = G.pulse(t, 1.4, 0.1, 0.3);
      G.unclasp(p, a, out, k, 1.6);
      G.reach(p, rig, a, G.temple(rig, a, 0.02), F, cup * k, { hint: { x: F, y: -0.3 }, layer: G.FRONT });
      G.freedLayer(p, a, k, G.FRONT);
      const tilt = seg(t, 0.52, 1.1) * (1 - seg(t, 2.05, 2.7));
      p.bodyRot += F * (0.04 * startle - 0.11 * lean - 0.06 * creep) * k;
      p.headRot = mix(p.headRot, F * (0.14 + 0.06 * startle - 0.1 * tilt - 0.06 * bob), k);
      p.squash += (0.02 * startle - 0.01 * bob) * k;
      if (e.at(1.45)) e.fx({ kind: 'glyph', text: '?' });
    },
  },
  radioExercise: {
    // Morning exercises to the radio, slowly and with dignity: stands to attention, both arms
    // sweep out and up into a V (the lead shoulder creaks halfway), stretch, down to a T, a side
    // bend each way with the upper arm over the head, arms down and back behind, a nod.
    // 0–0.45 attention, hands out · 0.5–1.2 arms up, hold to 1.55 · 1.55–2.05 down to a T ·
    // 2.1–2.55 bend back, hold · 2.85–3.45 bend forward, hold · 3.75–4.15 centre ·
    // 4.2–4.7 arms down · 4.65–5.15 hands back behind · 5.1 nod.
    seconds: 5.6,
    ease: 0.2,
    apply(p, e) {
      const { t, F, k } = e;
      const a = G.lead(F);
      const b = G.trail(F);
      const attention = seg(t, 0.02, 0.45) * (1 - seg(t, 4.6, 5.3));
      // Side bends in the picture plane: toward the trail side (leaning back), then the lead side.
      const bendB = seg(t, 2.1, 2.55) * (1 - seg(t, 2.85, 3.45));
      const bendA = seg(t, 2.85, 3.45) * (1 - seg(t, 3.75, 4.15));
      for (const side of [a, b]) {
        const x = t - (side === a ? 0 : 0.07);
        const out = seg(x, 0.05, 0.45) * (1 - seg(x, 4.65, 5.15));
        // Arms up (the lead shoulder stops for a creaky beat halfway), a stretch, down to a T.
        const rise = side === a ? 0.5 * seg(x, 0.5, 0.8) + 0.5 * seg(x, 0.9, 1.2) : seg(x, 0.5, 1.2);
        const stretch = 0.08 * seg(x, 1.2, 1.55);
        let theta = mix(mix(G.HANG, 2.55 + stretch, rise), 1.55, seg(x, 1.55, 2.05));
        // During a bend, the arm on the far side goes over the head and the near one drops.
        const over = side === b ? bendA : bendB;
        const under = side === b ? bendB : bendA;
        theta += 0.95 * over - 0.55 * under;
        theta = mix(theta, G.HANG, seg(x, 4.2, 4.7));
        G.limb(p, side, G.sideSign(side) * theta, 0, out * k);
        G.freedLayer(p, side, k, 0, x > 1.0 && x < 4.2);
      }
      p.bodyRot += F * (0.14 * attention + 0.2 * bendB - 0.2 * bendA) * k;
      p.bodyY += 0.012 * seg(t, 0.6, 1.2) * (1 - seg(t, 1.55, 2.0)) * k; // up on the toes at the top
      const headB = seg(t, 2.18, 2.62) * (1 - seg(t, 2.92, 3.5));
      const headA = seg(t, 2.92, 3.5) * (1 - seg(t, 3.82, 4.25));
      const nod = G.pulse(t, 5.05, 0.15, 0.4);
      p.headRot = mix(p.headRot, F * (0.14 + 0.05 * attention + 0.1 * headB - 0.08 * headA - 0.12 * nod), k);
      p.squash += (0.03 * seg(t, 0.5, 1.2) * (1 - seg(t, 1.55, 2.05)) - 0.015 * G.pulse(t, 4.2, 0.3, 0.5)) * k;
      if (e.at(0.3)) e.fx({ kind: 'glyph', text: '♪' });
      if (e.at(2.2)) e.fx({ kind: 'glyph', text: '♪' });
    },
  },
  cough: {
    // A small idle gag: a fist to the mouth, a breath in, "khe-khe" (the second one smaller), a
    // still beat with the fist still there, and the hand goes back behind.
    // 0.05–0.42 hand out · 0.2–0.65 fist at the mouth, breath in · 0.72 / 0.98 coughs ·
    // 1.25–1.5 still · 1.5–1.85 hand away · 1.76–2.1 back behind.
    seconds: 2.2,
    ease: 0.2,
    still: true,
    apply(p, e) {
      const { t, F, k, rig } = e;
      const a = G.lead(F);
      const out = seg(t, 0.05, 0.42) * (1 - seg(t, 1.76, 2.1));
      const fist = seg(t, 0.2, 0.65) * (1 - seg(t, 1.5, 1.85));
      G.unclasp(p, a, out, k, 1.6);
      G.reach(p, rig, a, G.face(rig, F, -0.24), F, fist * k, { hint: { x: F * 0.9, y: -1 }, layer: G.FRONT });
      G.freedLayer(p, a, k, G.FRONT);
      const inhale = seg(t, 0.35, 0.68) * (1 - seg(t, 0.72, 0.82));
      const cough = G.pulse(t, 0.72, 0.09, 0.2) + 0.7 * G.pulse(t, 0.98, 0.09, 0.2);
      const coughHead = G.pulse(t, 0.75, 0.09, 0.2) + 0.7 * G.pulse(t, 1.01, 0.09, 0.22);
      p.bodyRot += F * (0.03 * inhale - 0.05 * cough) * k;
      p.headRot = mix(p.headRot, F * (0.14 + 0.05 * inhale - 0.13 * coughHead), k);
      p.squash += (0.02 * inhale - 0.02 * cough) * k;
    },
  },

  // ─── Цундере ─────────────────────────────────────────────────────────────────────────────
  // Her stance keeps the arms hanging straight and stiff at her sides; folded arms (TS.fold) bend
  // at a rounded elbow and stay on their own layer (over the torso, under the head), so folding
  // needs no layer switch. A hand that goes to the face is drawn over the head (FRONT) and changes
  // layer only while it is clear of the head.
  hmph: {
    // «Хмф!»: a stomp of the foot, the arms folded hard across the chest, the chin snaps up and away.
    // 0–0.15 a small rise (wind-up) · 0.06–0.4 the trailing arm folds, the other 0.12–0.46 · 0.08–0.3
    // the knee comes up · 0.3–0.38 the foot slams down, the squash and the head snapping up with it ·
    // 0.45–1.25 held, chin high, creeping higher · 1.22–1.68 the arms drop (the lead one first) and the
    // chin comes down with them.
    seconds: 1.8,
    ease: 0.2,
    still: true,
    apply(p, e) {
      const { t, F, k, rig } = e;
      const a = TS.lead(F);
      const leg = a === 'R' ? 'legR' : 'legL';
      const lift = seg(t, 0.08, 0.3) * (1 - seg(t, 0.3, 0.38));
      const impact = seg(t, 0.32, 0.38) * (1 - seg(t, 0.38, 0.62));
      const rise = seg(t, 0, 0.15) * (1 - seg(t, 0.22, 0.34));
      const chin = TS_arrive(t, 0.33, 0.52) * (1 - seg(t, 1.3, 1.7)) + 0.06 * seg(t, 0.55, 1.25) * (1 - seg(t, 1.3, 1.7));
      // Seen from the front a knee raised toward us shortens the leg: the foot comes up under her,
      // a little out to its side, then slams down.
      const sgn = sideSign(a);
      to(p, leg, sgn * 0.14 * lift, k);
      to(p, `${leg}Bend` as NumKey, -F * 0.35 * lift, k);
      const scale = a === 'R' ? 'legRScale' : 'legLScale';
      p[scale] = mix(p[scale], 1 - 0.38 * lift, k);
      // The fold lands with the stomp and squeezes a little tighter on it.
      // The trailing forearm lies on top: in first, out last (TS.crossPoint).
      const foldTop = TS_arrive(t, 0.06, 0.4, 1.2) * (1 - seg(t, 1.32, 1.68));
      const foldUnder = TS_arrive(t, 0.12, 0.46, 1.2) * (1 - seg(t, 1.22, 1.6));
      const tight = 0.6 + 0.4 * seg(t, 0.3, 0.45);
      TS.fold(p, rig, F, foldUnder * k, tight, TS.lead(F));
      TS.fold(p, rig, F, foldTop * k, tight, TS.trail(F));
      p.squash += (0.025 * rise - 0.07 * impact) * k;
      p.headRot = mix(p.headRot, F * (0.17 + 0.05 * rise + 0.17 * chin), k);
      p.bodyRot += (F * 0.04 * chin - F * 0.03 * impact) * k;
    },
  },
  baka: {
    // «Б-бака!»: startled, a stammer, she leans in and shouts it with her fists pressed down at her
    // sides, trembles, then whirls round with her back to us, folds her arms, and turns back.
    // 0–0.25 a lean back, the arms come up a little, startled · 0.22 / 0.33 two little stammering
    // bobs · 0.42–0.55 the lunge, fists down and out, «!» · 0.55–1.1 held, trembling ·
    // 1.15–1.5 turns round, folding the arms (to 1.6) · held turned · 1.85–2.25 turns back, the arms
    // drop 1.95–2.35.
    seconds: 2.5,
    ease: 0.2,
    still: true,
    apply(p, e) {
      const { t, F, k, rig } = e;
      const startle = seg(t, 0.02, 0.28) * (1 - seg(t, 0.38, 0.52));
      const lunge = TS_arrive(t, 0.4, 0.56, 1.2) * (1 - seg(t, 1.1, 1.45));
      const back = seg(t, 0, 0.2) * (1 - seg(t, 0.36, 0.48));
      const stammer = hump(t, 0.18, 0.28) + 0.8 * hump(t, 0.29, 0.39);
      const shake = osc(t, 13) * hold(t, 0.56, 1.1, 0.08);
      const away = seg(t, 1.15, 1.5) * (1 - seg(t, 1.85, 2.25));
      const foldTop = seg(t, 1.18, 1.55) * (1 - seg(t, 2.0, 2.38));
      const foldUnder = seg(t, 1.24, 1.6) * (1 - seg(t, 1.94, 2.32));
      for (const side of ['L', 'R'] as const) {
        const sgn = sideSign(side);
        // Startled: the straight arms swing a little out and forward of her sides.
        TS.limb(p, side, sgn * 0.45 + F * 0.05, 0, startle * k);
        // Fists straight down, pressed a little out from the sides and trembling.
        TS.limb(p, side, sgn * (0.2 + 0.03 * shake * sgn), 0, lunge * k);
      }
      TS.fold(p, rig, F, foldUnder * k, 0.7, TS.lead(F));
      TS.fold(p, rig, F, foldTop * k, 0.7, TS.trail(F));
      // The lean back and the lunge tilt her whole from the ankles (the feet stay put), the torso
      // only a little on top.
      p.figureRot += (F * 0.05 * back - F * 0.08 * lunge) * k;
      p.bodyRot += (F * 0.03 * back - F * 0.06 * lunge + 0.015 * shake) * k;
      p.headRot = mix(p.headRot, F * (0.17 - 0.08 * stammer + 0.1 * lunge + 0.06 * away) - F * 0.02 * shake, k);
      p.squash += (0.03 * lunge - 0.02 * stammer + 0.015 * startle) * k;
      // Her own turn, not the stance's idle one on top of it.
      p.spin = mix(p.spin, Math.cos(Math.PI * away), k);
      if (e.at(0.46)) e.fx({ kind: 'glyph', text: '!' });
    },
  },
  flustered: {
    // «Смущение»: caught out — both hands go up to the cheeks (elbows down), the head ducks and turns
    // aside, she sways and twists a toe on the floor; then she pulls herself together: the hands
    // come down into folded arms and the chin snaps up, and the arms drop again.
    // 0–0.22 the hands fly open · 0.08–0.55 up to the cheeks (the left a touch later) · 0.45–2.1 held: the head
    // down and aside, a slow sway, the lead foot twisting · 2.1–2.5 hands down into the fold, chin
    // up · held to 2.85 · 2.85–3.25 the arms drop.
    seconds: 3.4,
    ease: 0.2,
    still: true,
    apply(p, e) {
      const { t, F, k, rig } = e;
      const a = TS.lead(F);
      const leg = a === 'R' ? 'legR' : 'legL';
      const onR = seg(t, 0.08, 0.5);
      const onL = seg(t, 0.14, 0.55);
      const down = seg(t, 2.1, 2.5);
      const drop = seg(t, 2.85, 3.25);
      const held = hold(t, 0.45, 2.15, 0.25);
      // A still beat with the hands on the cheeks before the sway starts.
      const swaying = hold(t, 0.85, 1.95, 0.25);
      const sway = osc(t - 0.85, 0.8) * swaying;
      const twist = osc(t - 0.9, 1.7) * hold(t, 0.9, 1.9, 0.2);
      // Startled first: the hands fly open to her sides (out of a fold, if she stood so), and only
      // then up, so they reach the cheeks from outside and never pass each other.
      const open = seg(t, 0, 0.22);
      for (const [side, on] of [['R', onR], ['L', onL]] as const) {
        TS.limb(p, side, sideSign(side) * 0.45, 0, open * k);
        const cheek = face(rig, F, -0.12, sideSign(side) * 0.3 - F * 0.1);
        const fold = TS.crossPoint(rig, side, F, 0.5);
        // From the cheek straight down into the fold (a small bow out past the chin).
        const w = rig.torso.right - rig.torso.left;
        const at = { x: mix(cheek.x, fold.x, down) + sideSign(side) * 0.12 * w * Math.sin(Math.PI * down), y: mix(cheek.y, fold.y, down) };
        // The elbow out to her side at the cheek, down at her side on the way into the fold: the
        // hint never lies along the arm (there the fold could flip over to its mirror image). Over
        // the head from just after it leaves her side until the arms drop, so the layer changes only
        // while the arm is clear of the head, whatever its size.
        reach(p, rig, side, at, F, on * (1 - drop) * k, { hint: { x: sideSign(side), y: mix(-0.2, -1, down) }, elbow: 1 });
        p[side === 'R' ? 'armRLayer' : 'armLLayer'] = on > 0.15 && drop < 0.5 ? FRONT : 0;
      }
      const chinUp = TS_arrive(t, 2.2, 2.5) * (1 - seg(t, 2.9, 3.3));
      p.headRot = mix(p.headRot, F * (0.17 - 0.38 * held + 0.12 * chinUp) + 0.06 * sway, k);
      p.bodyRot += (0.05 * sway - F * 0.05 * held) * k;
      p.squash += (-0.02 * held + 0.02 * chinUp) * k;
      to(p, leg, F * 0.08 + 0.07 * twist * F, held * k);
      // Not that she likes it.
      if (e.at(0.55)) e.fx({ kind: 'glyph', text: '♥' });
    },
  },
  fixBangs: {
    // A small idle gag: the lead hand comes up, elbow out, sweeps the fringe aside across the brow
    // in an arc, a little toss of the head, and the arm swings back down to her side.
    // 0.05–0.6 hand up to the brow · 0.6–1.1 the sweep · held to 1.25 · 1.15–1.5 the toss ·
    // 1.35–1.9 back down.
    seconds: 2.1,
    ease: 0.2,
    still: true,
    apply(p, e) {
      const { t, F, k, rig } = e;
      const a = TS.lead(F);
      const s = sideSign(a);
      const up = seg(t, 0.05, 0.6);
      const u = seg(t, 0.6, 1.1);
      const home = seg(t, 1.35, 1.9);
      // At the hairline (the arm over the hair, not across the eyes), a short sweep across.
      const brow = face(rig, F, 0.36 + 0.06 * Math.sin(Math.PI * u), mix(0.22, -0.12, u) * F);
      // Elbow out to her side; on the way back the arm swings down at the shoulder to where the
      // stance has it (hanging, or folded), drawn over the head only while it is up there.
      reach(p, rig, a, brow, F, up * (1 - home) * k, { hint: { x: s, y: 0.35 }, layer: FRONT, elbow: 1 });
      const toss = hump(t, 1.15, 1.5);
      p.headRot = mix(p.headRot, F * (0.17 - 0.05 * up * (1 - home) + 0.1 * toss), k);
      p.bodyRot += 0.02 * up * (1 - home) * k;
    },
  },
  huff: {
    // A small idle gag: a breath in through the nose, the chin up, then a snort — the head flicks
    // aside and the shoulders drop. The arms stay as they are (hanging or folded).
    // 0–0.3 breath in · 0.36 the snort · 0.36–0.7 the flick, back by 1.1.
    seconds: 1.3,
    ease: 0.15,
    still: true,
    apply(p, e) {
      const { t, F, k } = e;
      const breath = seg(t, 0, 0.3) * (1 - seg(t, 0.34, 0.5));
      const snort = seg(t, 0.3, 0.46) * (1 - seg(t, 0.58, 1.1));
      p.squash += (0.035 * breath - 0.025 * snort) * k;
      p.headRot = mix(p.headRot, F * (0.17 + 0.08 * breath + 0.12 * snort), k);
      p.bodyRot += 0.04 * snort * k;
      p.headY += 0.01 * breath * k;
    },
  },

  // ─── Церетэл ─────────────────────────────────────────────────────────────────────────────
  // Always in the lotus (his style keeps the legs crossed and the hands on the knees); every
  // gesture starts from and returns to the knees. His hands only reach the cheeks, so the cap is
  // moved by magic (the hat channels), never by hand — except in the wind, see his style.
  behold: {
    seconds: 3.5,
    still: true,
    ease: 0.2,
    apply(p, e) {
      // 0.0–0.35 gathers: squats into the seat, hands pressing the knees, chin down. 0.35–1.05
      // rises about his own height with a small overshoot, arms swinging open wide (the leading
      // one a few frames first), chin up, the crossed legs drifting apart and dangling. Held,
      // hovering, to 1.95 (a ring below). 1.95–2.3 drops like a stone, arms folding; 2.3 lands —
      // squash, the knees bounce up — a small bounce to 2.7, hands back on the knees by 3.1.
      // The cap has a flight of its own: pressed down as he takes off, it flies on up when he
      // stops (0.8–1.45), tipping back, and hangs over him; he drops, it is left in the air and
      // comes down like a leaf, swaying once, while he glances up; 2.75 it lands on his head,
      // squashes into it and bounces once, still by 3.2.
      const t = e.t;
      const F = e.F;
      const rig = e.rig;
      const gather = seg(t, 0.02, 0.33) * (1 - seg(t, 0.35, 0.55));
      const rise = (u: number) => KC.back(u, 0.35, 1.05, 1.2) * (1 - seg(u, 1.95, 2.3) ** 2);
      const bounce = (u: number) => KB.span(u, 2.32, 2.47, 2.49, 2.72);
      const body = (u: number) => 1.25 * rise(u) + 0.035 * Math.sin((u - 1.05) * 4) * hold(u, 1.05, 1.95, 0.25) + 0.12 * bounce(u);
      const land = KC.pulse(t, 2.26, 2.62, 0.04, 0.3);
      p.bodyY += body(t) * e.k;
      p.squash += (-0.07 * gather + 0.04 * seg(t, 0.35, 0.7) * (1 - seg(t, 0.9, 1.2)) - 0.08 * land) * e.k;
      const lead = CR.lead(F);
      const trail = CR.trail(F);
      const open = (d: number) => KC.back(t, 0.38 + d, 1.0 + d, 1.3) * (1 - seg(t, 1.95 + d, 2.35 + d));
      armTo(p, lead, sideSign(lead) * 1.75, 0, e.k * open(0));
      armTo(p, trail, sideSign(trail) * 1.75, 0, e.k * open(0.06));
      const lookUp = KB.span(t, 2.3, 2.45, 2.6, 2.85);
      p.headRot += F * (-0.1 * gather + 0.16 * seg(t, 0.45, 1.1) * (1 - seg(t, 2.0, 2.5)) - 0.06 * land + 0.12 * lookUp - 0.05 * bump(t, 2.75, 3.05)) * e.k;
      // Legs: apart and swinging a little in the air, a bounce up on landing.
      const air = seg(t, 0.45, 0.95) * (1 - seg(t, 1.95, 2.3));
      const swing = Math.sin((t - 0.6) * 3.4) * air;
      CR.kneesUp(p, (0.16 * air + 0.03 * swing + 0.1 * bump(t, 2.3, 2.62)) * e.k, (0.14 * air - 0.03 * swing + 0.1 * bump(t, 2.33, 2.65)) * e.k, 0.08 * swing * e.k, 0.08 * swing * e.k);
      if (rig.hat.on) {
        // The cap's own height (character units, over its place on the seated head), then less the body's.
        const h = rig.scale ?? 1;
        const top = 0.36 * rig.hat.w;
        const own = (u: number) => -0.03 * bump(u, 0.38, 0.62) + top * KC.back(u, 0.8, 1.45, 0.8) - 0.12 * top * seg(u, 1.45, 1.95);
        const drop = 1.95;
        const lands = 2.75;
        let rel: number;
        if (t <= drop) rel = own(t);
        else if (t < lands) {
          const from = body(drop) / h + own(drop);
          rel = Math.max(0, from * (1 - ((t - drop) / (lands - drop)) ** 2) - body(t) / h);
        } else rel = CR.capBounce(t, lands, 0.13);
        p.hatY += rel * e.k;
        const leaf = Math.sin((t - drop) * 7) * bump(t, drop, lands);
        p.hatX += 0.1 * rig.hat.w * leaf * e.k;
        p.hatRot += F * (0.25 * seg(t, 0.85, 1.45) * (1 - seg(t, drop, lands - 0.1)) - 0.2 * leaf - 0.07 * bump(t, lands + 0.06, lands + 0.45)) * e.k;
      }
      if (e.at(1.1)) e.fx({ kind: 'ring' });
    },
  },
  poof: {
    seconds: 2.6,
    still: true,
    ease: 0.15,
    apply(p, e) {
      // 0.0–0.3 gathers: squats, hands pull in to the chest. 0.3–0.5 shrinks to a point on the
      // floor — poof, a ring — while his cap stays hanging where it was, bobbing a little. 1.2–1.45
      // pops back up to full size right under it, a touch too big and settling; the arms fly out —
      // ta-da — the cap drops onto his head with a tiny hop, hands back on the knees by 2.5.
      const t = e.t;
      const F = e.F;
      const rig = e.rig;
      const gather = seg(t, 0.02, 0.3) * (1 - seg(t, 1.25, 1.6));
      const gone = seg(t, 0.28, 0.62) * (1 - KC.back(t, 1.15, 1.62, 1.4));
      const sc = mix(1, 0.02, gone * e.k);
      p.squash += -0.07 * gather * (1 - gone) * e.k;
      reach(p, rig, 'L', CR.chest(rig, F, 'L'), F, e.k * gather);
      reach(p, rig, 'R', CR.chest(rig, F, 'R'), F, e.k * seg(t, 0.05, 0.32) * (1 - seg(t, 1.28, 1.62)));
      const lead = CR.lead(F);
      const trail = CR.trail(F);
      const tada = KC.pulse(t, 1.25, 2.4, 0.25, 0.55);
      armTo(p, lead, sideSign(lead) * 1.5, 0, e.k * tada);
      armTo(p, trail, sideSign(trail) * 1.5, 0, e.k * KC.pulse(t, 1.3, 2.45, 0.25, 0.55));
      p.headRot += F * (-0.12 * gather + 0.12 * tada) * e.k;
      // He shrinks toward the point of the floor under him (the seat sinks the figure by bodyY, so
      // the floor is −bodyY above its feet).
      const h = rig.scale ?? 1;
      const pivot = -p.bodyY;
      p.figurePivot = pivot;
      p.figureScale *= sc;
      if (rig.hat.on) {
        // To keep the cap where it was, put it where the shrunk figure's own space has that point,
        // and grow it back by the same factor. Figure space: feet at the origin, character units.
        const cap = CR.hatPivot(p, rig);
        const hipY = rig.hipY ?? 0;
        const bob = (0.03 * Math.sin((t - 0.5) * 5) * gone) / h;
        const c = Math.cos(p.bodyRot);
        const s = Math.sin(p.bodyRot);
        const qx = c * cap.x - s * cap.y;
        const qy = s * cap.x + c * cap.y + hipY + bob;
        const lx = qx / sc;
        const ly = (qy - (pivot * (1 - sc)) / h) / sc - hipY;
        CR.hatTo(p, rig, { x: c * lx + s * ly, y: -s * lx + c * ly }, 1);
        p.hatScale /= sc;
        p.hatY += 0.07 * bump(t, 1.5, 1.8) * e.k;
      }
      if (e.at(0.48)) e.fx({ kind: 'ring' });
      if (e.at(1.3)) e.fx({ kind: 'ring' });
    },
  },
  selfApplause: {
    seconds: 4.8,
    ease: 0.25,
    apply(p, e) {
      // 0.0–0.45 a showman's opening: the arms swing out wide, leaning back, chin up. 0.45–0.85
      // the hands come together low in his lap, lazily, arms straight and nearly full length
      // (higher up his big head hides them, and they shorten to stubs). Three slow claps at 1.15, 1.65, 2.15 — the far hand swinging out on an
      // arc and back, the near one meeting it, a small nod on each; the last stays pressed.
      // 2.3–3.7 he giggles at himself: the shoulders shake in little bursts, chin tipped back,
      // rocking, the pressed palms patting. 3.75–4.1 the arms open wide again, back to the knees
      // by 4.8.
      const t = e.t;
      const F = e.F;
      const rig = e.rig;
      const lead = CR.lead(F);
      const trail = CR.trail(F);
      const wide = KB.span(t, 0.05, 0.4, 0.45, 0.8) + KB.span(t, 3.65, 3.95, 4.05, 4.45);
      const up = seg(t, 0.45, 0.85) * (1 - seg(t, 3.6, 3.95));
      let apart = 0;
      let nod = 0;
      for (const c of [1.15, 1.65, 2.15]) {
        // The last one closes softly: palms pressed together and held, a satisfied "there".
        apart += c === 2.15 ? KB.span(t, c - 0.45, c - 0.25, c - 0.22, c) : bump(t, c - 0.45, c) * (c === 1.15 ? seg(t, 0.6, 0.85) : 1);
        nod += bump(t, c - 0.05, c + 0.3);
      }
      // The giggle: bursts of quick little shakes, each burst easing in and out.
      const giggle = hold(t, 2.3, 3.7, 0.25);
      const bursts = 0.6 + 0.4 * Math.sin((t - 2.3) * 5.5);
      const shake = Math.abs(Math.sin((t - 2.3) * Math.PI * 5.5)) * giggle * bursts;
      const pat = Math.abs(Math.sin((t - 2.3) * Math.PI * 2.75)) * giggle;
      apart += 0.18 * pat;
      armTo(p, lead, sideSign(lead) * 1.55, 0, e.k * wide);
      armTo(p, trail, sideSign(trail) * 1.55, 0, e.k * wide);
      // Straight arms (foreshortened toward the viewer, never folded at an elbow); the hands part
      // sideways on a slight upward arc and meet again.
      const meet = { x: F * 0.08 * rig.torso.right, y: rig.torso.bottom + 0.06 * (rig.torso.top - rig.torso.bottom) };
      const at = (side: 'L' | 'R', out: number) =>
        CR.straightTo(p, rig, side, { x: meet.x + sideSign(side) * (0.02 + out), y: meet.y + 0.25 * out }, e.k * up);
      at(lead, 0.08 * apart);
      at(trail, 0.3 * apart);
      const lean = seg(t, 0.05, 0.5) * (1 - seg(t, 3.9, 4.5));
      p.bodyRot += F * (0.1 * lean + 0.05 * giggle) * e.k;
      p.bodyY += 0.016 * shake * e.k;
      p.squash += 0.02 * shake * e.k;
      p.headRot += F * (0.12 * lean - 0.05 * nod + 0.1 * giggle - 0.025 * shake - 0.08 * bump(t, 3.6, 4.1)) * e.k;
      p.hatRot += -F * (0.03 * nod + 0.02 * shake) * e.k;
    },
  },
  beckon: {
    seconds: 3.1,
    ease: 0.25,
    apply(p, e) {
      // Leans in, sly: 0.0–0.55 the leading arm reaches out in front, slightly up, the head tipping
      // down and forward. Two slow come-here curls of the hand (0.75–1.25, 1.45–1.95), the second
      // held curled a beat with a knowing tilt of the head; 2.3–3.1 back to the knee.
      const t = e.t;
      const F = e.F;
      const lead = CR.lead(F);
      const out = KC.back(t, 0.05, 0.55, 1) * (1 - seg(t, 2.3, 3.0));
      const curl = KB.span(t, 0.75, 1.0, 1.02, 1.3) + KB.span(t, 1.45, 1.8, 2.05, 2.35);
      armTo(p, lead, F * (1.72 + 0.12 * curl), -F * 1.2 * curl, e.k * out);
      p.bodyRot += -F * 0.08 * out * e.k;
      p.headRot += (-F * 0.1 * out + 0.07 * F * bump(t, 1.6, 2.3)) * e.k;
      p.hatRot += F * 0.04 * bump(t, 1.6, 2.3) * e.k;
    },
  },
  coinFlip: {
    seconds: 2.7,
    still: true,
    ease: 0.2,
    apply(p, e) {
      // 0.0–0.35 the leading hand comes up in front, palm up; 0.35–0.5 a small dip and a flick up
      // — the (invisible) coin goes up, the head follows it for a moment, then turns away, chin
      // up, bored. 1.35 catches it without looking — the hand drops a little and holds. 1.6–2.0 a
      // glance down at the fist, a smug nod; 2.1–2.7 back to the knee.
      const t = e.t;
      const F = e.F;
      const lead = CR.lead(F);
      const up = seg(t, 0.02, 0.35) * (1 - seg(t, 2.1, 2.65));
      const flick = KB.span(t, 0.4, 0.5, 0.5, 0.75) - 0.6 * KB.span(t, 0.28, 0.37, 0.38, 0.45) - 0.7 * KB.span(t, 1.3, 1.4, 1.42, 1.62);
      armTo(p, lead, F * (1.05 + 0.35 * flick), -F * 0.35, e.k * up);
      const follow = KB.span(t, 0.48, 0.75, 0.78, 1.05);
      const away = seg(t, 0.85, 1.15) * (1 - seg(t, 1.55, 1.75));
      const glance = KC.pulse(t, 1.6, 2.15, 0.15, 0.2);
      p.headRot += F * (0.2 * follow + 0.14 * away - 0.1 * glance) * e.k;
      p.bodyRot += F * 0.04 * away * e.k;
    },
  },
  crown: {
    seconds: 3.4,
    still: true,
    ease: 0.25,
    apply(p, e) {
      // Conducts his own coronation. 0.0–0.4 both hands lift off the knees, palms up (the leading
      // one first); 0.4–0.95 the cap floats up off the head by itself; 0.9–1.9 it turns over once
      // in the air, the hands circling with it; 1.85–2.3 it comes down and lands straight, a touch
      // low and settling; 2.3 chin up, proud, held to 2.8; 2.8–3.4 hands back on the knees.
      const t = e.t;
      const F = e.F;
      const rig = e.rig;
      const lead = CR.lead(F);
      const trail = CR.trail(F);
      const lift = (d: number) => seg(t, 0.05 + d, 0.45 + d) * (1 - seg(t, 2.35 + d, 3.2 + d));
      const swirl = Math.sin((t - 0.9) * Math.PI * 2) * hold(t, 0.9, 1.9, 0.2);
      armTo(p, lead, sideSign(lead) * (1.25 + 0.12 * swirl), 0, e.k * lift(0));
      armTo(p, trail, sideSign(trail) * (1.25 - 0.12 * swirl), 0, e.k * lift(0.07));
      const float = seg(t, 0.4, 0.95) * (1 - KC.back(t, 1.85, 2.3, 1.6));
      p.hatY += 0.55 * rig.hat.w * float * e.k;
      // One full turn, slow at both ends; past half a turn it is written as r − 1 turns, so a
      // cut-off fades back upright the short way.
      const r = seg(t, 0.9, 1.9);
      p.hatRot += F * TAU * (r > 0.5 ? r - 1 : r) * e.k;
      const proud = KC.pulse(t, 2.25, 3.15, 0.2, 0.5);
      p.headRot += F * (0.06 * float - 0.06 * bump(t, 2.15, 2.4) + 0.14 * proud) * e.k;
      p.bodyRot += F * 0.05 * proud * e.k;
    },
  },

  // ─── Earned at events: any temperament, only players who got it ─────────────────────────
  popper: {
    // «Хлопушка» (New Year 2027, the second gift). 0–0.4 the popper goes behind the back, a sly
    // lean · 0.45–1.05 a glance back over the shoulder (nobody looking?) · 1.05–1.3 crouch, the
    // popper swings up in front, the free hand takes its string · 1.3–1.42 a held beat of tension
    // · 1.42 BANG: the free hand yanks down, the popper kicks, a little hop, the head flinches up
    // · 1.6–2.4 «та-да!», held, watching the cloud · 2.4–3.1 arms down, the head follows the
    // paper falling · 3.0–3.3 the popper is put away · 3.3 one bit lands on her head: a small
    // bonk, then she looks up at it and stays like that.
    seconds: 4.4,
    still: true,
    ease: 0.25,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const k = e.k;
      const rig = e.rig;
      // The popper is in the front hand (the right one when the art looks right), the string in the other.
      const P = popperHand(F);
      const Q = P === 'R' ? 'L' : 'R';
      const PL = P === 'R' ? 'armRLayer' : 'armLLayer';
      // Popper hand: a little out (clear of the torso), behind the back, then the popper in front
      // of the face, pointing up; after the bang it goes up high, then down to the side.
      const out = hump(t, 0, 0.42);
      armTo(p, P, F * 0.8, 0, k * out);
      const hide = seg(t, 0.16, 0.46) * (1 - seg(t, 1.0, 1.24));
      reach(p, rig, P, smallOfBack(rig, F), F, k * hide, { hint: { x: F, y: -0.4 }, layer: BEHIND });
      // Behind the torso the moment it is out at the side, and kept there while it swings up from behind.
      if (k > 0.5 && t >= 0.2 && t < 1.22) p[PL] = BEHIND;
      const aimA = F * 2.3;
      const aim = KB.back(t, 1.02, 1.28, 1.2) * (1 - seg(t, 1.52, 1.8));
      const kick = KB.swingAfter(t, 1.42, 3.2, 7);
      armTo(p, P, aimA - F * 0.42 * kick, F * 0.12 * kick, k * aim);
      if (k > 0.5 && t >= 0.2 && t < 1.22) p[PL] = BEHIND;
      const high = KB.back(t, 1.52, 1.86, 1.4) * (1 - seg(t, 2.45, 3.1));
      const sway = 0.05 * Math.sin((t - 1.9) * 3.4) * hold(t, 1.9, 2.5, 0.3);
      armTo(p, P, F * (2.72 + sway), 0, k * high);
      armTo(p, P, F * 0.22, 0, k * seg(t, 2.6, 3.2) * (1 - seg(t, 3.6, 4.3)));
      // The other hand: takes the string just under the popper, yanks it down, then «та-да» out to its side.
      // (The string hangs from the popper's foot to this hand; the renderer draws it taut.)
      const grab = seg(t, 1.08, 1.32) * (1 - seg(t, 1.42, 1.53));
      reach(p, rig, Q, { x: F * 0.2, y: rig.armR.y + 0.06 }, F, k * grab, { hint: { x: 0, y: -1 } });
      const yank = seg(t, 1.42, 1.53) * (1 - seg(t, 1.62, 1.85));
      armTo(p, Q, F * 0.5 + 0.25 * KB.swingAfter(t, 1.53, 2.5, 6), 0, k * yank);
      const tada = KB.back(t, 1.62, 1.95, 1.4) * (1 - seg(t, 2.4, 3.0));
      armTo(p, Q, -F * (1.75 + 0.06 * Math.sin((t - 1.9) * 3.4 + 1)), 0.15 * F, k * tada);
      // Body: smug lean, a glance back, crouch, the hop of the bang, tall while it rains.
      const smug = seg(t, 0.1, 0.45) * (1 - seg(t, 1.0, 1.2));
      const turn = seg(t, 0.48, 0.68) * (1 - seg(t, 0.86, 1.04));
      p.spin = mix(p.spin, Math.cos(Math.PI * turn), k);
      const crouch = seg(t, 1.05, 1.28) * (1 - seg(t, 1.4, 1.46));
      const pop = hump(t, 1.42, 1.66);
      const land = hump(t, 1.62, 1.86);
      const tall = seg(t, 1.7, 2.0) * (1 - seg(t, 2.5, 3.0));
      p.bodyY += (0.055 * pop - 0.012 * land) * k;
      p.squash += (-0.06 * crouch + 0.05 * pop - 0.05 * land + 0.025 * tall) * k;
      p.bodyRot += (F * 0.06 * smug - F * 0.1 * crouch + F * 0.05 * pop + F * 0.02 * tall) * k;
      // Head: sly down, up at the bang, follows the paper down, a bonk, then up at the bit on it.
      const sly = seg(t, 0.1, 0.45) * (1 - seg(t, 1.0, 1.25));
      const lookUp = seg(t, 1.4, 1.55) * (1 - seg(t, 2.35, 3.05));
      const follow = seg(t, 2.35, 3.05) * (1 - seg(t, 3.25, 3.45));
      const bonk = hump(t, 3.3, 3.55);
      const atIt = seg(t, 3.5, 3.85);
      p.headRot += F * (-0.1 * sly - 0.06 * crouch + 0.2 * lookUp + 0.06 * KB.swingAfter(t, 1.42, 3, 6) - 0.1 * follow - 0.12 * bonk + 0.16 * atIt) * k;
      p.headY += (-0.012 * bonk) * k;
      p.squash -= 0.02 * bonk * k;
      if (e.at(1.42)) e.fx({ kind: 'popper' });
    },
  },

  // ─── Логика: what rules ask of any Матия (every temperament plays these the same way) ──────
  sitDown: {
    // 0–0.15 a small dip (it aims), 0.15–0.6 lowers onto the seat, the thighs swing forward and the
    // shins hang · settles with a tiny bounce at 0.62 · then sits: slow breathing, hands on the knees,
    // a look around now and then. Held until the player walks off (a loop that walking stops).
    seconds: 4,
    loop: true,
    ease: 0.25,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const r = e.rig;
      const down = seg(t, 0.12, 0.6);
      const antic = hump(t, 0, 0.15);
      const settle = KS.settle(t, 0.6, 0.35, 10);
      // The hips come down until the underside of the thighs (level, forward) rests on the seat: a
      // rule's seat is at the feet (it lifted them there), sat anywhere else an invisible chair about
      // knee high. Every Матия the same, whatever its drawing: its legs' place and thickness count.
      const s = r.scale ?? 1;
      const thighs = Math.min(...[r.legL, r.legR].map((l) => l.y - (l.width ?? 0.3 * (l.end ?? l.length)) / 2));
      const hips = ((r.hipY ?? r.legL.length) + thighs) * s;
      const drop = Math.max(0, hips - (e.seat !== undefined ? 0 : 0.45 * r.legL.length * s));
      p.figureY += (-drop * down - 0.02 * antic + 0.012 * settle) * e.k;
      // Thighs forward, the strip curling down at the far end: feet under the knees.
      for (const leg of ['legL', 'legR'] as const) {
        p[leg] = mix(p[leg], F * 1.55, e.k * down);
        p[`${leg}Bend` as 'legLBend'] = mix(p[`${leg}Bend` as 'legLBend'], -F * 0.45, e.k * down);
      }
      p.legR += F * 0.05 * down * e.k;
      // Hands come to rest on the knees.
      const knees = { x: F * 0.75 * r.legL.length, y: r.legL.y - 0.12 * r.legL.length };
      reach(p, r, 'L', { x: knees.x - F * 0.08, y: knees.y }, F, e.k * seg(t, 0.3, 0.75), { layer: FRONT });
      reach(p, r, 'R', knees, F, e.k * seg(t, 0.36, 0.8), { layer: FRONT });
      p.bodyRot += -F * (0.08 * antic - 0.03 * down) * e.k;
      const sitting = seg(t, 0.8, 1.3);
      p.squash += 0.012 * Math.sin(t * 1.6) * sitting * e.k;
      p.headRot += F * 0.12 * KS.every(t, 2.2, 1.4, 4.2) * sitting * e.k;
      p.frameState = 'idle';
    },
  },
  lieDown: {
    // 0–0.25 bends at the knees (a dip) · 0.25–1.1 tips back onto the floor, softly · lies on its
    // back: breathing, a hand on the chest. Held until the player walks off.
    seconds: 4,
    loop: true,
    ease: 0.3,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const r = e.rig;
      const antic = hump(t, 0, 0.25);
      const fall = smooth((t - 0.2) / 0.9);
      const cushion = KS.settle(t, 1.1, 0.35, 9);
      lie(p, F * (1.5 * fall - 0.04 * cushion), e.k);
      p.figureY -= 0.03 * antic * e.k;
      p.squash -= 0.04 * antic * e.k;
      // One hand rests on the chest; the other lies along the body.
      handOnChest(p, r, F > 0 ? 'R' : 'L', F, e.k * seg(t, 0.8, 1.4));
      const lying = seg(t, 1.2, 1.8);
      p.squash += 0.025 * Math.sin(t * 1.3) * lying * e.k;
      p.legR += F * 0.1 * lying * e.k;
      p.frameState = 'idle';
    },
  },
  drink: {
    // 0–0.45 the cup comes up to the mouth (right hand) · 0.5–1.4 a long sip, the head tipping back
    // · 1.45 a small "ah" (a bob) · 1.6–2.2 the cup comes down. Plays over whatever the Матия does.
    seconds: 2.4,
    ease: 0.15,
    apply(p, e) {
      const t = e.t;
      const F = e.F;
      const r = e.rig;
      const up = seg(t, 0.05, 0.45) * (1 - seg(t, 1.6, 2.2));
      const sip = seg(t, 0.5, 1.0) * (1 - seg(t, 1.3, 1.6));
      handToFace(p, r, 'R', F, e.k * up, -0.28, 0.12);
      p.headRot += -F * -0.22 * sip * e.k;
      p.bodyRot += -F * -0.05 * sip * e.k;
      const ah = hump(t, 1.4, 1.65);
      p.bodyY += 0.012 * ah * e.k;
      p.squash += 0.02 * ah * e.k;
      p.frameState = 'idle';
    },
  },
};
