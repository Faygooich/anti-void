import type { CodeEmoteId } from '../../types/character';
import { bump, hash, hold, mix, seg, smooth, TAU } from './animMath';
import type { EmoteDef, Pose } from './CharacterAnimator';
import {
  ahead,
  armTo,
  backOfHead,
  BEHIND,
  behindBack,
  FRONT,
  handOnChest,
  handToFace,
  handToTemple,
  headTop,
  reach,
} from './poseKit';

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
    if (k > 0.5) p[`arm${side}Layer`] = 0;
  }
}

/** A sine wave with frequency `hz`. */
const osc = (t: number, hz: number, phase = 0): number => Math.sin(t * TAU * hz + phase);

/** Lying down: tilt the whole figure `rot` around the feet, lifted by half the body's thickness. */
function lie(p: Pose, rot: number, k: number): void {
  p.figureRot = mix(p.figureRot, rot, k);
  p.figureY = mix(p.figureY, 0.14 * Math.abs(Math.sin(rot)), k);
}

export const EMOTES: Record<CodeEmoteId, EmoteDef> = {
  // ─── The first five temperaments ──────────────────────────────────────────────────────────
  wave: {
    seconds: 1.6,
    sine: true,
    apply(p, e) {
      to(p, 'armR', 2.5 + Math.sin(e.t * 13) * 0.3, e.k);
    },
  },
  hop: {
    seconds: 0.7,
    sine: true,
    apply(p, e) {
      p.bodyY += 0.22 * e.k * Math.min(1.3, e.A);
      p.legL -= 0.2 * e.k;
      p.legR += 0.2 * e.k;
    },
  },
  nod: {
    seconds: 1,
    sine: true,
    apply(p, e) {
      p.headY -= 0.025 * Math.max(0, Math.sin(e.t * 11)) * e.k;
      p.headRot += 0.08 * Math.sin(e.t * 11) * e.k;
    },
  },
  shiver: {
    seconds: 1,
    sine: true,
    apply(p, e) {
      p.bodyRot += Math.sin(e.t * 45) * 0.035 * e.k;
      p.armL += Math.sin(e.t * 50) * 0.08 * e.k;
      p.armR -= Math.sin(e.t * 47) * 0.08 * e.k;
    },
  },
  wiggle: {
    seconds: 1.4,
    sine: true,
    apply(p, e) {
      p.bodyRot += Math.sin(e.t * 8) * 0.14 * e.k;
      p.headRot -= Math.sin(e.t * 8) * 0.12 * e.k;
      p.tail += Math.sin(e.t * 12) * 0.4 * e.k;
    },
  },
  stretch: {
    seconds: 1.8,
    sine: true,
    apply(p, e) {
      to(p, 'armL', -2.9, e.k);
      to(p, 'armR', 2.9, e.k);
      p.squash += 0.07 * e.k;
    },
  },
  shrug: {
    seconds: 1.2,
    sine: true,
    apply(p, e) {
      p.armL -= 0.5 * e.k;
      p.armR += 0.5 * e.k;
      p.headY -= 0.03 * e.k;
      p.headRot += 0.1 * e.k;
    },
  },
  spin: {
    seconds: 0.9,
    sine: true,
    apply(p, e) {
      p.spin = Math.cos((TAU * e.t) / 0.9);
    },
  },

  // ─── Соня ─────────────────────────────────────────────────────────────────────────────────
  perfectYawn: {
    seconds: 2.8,
    apply(p, e) {
      const y = bump(e.t, 0, 2.1);
      to(p, 'armL', -2.2, e.k * y);
      to(p, 'armR', 2.2, e.k * y);
      to(p, 'headRot', e.F * 0.4, e.k * y);
      p.squash += 0.08 * y * e.k;
      // …and a satisfied little nod to herself.
      p.headRot += -e.F * 0.18 * bump(e.t, 2.1, 2.7) * e.k;
    },
  },
  goodNight: {
    seconds: 4,
    loop: true,
    ease: 1.1,
    apply(p, e) {
      // Settles gently onto her side, an arm under the head, and sleeps, breathing slowly.
      lie(p, e.F * 1.45, e.k);
      to(p, 'armR', e.F * 2.9, e.k);
      to(p, 'armL', e.F * 0.5, e.k);
      to(p, 'legL', e.F * 0.3, e.k);
      to(p, 'legR', e.F * 0.15, e.k);
      to(p, 'headRot', e.F * 0.15, e.k);
      p.squash += 0.025 * Math.sin(e.t * 1.3) * e.k;
      p.frameState = 'idle';
    },
  },
  bigStretch: {
    seconds: 3.4,
    apply(p, e) {
      to(p, 'armL', -2.85, e.k);
      to(p, 'armR', 2.85, e.k);
      p.squash += 0.08 * e.k;
      // Up, then over to one side, then to the other.
      p.bodyRot += (0.25 * hold(e.t, 1.1, 2.2, 0.4) - 0.25 * hold(e.t, 2.2, 3.4, 0.4)) * e.k;
      p.headRot += e.F * 0.15 * e.k;
    },
  },
  shush: {
    seconds: 1.9,
    apply(p, e) {
      handToFace(p, e.rig, 'R', e.F, e.k, -0.2, 0.02 * osc(e.t, 3));
      to(p, 'headRot', -e.F * 0.1 + 0.05 * osc(e.t, 1.5), e.k);
      p.bodyRot += -e.F * 0.06 * e.k;
    },
  },
  nodOff: {
    seconds: 2.4,
    still: true,
    apply(p, e) {
      // The head droops lower and lower… and snaps back up.
      const droop = e.t < 1.7 ? seg(e.t, 0, 1.6) : 1 - seg(e.t, 1.7, 1.85);
      p.headRot += -e.F * 0.5 * droop * e.k;
      p.bodyY += 0.03 * bump(e.t, 1.7, 2) * e.k;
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
    seconds: 4,
    loop: true,
    ease: 0.7,
    apply(p, e) {
      // Face down on an invisible desk; every few seconds a weak twitch of the hand.
      to(p, 'bodyRot', -e.F * 0.75, e.k);
      to(p, 'armL', e.F * 1.35, e.k);
      to(p, 'armR', e.F * 1.4 + 0.2 * bump(e.t % 4.5, 3.6, 4), e.k);
      to(p, 'headRot', -e.F * 0.25, e.k);
      p.squash += 0.02 * Math.sin(e.t * 1.2) * e.k;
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
    seconds: 2.2,
    apply(p, e) {
      const rub = 0.1 * osc(e.t, 4.5);
      handToFace(p, e.rig, 'L', e.F, e.k, -0.08 + rub, -0.2);
      handToFace(p, e.rig, 'R', e.F, e.k, -0.08 - rub, 0.2);
      to(p, 'headRot', -e.F * 0.12, e.k);
    },
  },
  neckRoll: {
    seconds: 1.8,
    still: true,
    apply(p, e) {
      p.headRot += 0.25 * Math.sin((TAU * e.t) / 1.8) * e.k;
      p.headY -= 0.015 * (1 - Math.cos((TAU * e.t) / 1.8)) * e.k;
    },
  },

  // ─── Лунатик ──────────────────────────────────────────────────────────────────────────────
  greetWardrobe: {
    seconds: 2.8,
    apply(p, e) {
      // A polite bow and a handshake with the void — while looking the other way.
      p.bodyRot += -e.F * 0.35 * bump(e.t, 0.1, 1.2) * e.k;
      to(p, 'headRot', e.F * 0.25, e.k);
      to(p, 'armR', e.F * 1.35 + 0.18 * osc(e.t, 3) * hold(e.t, 1.2, 2.5), e.k);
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
    seconds: 4.2,
    apply(p, e) {
      // Opens the door, stares inside for a long time… and closes it without taking anything.
      const open = seg(e.t, 0.2, 0.9) * (1 - seg(e.t, 3.2, 3.8));
      to(p, 'armR', mix(e.F * 1.4, -e.F * 0.2, open), e.k);
      p.bodyRot += -e.F * 0.18 * hold(e.t, 0.9, 3.3, 0.4) * e.k;
      p.headRot += (-e.F * 0.12 + 0.06 * osc(e.t, 0.35)) * hold(e.t, 0.9, 3.3, 0.4) * e.k;
    },
  },
  waterPlants: {
    seconds: 3.4,
    apply(p, e) {
      // Tilts an invisible watering can to one side, then to the other.
      const pour = bump(e.t, 0.3, 1.5) - bump(e.t, 1.8, 3.1);
      to(p, 'armR', e.F * (1.55 - 0.3 * Math.abs(pour)), e.k);
      p.bodyRot += 0.12 * pour * e.k;
      p.headRot += -e.F * 0.1 * e.k;
    },
  },
  straightenPicture: {
    seconds: 1.8,
    still: true,
    apply(p, e) {
      to(p, 'armR', e.F * 2.2 + 0.08 * osc(e.t, 2.2), e.k);
      p.headRot += 0.15 * e.k;
    },
  },

  // ─── Трагик ───────────────────────────────────────────────────────────────────────────────
  faint: {
    seconds: 3.6,
    still: true,
    apply(p, e) {
      // Back of the hand to the brow, then a slow swoon backwards, a moment lying there, and up.
      handToFace(p, e.rig, 'R', e.F, e.k * (1 - seg(e.t, 1.2, 1.6)), 0.14);
      const fall = seg(e.t, 0.8, 1.6) * (1 - seg(e.t, 2.7, 3.4));
      lie(p, e.F * 1.4 * fall, e.k);
      // Lying on the back, one arm flung up dramatically (not into the floor).
      to(p, 'armL', e.F * 1.2, fall * e.k);
      to(p, 'armR', e.F * 2.9, fall * e.k);
      to(p, 'headRot', e.F * 0.3, e.k);
    },
  },
  soliloquy: {
    seconds: 5,
    loop: true,
    apply(p, e) {
      // "To be or not to be…" — an arm out holding a skull, the head swaying mournfully.
      // The skull rests on an upturned palm; the other hand on the heart, now and then flung out.
      armTo(p, 'R', e.F * 1.3, e.F * 0.9, e.k);
      const fling = bump(e.t % 5, 2.5, 4);
      handOnChest(p, e.rig, 'L', e.F, e.k * (1 - fling));
      armTo(p, 'L', e.F * 1.8, 0, e.k * fling);
      to(p, 'headRot', -e.F * 0.1 + 0.1 * osc(e.t, 0.2), e.k);
      p.bodyRot += 0.04 * osc(e.t, 0.2) * e.k;
    },
  },
  whyMe: {
    seconds: 3.2,
    apply(p, e) {
      // Looks down at the dropped ice cream… then raises both arms to the sky.
      const look = 1 - seg(e.t, 0.9, 1.3);
      const sky = seg(e.t, 1, 1.7);
      to(p, 'headRot', mix(-e.F * 0.4, e.F * 0.45, sky), e.k);
      to(p, 'armL', mix(-0.2, -2.6 + 0.1 * osc(e.t, 5), sky), e.k);
      to(p, 'armR', mix(e.F * 0.4 * look, 2.6 - 0.1 * osc(e.t, 5), sky), e.k);
      p.bodyRot += e.F * 0.12 * sky * e.k;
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
    seconds: 1.5,
    still: true,
    apply(p, e) {
      handToFace(p, e.rig, 'R', e.F, e.k, 0.02, 0.12 + 0.03 * osc(e.t, 4));
      p.headRot += -e.F * 0.12 * e.k;
    },
  },

  // ─── Дворецкий ────────────────────────────────────────────────────────────────────────────
  disapprove: {
    seconds: 2.8,
    apply(p, e) {
      // Chin up — and he slowly turns his back on it. Not a word.
      to(p, 'headRot', e.F * 0.28, e.k);
      p.spin = mix(1, -1, seg(e.t, 0.9, 1.4) * (1 - seg(e.t, 2.1, 2.6)));
    },
  },
  dustSpeck: {
    seconds: 2,
    apply(p, e) {
      to(p, 'headRot', -e.F * 0.2, e.k);
      // Brushes a speck off the other shoulder with two fingers.
      const flick = 0.03 * osc(e.t, 6) * hold(e.t, 0.6, 1.5, 0.1);
      reach(p, e.rig, 'R', { x: e.rig.armL.x * 0.7 + flick, y: e.rig.armL.y + 0.03 }, e.F, e.k, { layer: FRONT });
    },
  },
  announceGuest: {
    seconds: 2.8,
    apply(p, e) {
      p.squash += 0.04 * e.k;
      to(p, 'headRot', e.F * 0.12, e.k);
      to(p, 'armR', e.F * 1.9, e.k * seg(e.t, 0.4, 1.1));
      p.bodyRot += -e.F * 0.12 * bump(e.t, 1.6, 2.6) * e.k;
    },
  },
  pourTea: {
    seconds: 3.2,
    apply(p, e) {
      // Pours from high up with perfect precision, then a neat flick: not a drop spilled.
      armTo(p, 'R', e.F * (1.75 + 0.25 * bump(e.t, 2.5, 2.9)), e.F * 0.55, e.k);
      behindBack(p, e.rig, e.F, e.k, 'L');
      to(p, 'headRot', -e.F * 0.14, e.k);
    },
  },
  fixCuff: {
    seconds: 1.3,
    still: true,
    apply(p, e) {
      const waist = ahead(e.rig, e.F, 0.35, -0.55);
      reach(p, e.rig, 'L', waist, e.F, e.k, { layer: FRONT });
      reach(p, e.rig, 'R', { x: waist.x + e.F * 0.03 + 0.01 * osc(e.t, 5), y: waist.y + 0.02 }, e.F, e.k, { layer: FRONT });
      p.headRot += -e.F * 0.08 * e.k;
    },
  },

  // ─── Дива ─────────────────────────────────────────────────────────────────────────────────
  airKiss: {
    seconds: 1.9,
    apply(p, e) {
      const blow = seg(e.t, 0.7, 1.1);
      handToFace(p, e.rig, 'R', e.F, e.k * (1 - blow), -0.2);
      armTo(p, 'R', e.F * 1.7, 0, e.k * blow);
      to(p, 'headRot', e.F * 0.15 * blow + 0.1, e.k);
      p.bodyRot += 0.06 * e.k;
      if (e.at(1)) e.fx({ kind: 'glyph', text: '♥' });
    },
  },
  paparazzi: {
    seconds: 1,
    loop: true,
    apply(p, e) {
      // A new pose under every flash.
      const n = Math.floor(e.t / 0.9);
      const q = seg(e.t % 0.9, 0, 0.15);
      const pose = (i: number) => ({
        armL: -0.2 - 2.4 * hash(i * 3),
        armR: 0.3 + 2.4 * hash(i * 3 + 1),
        body: (hash(i * 3 + 2) - 0.5) * 0.3,
        bendL: (hash(i * 5 + 11) - 0.5) * 1.4,
        bendR: (hash(i * 5 + 13) - 0.5) * 1.4,
      });
      const a = pose(n - 1);
      const b = pose(n);
      to(p, 'armL', mix(a.armL, b.armL, q), e.k);
      to(p, 'armR', mix(a.armR, b.armR, q), e.k);
      to(p, 'armLBend', mix(a.bendL, b.bendL, q), e.k);
      to(p, 'armRBend', mix(a.bendR, b.bendR, q), e.k);
      to(p, 'bodyRot', mix(a.body, b.body, q), e.k);
      to(p, 'headRot', e.F * 0.12 - mix(a.body, b.body, q) * 0.6, e.k);
      if (e.at(n * 0.9 + 0.05)) e.fx({ kind: 'glyph', text: '✦' });
    },
  },
  autograph: {
    seconds: 2.8,
    apply(p, e) {
      const write = hold(e.t, 0.2, 1.8, 0.2);
      const give = seg(e.t, 1.8, 2.2);
      armTo(p, 'R', e.F * (1.3 + 0.12 * osc(e.t, 7) * write + 0.35 * give), e.F * 0.4 * (1 - give), e.k);
      to(p, 'headRot', mix(-e.F * 0.2, e.F * 0.2, give), e.k);
    },
  },
  hairFlip: {
    seconds: 1.6,
    apply(p, e) {
      const flip = bump(e.t, 0.1, 0.8);
      p.headRot += e.F * 0.55 * flip * e.k;
      handToTemple(p, e.rig, 'R', e.F, e.k * flip, 0.25);
      p.bodyRot += e.F * 0.12 * flip * e.k;
    },
  },
  checkWatched: {
    seconds: 1.5,
    still: true,
    apply(p, e) {
      p.headRot += 0.22 * osc(e.t, 1.3) * hold(e.t, 0, 1.1) * e.k;
      p.bodyRot += 0.05 * seg(e.t, 1, 1.4) * e.k;
    },
  },

  // ─── Мим ──────────────────────────────────────────────────────────────────────────────────
  mimeBox: {
    seconds: 4.2,
    apply(p, e) {
      // Walls to the sides, the ceiling above… and the panic grows.
      const panic = seg(e.t, 2.4, 3.4);
      const press = (0.08 + 0.12 * panic) * osc(e.t, 2 + 4 * panic);
      const up = hold(e.t, 1.2, 2.5, 0.3);
      to(p, 'armL', mix(-1.6, -2.9, up) + press, e.k);
      to(p, 'armR', mix(1.6, 2.9, up) - press, e.k);
      p.squash -= 0.05 * up * e.k;
      p.headRot += 0.15 * osc(e.t, 3) * panic * e.k;
    },
  },
  stairsDown: {
    seconds: 3.8,
    still: true,
    apply(p, e) {
      // Walks down invisible stairs, sinking to the waist, and comes back up.
      const depth = seg(e.t, 0.2, 1.7) * (1 - seg(e.t, 2.2, 3.6));
      p.figureY = mix(p.figureY, -0.62 * depth, e.k);
      const stepping = hold(e.t, 0.2, 3.6, 0.3);
      to(p, 'legL', e.F * 0.35 * Math.max(0, osc(e.t, 1.4)), e.k * stepping);
      to(p, 'legR', e.F * 0.35 * Math.max(0, -osc(e.t, 1.4)), e.k * stepping);
      to(p, 'armL', -0.2 + 0.2 * osc(e.t, 1.4), e.k);
      to(p, 'armR', 0.2 + 0.2 * osc(e.t, 1.4), e.k);
    },
  },
  invisibleWall: {
    seconds: 4,
    loop: true,
    apply(p, e) {
      // Crisp mime timing: the palms move in small stops along the glass.
      const q = Math.floor(e.t * 7) / 7;
      // Palms flat on the glass, sliding in small mime stops.
      reach(p, e.rig, 'R', ahead(e.rig, e.F, 0.78, 0.1 + 0.22 * Math.sin(q * 1.3)), e.F, e.k, { layer: FRONT, hint: { x: 0.6, y: -1 } });
      reach(p, e.rig, 'L', ahead(e.rig, e.F, 0.74, -0.05 + 0.22 * Math.sin(q * 1.3 + 1.6)), e.F, e.k, { layer: FRONT, hint: { x: -0.6, y: -1 } });
      to(p, 'headRot', 0.08 * Math.sin(q * 0.9), e.k);
      to(p, 'bodyRot', -e.F * 0.05, e.k);
    },
  },
  balloon: {
    seconds: 4.4,
    apply(p, e) {
      // Blows up an invisible balloon, ties it, and it lifts him onto tiptoe.
      const blow = hold(e.t, 0, 1.7, 0.3);
      const lift = seg(e.t, 2.2, 3);
      p.squash += 0.05 * Math.max(0, osc(e.t, 1.4)) * blow * e.k;
      // Both hands at the mouth, the left drifting away as the balloon grows; then it lifts him.
      handToFace(p, e.rig, 'R', e.F, e.k * (1 - lift), -0.22);
      armTo(p, 'R', e.F * 3.05, 0, e.k * lift);
      const tied = seg(e.t, 1.7, 2.2);
      handToFace(p, e.rig, 'L', e.F, e.k * (1 - tied), -0.22, 0.05 + 0.5 * seg(e.t, 0.2, 1.7));
      armTo(p, 'L', -0.1, 0.1, e.k * tied);
      p.bodyY += 0.13 * lift * e.k;
      to(p, 'legL', -0.08, lift * e.k);
      to(p, 'legR', 0.08, lift * e.k);
      p.headRot += e.F * 0.3 * lift * e.k;
    },
  },
  tipHat: {
    seconds: 1.3,
    still: true,
    apply(p, e) {
      const top = headTop(e.rig);
      reach(p, e.rig, 'R', { x: top.x, y: top.y + 0.18 * e.rig.head.h * bump(e.t, 0.4, 0.9) }, e.F, e.k, { layer: FRONT });
      p.headRot += -e.F * 0.1 * bump(e.t, 0.4, 0.9) * e.k;
    },
  },

  // ─── Неспешный ────────────────────────────────────────────────────────────────────────────
  taiChi: {
    seconds: 9,
    loop: true,
    ease: 1,
    apply(p, e) {
      const a = e.t * 0.7;
      armTo(p, 'L', -0.6 + 0.9 * Math.sin(a), e.F * 0.3, e.k);
      armTo(p, 'R', e.F * (0.9 + 0.9 * Math.sin(a + 1.2)), e.F * 0.3, e.k);
      to(p, 'bodyRot', 0.08 * Math.sin(a + 0.6), e.k);
      to(p, 'legL', -0.14, e.k);
      to(p, 'legR', 0.14, e.k);
      to(p, 'headRot', 0.06 * Math.sin(a + 1.8), e.k);
      p.bodyY -= 0.02 * e.k;
    },
  },
  lateWave: {
    seconds: 4.4,
    ease: 0.6,
    apply(p, e) {
      // Nothing… nothing… and then a very, very slow wave.
      const up = seg(e.t, 0.8, 2.2);
      armTo(p, 'R', 2.0 * up, 0.5 * up + 0.4 * osc(e.t, 0.9) * hold(e.t, 2.2, 3.8, 0.4), e.k);
      p.headRot += 0.1 * up * e.k;
    },
  },
  slowJump: {
    seconds: 3.2,
    apply(p, e) {
      const crouch = bump(e.t, 0, 0.8) + 0.6 * bump(e.t, 2.5, 3.1);
      const air = seg(e.t, 0.6, 1.6) * (1 - seg(e.t, 2, 2.7));
      p.squash -= 0.1 * crouch * e.k;
      p.bodyY += 0.55 * air * e.k;
      to(p, 'armL', -2.4, air * e.k);
      to(p, 'armR', 2.4, air * e.k);
      to(p, 'legL', -e.F * 0.3, air * e.k);
      to(p, 'legR', e.F * 0.35, air * e.k);
      p.tail += 0.4 * air * e.k;
    },
  },
  slowGasp: {
    seconds: 3.6,
    ease: 0.6,
    apply(p, e) {
      const g = seg(e.t, 0.3, 2.4);
      handToFace(p, e.rig, 'L', e.F, g * e.k, -0.12, -0.3);
      handToFace(p, e.rig, 'R', e.F, g * e.k, -0.12, 0.3);
      p.bodyRot += e.F * 0.15 * g * e.k;
      p.headRot += e.F * 0.12 * g * e.k;
      p.squash += 0.04 * g * e.k;
    },
  },
  slowScratch: {
    seconds: 3,
    still: true,
    ease: 0.8,
    apply(p, e) {
      const back = backOfHead(e.rig, e.F);
      reach(p, e.rig, 'R', { x: back.x, y: back.y + 0.02 * osc(e.t, 1.2) }, e.F, e.k, { layer: BEHIND, hint: { x: e.F * 0.6, y: 1 } });
      p.headRot += -e.F * 0.08 * e.k;
    },
  },

  // ─── Изучающий людей ──────────────────────────────────────────────────────────────────────
  tooFriendly: {
    seconds: 3,
    ease: 0.12,
    apply(p, e) {
      // Freezes in an overly friendly pose — the head tilted a little too far, a little too long.
      to(p, 'armL', -1.35, e.k);
      to(p, 'armR', 1.35, e.k);
      to(p, 'headRot', 0.5, e.k);
      to(p, 'bodyRot', 0, e.k);
    },
  },
  laughX3: {
    seconds: 1.3,
    ease: 0.05,
    apply(p, e) {
      // Exactly three identical shakes. Then silence.
      const h = e.t < 1.2 ? Math.abs(osc(e.t, 1.25)) : 0;
      p.bodyY += 0.035 * h * e.k;
      p.squash += 0.04 * h * e.k;
      p.headRot += e.F * 0.1 * h * e.k;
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
    seconds: 1.3,
    ease: 0.05,
    apply(p, e) {
      const buzz = hold(e.t, 0.05, 1.1, 0.05);
      p.bodyRot += 0.04 * Math.sin(e.t * 90) * buzz * e.k;
      p.headRot += 0.06 * Math.sin(e.t * 77) * buzz * e.k;
      // One arm "teleports" into a strange pose and back as if nothing happened.
      if (e.t > 0.35 && e.t < 0.6) p.armR = 2.3;
      if (e.t > 0.7 && e.t < 0.78) p.spin = -1;
      if (e.t > 0.85 && e.t < 0.95) p.bodyY += 0.06;
    },
  },

  // ─── Счётчик ──────────────────────────────────────────────────────────────────────────────
  countHeads: {
    seconds: 3.4,
    apply(p, e) {
      // Points at each Матия around in turn: one, two, three.
      const aim = e.t < 1.1 ? 0 : e.t < 1.9 ? 1 : 2;
      const angle = [1.2, 1.7, 2.2][aim]!;
      to(p, 'armR', e.F * angle + 0.1 * bump(e.t % 0.8, 0, 0.2), e.k * seg(e.t, 0, 0.3));
      to(p, 'headRot', e.F * (angle - 1.7) * 0.3, e.k);
      if (e.at(0.4)) e.fx({ kind: 'glyph', text: '1' });
      if (e.at(1.2)) e.fx({ kind: 'glyph', text: '2' });
      if (e.at(2)) e.fx({ kind: 'glyph', text: '3' });
      p.headRot += -e.F * 0.15 * bump(e.t, 2.6, 3.1) * e.k;
    },
  },
  mentalMath: {
    seconds: 1.1,
    loop: true,
    apply(p, e) {
      // Writes column sums in the air; symbols float up with every operation.
      const n = Math.floor(e.t / 1.1);
      armTo(p, 'R', e.F * (1.45 + 0.1 * osc(e.t, 5)) - 0.15 * ((e.t % 1.1) / 1.1), 0, e.k);
      to(p, 'headRot', -e.F * 0.08 + 0.06 * bump(e.t % 1.1, 0, 0.2), e.k);
      if (e.at(n * 1.1 + 0.05)) e.fx({ kind: 'glyph', text: ['+', '7', '×', '3', '=', '21', '−', '4'][n % 8]! });
    },
  },
  countdown: {
    seconds: 3.6,
    apply(p, e) {
      const go = seg(e.t, 2.7, 2.9);
      armTo(p, 'R', mix(e.F * 1.3, 2.9, go), mix(e.F * 1.25, 0, go), e.k);
      armTo(p, 'L', mix(-0.1, -2.9, go), 0, e.k);
      p.bodyY += 0.12 * bump(e.t, 2.7, 3.3) * e.k;
      p.headRot += -e.F * 0.08 * (bump(e.t, 0.3, 0.6) + bump(e.t, 1.1, 1.4) + bump(e.t, 1.9, 2.2)) * e.k;
      if (e.at(0.3)) e.fx({ kind: 'glyph', text: '3' });
      if (e.at(1.1)) e.fx({ kind: 'glyph', text: '2' });
      if (e.at(1.9)) e.fx({ kind: 'glyph', text: '1' });
      if (e.at(2.7)) e.fx({ kind: 'glyph', text: '0' });
    },
  },
  mindPalace: {
    seconds: 4.6,
    apply(p, e) {
      // Fingertips to the temples… then flicking through invisible images… "Found it!"
      const temples = 1 - seg(e.t, 1.1, 1.4);
      const swipe = hold(e.t, 1.2, 3.4, 0.2);
      const found = seg(e.t, 3.4, 3.55);
      handToTemple(p, e.rig, 'L', e.F, e.k * temples);
      handToTemple(p, e.rig, 'R', e.F, e.k * temples);
      armTo(p, 'L', e.F * (1.5 + 0.3 * osc(e.t, 1.1)), e.F * 0.6, e.k * swipe * (1 - found));
      armTo(p, 'R', e.F * (1.9 + 0.8 * osc(e.t, 1.6)), e.F * 0.4, e.k * swipe * (1 - found));
      armTo(p, 'R', e.F * 2.95, 0, e.k * found);
      armTo(p, 'L', e.F * 0.3, e.F * 0.3, e.k * found);
      to(p, 'headRot', -e.F * 0.12 * temples + 0.1 * osc(e.t, 0.8) * swipe, e.k);
      p.bodyY += 0.06 * bump(e.t, 3.4, 3.9) * e.k;
      for (let i = 0; i < 5; i++) if (e.at(1.3 + i * 0.42)) e.fx({ kind: 'glyph', text: String(Math.floor(hash(i + 3) * 10)) });
      if (e.at(3.45)) e.fx({ kind: 'glyph', text: '!' });
    },
  },
  tapFoot: {
    seconds: 1.6,
    still: true,
    apply(p, e) {
      p.legR += e.F * 0.25 * Math.max(0, osc(e.t, 2.5)) * hold(e.t, 0, 1.4) * e.k;
    },
  },

  // ─── Дух Пустоты ──────────────────────────────────────────────────────────────────────────
  dissolve: {
    seconds: 1.9,
    ease: 0.2,
    apply(p, e) {
      // Squeezes into a thin line, vanishes for a moment, and unfolds again.
      const thin = seg(e.t, 0.1, 0.6) * (1 - seg(e.t, 1.2, 1.8));
      p.spin *= mix(1, 0.03, thin);
      p.squash += 0.1 * thin;
    },
  },
  dive: {
    seconds: 3.4,
    still: true,
    apply(p, e) {
      // Dives into the white floor like into water and surfaces in the same spot.
      const under = seg(e.t, 0.5, 1.4) * (1 - seg(e.t, 2, 3));
      to(p, 'armL', -2.95, e.k * seg(e.t, 0, 0.5));
      to(p, 'armR', 2.95, e.k * seg(e.t, 0, 0.5));
      to(p, 'legL', 0, e.k);
      to(p, 'legR', 0, e.k);
      p.figureY = mix(p.figureY, -2.4 * under, e.k);
    },
  },
  ripple: {
    seconds: 2.2,
    apply(p, e) {
      to(p, 'armR', e.F * (1.5 + 0.1 * bump(e.t, 0.5, 0.8)), e.k);
      p.headRot += 0.12 * e.k;
      if (e.at(0.6)) e.fx({ kind: 'ring' });
      if (e.at(1)) e.fx({ kind: 'ring' });
    },
  },
  welcome: {
    seconds: 2.9,
    ease: 0.5,
    apply(p, e) {
      const open = seg(e.t, 0, 1.2);
      to(p, 'armL', -1.55, open * e.k);
      to(p, 'armR', 1.55, open * e.k);
      p.bodyRot += -e.F * 0.3 * bump(e.t, 1.3, 2.6) * e.k;
      p.headRot += -e.F * 0.15 * bump(e.t, 1.3, 2.6) * e.k;
    },
  },
  somersault: {
    seconds: 2.4,
    still: true,
    ease: 0.1,
    apply(p, e) {
      // A lazy full turn in the air, around the middle of the body.
      p.figurePivot = 0.85;
      p.figureRot += e.F * TAU * smooth(e.t / 2.4);
      p.bodyY += 0.2 * bump(e.t, 0, 2.4);
    },
  },

  // ─── Суетливый ────────────────────────────────────────────────────────────────────────────
  startStop: {
    seconds: 3.2,
    apply(p, e) {
      // Starts waving → no, clapping → no, hopping → never mind.
      const wave = hold(e.t, 0, 0.8, 0.1);
      const clap = hold(e.t, 0.8, 1.6, 0.1);
      const hop = hold(e.t, 1.6, 2.3, 0.1);
      const shrug = hold(e.t, 2.3, 3.2, 0.15);
      to(p, 'armR', 2.5 + 0.3 * osc(e.t, 3), wave * e.k);
      const clapAt = ahead(e.rig, e.F, 0.62, -0.15);
      const gap = 0.06 * Math.max(0, osc(e.t, 4));
      reach(p, e.rig, 'L', { x: clapAt.x - e.F * gap, y: clapAt.y }, e.F, clap * e.k, { layer: FRONT });
      reach(p, e.rig, 'R', { x: clapAt.x + e.F * gap, y: clapAt.y }, e.F, clap * e.k, { layer: FRONT });
      p.bodyY += 0.08 * bump(e.t, 1.7, 2.1) * e.k;
      p.squash -= 0.06 * bump(e.t, 1.6, 1.75) * hop * e.k;
      to(p, 'armL', -0.5, shrug * e.k);
      to(p, 'armR', 0.5, shrug * e.k);
      p.headRot += 0.15 * shrug * e.k;
    },
  },
  forgotWhy: {
    seconds: 3.4,
    apply(p, e) {
      const snap = hold(e.t, 1.2, 2.5, 0.2);
      const shrug = seg(e.t, 2.5, 2.8);
      armTo(p, 'R', mix(e.F * (1.2 - 0.2 * snap), 0.8, shrug), mix(e.F * (1.4 + 0.25 * Math.abs(osc(e.t, 3)) * snap), 0.2, shrug), e.k);
      to(p, 'armL', mix(p.armL, -0.8, shrug), e.k);
      p.headRot += (0.15 * snap + 0.1 * shrug) * e.k;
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
  inMyDay: {
    seconds: 2.8,
    apply(p, e) {
      armTo(p, 'R', e.F * 1.25, e.F * (1.35 + 0.3 * osc(e.t, 3)), e.k);
      p.headRot += 0.08 * osc(e.t, 1.5) * e.k;
      p.bodyRot += -e.F * 0.05 * e.k;
    },
  },
  backAche: {
    seconds: 3.2,
    apply(p, e) {
      // Straightens up in creaky little jerks, a hand on the back… and sighs with relief.
      const up = Math.floor(seg(e.t, 0.3, 2) * 4) / 4;
      behindBack(p, e.rig, e.F, e.k, 'R');
      p.bodyRot += e.F * 0.36 * up * e.k;
      p.headRot += e.F * 0.1 * up * e.k;
      p.squash -= 0.04 * bump(e.t, 2.2, 2.9) * e.k;
    },
  },
  pardon: {
    seconds: 2.4,
    apply(p, e) {
      handToTemple(p, e.rig, 'R', e.F, e.k, 0);
      p.bodyRot += -e.F * 0.22 * e.k;
      p.headRot += 0.15 * e.k;
    },
  },
  radioExercise: {
    seconds: 5,
    apply(p, e) {
      // Arms to the sides, arms up, bends left and right — slowly, with dignity.
      const up = hold(e.t, 1.3, 2.6, 0.35);
      const bend = hold(e.t, 2.6, 4.6, 0.35);
      const creak = 0.02 * Math.sin(e.t * 31);
      to(p, 'armL', mix(-1.5, -2.8, up + bend * 0.9) + creak, e.k);
      to(p, 'armR', mix(1.5, 2.8, up + bend * 0.9) - creak, e.k);
      to(p, 'bodyRot', 0.2 * osc(e.t, 0.5) * bend, e.k);
      to(p, 'headRot', 0, e.k);
    },
  },
  cough: {
    seconds: 1.3,
    still: true,
    apply(p, e) {
      handToFace(p, e.rig, 'R', e.F, e.k, -0.25);
      const jolt = bump(e.t, 0.35, 0.55) + bump(e.t, 0.65, 0.85);
      p.bodyRot += -e.F * 0.12 * jolt * e.k;
      p.squash -= 0.03 * jolt * e.k;
    },
  },
};
