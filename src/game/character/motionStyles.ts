import type { CodeMotionStyleId } from '../../types/character';
import { bump, clamp01, hash, mix, smooth } from './animMath';
import type { MotionCtx, MotionStyle, Pose } from './CharacterAnimator';
import { ahead, armTo, behindBack, FRONT, handOnHip, handToFace, reach, step } from './poseKit';
import * as CR from './emoteKit/cereteel';
import * as GP from './emoteKit/grandpa';
import * as TS from './emoteKit/tsundere';
import { click } from './emoteKit/mime';

/*
 * Gaits of the temperaments that numbers can't express. Each style runs after the numeric gait
 * and overrides what makes the character itself. Angle conventions (billboard plane):
 *  - an arm or leg at 0 hangs straight down; `F * π/2` points it forward, `F * π` straight up;
 *  - `bodyRot = -F * x` bends the torso forward, `headRot = -F * x` nods the head down.
 */

const PI = Math.PI;
/** How much the Матия stands still: 1 idle, 0 walking. */
const still = (m: MotionCtx): number => 1 - clamp01(m.wb);
/** Walking but not running. */
const walking = (m: MotionCtx): number => clamp01(m.wb) * (1 - m.run);
const running = (m: MotionCtx): number => clamp01(m.wb) * m.run;
/** A periodic 0 → 1 → 0 pulse lasting `len` seconds every `period` seconds. */
const every = (time: number, period: number, len: number, offset = 0): number => bump((time + offset) % period, 0, len);

/** Both arms by angle; they straighten out as they go. */
function arms(p: Pose, l: number, r: number, k: number): void {
  armTo(p, 'L', l, 0, k);
  armTo(p, 'R', r, 0, k);
}

/** Соня — a professional sleeper. */
const sleepy: MotionStyle = {
  walkStep: 0.8,
  runStep: 0.9,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    // Idle: as if in bed — head resting on an invisible pillow (tipped back, the same way for either
    // facing), deep slow breathing; the head follows each breath a little late.
    const breath = Math.sin(m.time * 1.1);
    p.headRot = mix(p.headRot, F * (0.28 + 0.03 * Math.sin(m.time * 1.1 - 0.7)), i) + mix(0, -F * 0.2, w + r);
    p.squash += 0.025 * breath * i;
    arms(p, -0.05 + 0.02 * breath, 0.05 - 0.02 * breath, i);
    p.bodyRot += 0.04 * Math.sin(m.time * 0.5) * i;
    // Walk: shuffling in slippers — feet barely leave the floor, no bounce; the heavy head lolls
    // from side to side a beat behind the steps.
    p.legL *= mix(1, 0.35, w);
    p.legR *= mix(1, 0.35, w);
    p.bodyY *= 1 - w;
    p.headRot += 0.05 * Math.sin(m.phase - 0.9) * w;
    p.bodyRot += 0.02 * Math.sin(m.phase - 0.3) * w;
    // Run without waking: limp arms dangling behind, head lolling.
    const lag = Math.sin(m.phase - 1.2);
    arms(p, -F * 0.35 + 0.15 * lag, -F * 0.35 - 0.15 * lag, r);
    p.headRot += 0.15 * Math.sin(m.phase * 0.5) * r;
    p.bodyY *= 1 - 0.6 * r;
    // Jump like a rag doll: the limp arms float up and the head lolls back while in the air.
    armTo(p, 'L', p.armL - 0.45, 0, m.air);
    armTo(p, 'R', p.armR + 0.45, 0, m.air);
    p.headRot += F * 0.15 * m.air;
  },
};

/** Выжатый — genuinely exhausted after work. */
const drained: MotionStyle = {
  walkStep: 0.75,
  runStep: 0.7,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    // Idle: barely holding on — the head sinks slowly, then jerks back up.
    const cycle = (m.time % 5.5) / 5.5;
    const sink = cycle < 0.85 ? smooth(cycle / 0.85) : 1 - smooth((cycle - 0.85) / 0.05);
    p.headRot = mix(p.headRot, -F * (0.08 + 0.3 * sink), i);
    p.squash -= 0.035 * i;
    p.bodyRot += -F * 0.05 * i + 0.03 * Math.sin(m.time * 0.7) * i;
    arms(p, -0.02, 0.02, i);
    // Walk: a zombie after a shift — limp arms, heavy steps, head down.
    arms(p, -0.04 + 0.06 * p.legL, 0.04 + 0.06 * p.legR, w);
    p.headRot = mix(p.headRot, -F * 0.25 + 0.06 * Math.sin(m.phase - 0.7), w); // lags the step: a heavy head
    p.bodyY = mix(p.bodyY, 0.012 * Math.abs(m.s), w);
    p.bodyRot += -F * 0.08 * w;
    // Run through effort: bent forward, head bobbing hard, arms swinging heavily.
    p.bodyRot += -F * 0.22 * r;
    p.headRot += -F * 0.12 * Math.sin(m.phase - 0.5) ** 2 * r;
    p.squash -= 0.03 * r;
    // A jump costs everything: folded forward in the air, arms dangling, the head hanging.
    p.bodyRot += -F * 0.14 * m.air;
    p.headRot += -F * 0.12 * m.air;
    arms(p, F * 0.3, F * 0.35, 0.8 * m.air);
  },
};

/** Лунатик — does chores in their sleep. */
const sleepwalker: MotionStyle = {
  walkStep: 0.85,
  runStep: 2.3,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    // Arms always stretched forward, never swinging.
    // The hands feel their way: each drifts on its own slow period, a little more while standing.
    const feel = 1 + 1.5 * i;
    // Even in a jump the arms stay out, only floating up a little.
    armTo(p, 'L', F * (1.45 + 0.03 * feel * Math.sin(m.time * 0.8) + 0.2 * m.air), 0, 1);
    armTo(p, 'R', F * (1.5 + 0.03 * feel * Math.sin(m.time * 0.61 + 1) + 0.15 * m.air), 0, 1);
    // Idle: searching — head tipped back, slowly turning this way and that.
    p.headRot = mix(p.headRot, F * 0.14 + 0.13 * Math.sin(m.time * 0.45), i);
    p.bodyRot += 0.03 * Math.sin(m.time * 0.6) * i;
    // Moving: soft glide, no bounce, the torso doesn't sway at all.
    const mv = clamp01(m.wb);
    p.bodyY *= 1 - mv;
    p.bodyRot = mix(p.bodyRot, 0, mv * 0.8);
    p.headRot = mix(p.headRot, F * 0.1, mv);
    // Run: the arms stay, only the legs hurry.
    p.legL *= mix(1, 0.8, running(m));
    p.legR *= mix(1, 0.8, running(m));
  },
};

/** Трагик — every trifle is a Shakespearean tragedy. */
const tragic: MotionStyle = {
  walkStep: 0.6,
  runStep: 1.1,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    // Walk → run eased (smoothstep of the run blend): the arms fly up without a jolt.
    const rs = smooth(m.run);
    const w = clamp01(m.wb) * (1 - rs);
    const r = clamp01(m.wb) * rs;
    // Idle: heavy sighs every few seconds (sin² pulses: they start and end at rest); now and then
    // the back of the hand goes to the brow and stays a moment.
    const pulse = (period: number, len: number, offset: number) => {
      const u = clamp01(((m.time + offset) % period) / len);
      return Math.sin(Math.PI * u) ** 2;
    };
    const sigh = pulse(4.2, 1.6, 0);
    p.squash += 0.05 * sigh * i;
    p.headRot += F * (0.18 * sigh - 0.06 * pulse(4.2, 1.6, -0.25)) * i;
    const bu = clamp01(((m.time + 3) % 9.5) / 2.4);
    const brow = smooth(bu / 0.3) * (1 - smooth((bu - 0.7) / 0.3));
    handToFace(p, m.rig, 'R', F, brow * i, 0.14);
    // Walk: a funeral march — slow, solemn, hands folded in front, head bowed.
    // Hands folded over the belly.
    const belly = { x: F * 0.12 * (m.rig.torso.right - m.rig.torso.left), y: m.rig.torso.bottom + 0.3 * (m.rig.torso.top - m.rig.torso.bottom) };
    reach(p, m.rig, 'L', belly, F, w, { layer: FRONT });
    reach(p, m.rig, 'R', { x: belly.x + F * 0.03, y: belly.y + 0.02 }, F, w, { layer: FRONT });
    p.headRot = mix(p.headRot, -F * 0.18, w);
    p.bodyY *= 1 - w;
    p.bodyRot = mix(p.bodyRot, 0.03 * m.s, w);
    // Run: fleeing fate — arms flung up to the sky on both sides, head thrown back.
    arms(p, -2.45 + 0.12 * m.s, 2.45 + 0.12 * m.s, r);
    p.headRot = mix(p.headRot, F * 0.3, r);
  },
};

/** Дворецкий — a flawless servant with no master. */
const butler: MotionStyle = {
  walkStep: 1.15,
  runStep: 2.4,
  apply(p, m) {
    const F = m.F;
    // Hands behind the back, spine like a string, always — even in a jump (letting the arms out
    // there popped them through the torso's draw order).
    behindBack(p, m.rig, F, 1);
    const mv = clamp01(m.wb);
    // Idle: only breathing moves; the body barely stirs. Every ~8 s he quietly straightens up.
    p.bodyRot *= 0.15;
    p.headRot *= 0.2;
    const tall = Math.sin(Math.PI * clamp01(((m.time + 2) % 8.3) / 1.4)) ** 2 * (1 - mv);
    p.squash += 0.012 * tall;
    p.headRot += F * 0.035 * tall;
    // Running: the same small steps, only quicker, with a correct little forward lean.
    p.bodyRot -= F * 0.06 * running(m);
    // Moving: small even steps, the torso dead still — only the legs work.
    p.legL *= mix(1, 0.55, mv);
    p.legR *= mix(1, 0.55, mv);
    p.bodyY *= 0.1;
    p.headRot = mix(p.headRot, F * 0.04, mv);
  },
};

/** Дива — a star on the red carpet. */
const diva: MotionStyle = {
  walkStep: 0.9,
  runStep: 2.1,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    // Idle: hand on hip, chin up, weight shifting from hip to hip.
    const shift = Math.sin(m.time * 0.7);
    p.armL = mix(p.armL, -0.12, i);
    handOnHip(p, m.rig, 'R', F, i);
    p.headRot = mix(p.headRot, F * 0.12 + 0.04 * shift, i);
    p.bodyRot += 0.06 * shift * i;
    p.legL += 0.06 * Math.max(0, shift) * i;
    p.legR -= 0.06 * Math.max(0, -shift) * i;
    // Walk: the runway — one foot in front of the other, big hip sway, chin high.
    p.bodyRot += 0.12 * m.s * w;
    p.headRot = mix(p.headRot, F * 0.12 - 0.05 * m.s, w);
    arms(p, -0.1 - 0.15 * m.s, 0.1 + 0.15 * m.s, w);
    // Run: "ah, the heels" — tiny rapid steps, arms held out to the sides for balance, wrists
    // flapping a little with each step, chin still up.
    p.legL *= mix(1, 0.4, r);
    p.legR *= mix(1, 0.4, r);
    armTo(p, 'L', -0.75 + 0.04 * m.s, F * (0.35 + 0.1 * m.s), r);
    armTo(p, 'R', 0.75 + 0.04 * m.s, F * (0.35 - 0.1 * m.s), r);
    p.headRot = mix(p.headRot, F * 0.15, r);
    // Heels keep the torso quiet: its sway would whip the outstretched hands.
    p.bodyRot *= mix(1, 0.4, r);
    p.bodyY *= mix(1, 0.5, r);
  },
};

/** Мим — a silent actor in a world of invisible things. */
const mime: MotionStyle = {
  walkStep: 0.8,
  runStep: 1.2,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    // Idle: a living-statue mannequin — frozen; every 2.3 s one part clicks (≈0.1 s, a tiny
    // overshoot) into a new angle, holds it, and 1.1 s later clicks back. Crisp like a mime, but
    // never a one-frame jump.
    const beat = Math.floor(m.time / 2.3);
    const u = m.time - beat * 2.3;
    const part = Math.floor(hash(beat) * 4);
    const tw = Math.sign(hash(beat + 7) - 0.5) * 0.3 * (click(u, 0.05) - click(u, 1.15));
    const frozen = ['armL', 'armR', 'headRot', 'bodyRot'] as const;
    arms(p, -0.35, 0.35, i);
    p.headRot = mix(p.headRot, 0, i);
    p.bodyRot = mix(p.bodyRot, 0, i);
    p.squash = mix(p.squash, 1, i);
    const key = frozen[part]!;
    p[key] += tw * (key === 'bodyRot' ? 0.3 : 1) * i;
    // Walk: cartoon tiptoe — a leg rises high, hangs, and sets down softly (smoothstep on each
    // half-step: zero speed at the floor and at the top); a little rise on the lifted toe.
    const liftL = smooth(Math.max(0, m.s));
    const liftR = smooth(Math.max(0, -m.s));
    const tip = liftL - liftR;
    p.legL = mix(p.legL, F * 0.45 * liftL, w);
    p.legR = mix(p.legR, F * 0.45 * liftR, w);
    p.bodyY = mix(p.bodyY, 0.05 * (liftL + liftR), w);
    armTo(p, 'L', F * 0.5 + 0.2 * tip, 0, w);
    armTo(p, 'R', F * 0.55 - 0.2 * tip, 0, w);
    p.headRot = mix(p.headRot, -F * 0.04 * (liftL + liftR), w);
    // Run: riding an invisible bicycle — hands on the bars, legs pedalling in circles.
    const bars = ahead(m.rig, F, 0.7, -0.35);
    reach(p, m.rig, 'L', bars, F, r, { layer: FRONT });
    reach(p, m.rig, 'R', { x: bars.x + F * 0.02, y: bars.y }, F, r, { layer: FRONT });
    const legLen = m.rig.legR.length;
    const cx = F * 0.28 * legLen;
    const cy = m.rig.legR.y - 0.62 * legLen;
    const rad = 0.16 * legLen;
    step(p, m.rig, 'L', { x: cx + F * rad * Math.cos(m.phase), y: cy + rad * Math.sin(m.phase) }, F, r);
    step(p, m.rig, 'R', { x: cx - F * rad * Math.cos(m.phase), y: cy - rad * Math.sin(m.phase) }, F, r);
    p.bodyRot = mix(p.bodyRot, -F * 0.2, r);
    // Low enough that the lower foot stays on the floor: as the feet go round, the body rises when one
    // is at the bottom of its circle and sinks when they pass each other, so he pedals along the floor.
    // (A standing foot is a leg's length under the hip; the circles' middle only 0.62 of it, and the
    // lower foot `rad * |sin|` under that: so 0.38 legLen - rad * |sin| over the floor.)
    const low = Math.sin(m.phase) ** 2;
    // The rig is in character units, bodyY in metres (the height slider between them).
    p.bodyY = mix(p.bodyY, (m.rig.scale ?? 1) * (-0.38 * legLen + rad * (low - 0.2)), r);
  },
};

/** Неспешный — lives in slow motion. */
const slowmo: MotionStyle = {
  walkStep: 0.62,
  runStep: 0.5,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    // Idle: underwater — every part drifts, each lagging behind the previous one.
    const t = m.time * 0.55;
    arms(p, -0.14 + 0.12 * Math.sin(t), 0.14 + 0.12 * Math.sin(t - 0.8), i);
    p.headRot = mix(p.headRot, 0.08 * Math.sin(t - 1.4), i);
    p.bodyRot = mix(p.bodyRot, 0.05 * Math.sin(t - 0.4), i);
    p.tail = mix(p.tail, 0.25 * Math.sin(t - 2), i);
    // Walk: long strides with inertia; the arms swing late, the hands trailing, the head later still.
    const lag = Math.sin(m.phase - 0.9);
    p.legL *= 1 + 0.4 * clamp01(m.wb);
    p.legR *= 1 + 0.4 * clamp01(m.wb);
    p.headRot += 0.05 * lag * clamp01(m.wb);
    const sw = Math.sin(m.phase - 0.5);
    armTo(p, 'L', -0.08 - F * 0.3 * sw, F * 0.15 * Math.cos(m.phase - 0.5), w);
    armTo(p, 'R', 0.08 + F * 0.3 * sw, -F * 0.15 * Math.cos(m.phase - 0.5), w);
    // Run: heroic slow motion — huge strides, sweeping arms trailing the legs (the forward hand
    // curling a little), all at a third of the speed.
    const rs = Math.sin(m.phase - 0.35);
    p.legL = mix(p.legL, F * 0.8 * m.s, r);
    p.legR = mix(p.legR, -F * 0.8 * m.s, r);
    armTo(p, 'L', -F * 1.1 * rs - 0.2, F * 0.35 * Math.max(0, -rs), r);
    armTo(p, 'R', F * 1.1 * rs + 0.2, F * 0.35 * Math.max(0, rs), r);
    p.bodyRot = mix(p.bodyRot, -F * 0.2 + 0.05 * lag, r);
    p.bodyY = mix(p.bodyY, 0.07 * m.s * m.s, r);
    p.headRot = mix(p.headRot, -F * 0.06 + 0.04 * lag, r);
    p.tail += 0.4 * lag * r;
  },
};

/** Изучающий людей — copies humans from an instruction and gets it slightly wrong. */
const student: MotionStyle = {
  walkStep: 1,
  runStep: 1.9,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    // Idle: too even, perfectly symmetric; breathes exactly every three seconds.
    const inhale = bump(m.time % 3, 0, 0.6);
    arms(p, -0.08, 0.08, i);
    p.headRot = mix(p.headRot, 0, i);
    p.bodyRot = mix(p.bodyRot, 0, i);
    p.headY = mix(p.headY, 0, i);
    p.squash = mix(p.squash, 1 + 0.03 * inhale, i);
    // Walk: pacing — the arm swings with the leg on the same side.
    const swing = 0.4 * clamp01(m.wb);
    arms(p, -0.05 + m.s * swing, 0.05 - m.s * swing, w);
    p.bodyRot = mix(p.bodyRot, 0, w);
    p.headRot = mix(p.headRot, 0, w);
    p.bodyY = mix(p.bodyY, 0, w);
    // Run: a creepy spider — bent double, arms reaching down and stepping like extra legs. (The
    // old hash "micro-freezes" jumped the phase; the scuttle is fast enough to be creepy alone.)
    const ph = m.phase;
    const s2 = Math.sin(ph);
    p.bodyRot = mix(p.bodyRot, -F * 1.0, r);
    arms(p, F * 1.0 + 0.55 * s2, F * 1.0 - 0.55 * s2, r);
    p.legL = mix(p.legL, -1.2 + 0.3 * Math.sin(ph), r);
    p.legLBend = mix(p.legLBend, 1.4, r);
    p.legR = mix(p.legR, 1.2 + 0.3 * Math.sin(ph + PI), r);
    p.legRBend = mix(p.legRBend, -1.4, r);
    p.armLBend = mix(p.armLBend, -F * 0.5, r);
    p.armRBend = mix(p.armRBend, -F * 0.5, r);
    // Splayed, curled legs are shorter: drop the hips so the feet stay on the floor.
    p.figureY = mix(p.figureY, -0.17 * m.rig.legL.length, r);
    p.headRot = mix(p.headRot, F * 1.0, r);
    p.bodyY = mix(p.bodyY, 0.02 * Math.abs(s2), r);
  },
};

/** Счётчик — counts everything; walks in three-four time. */
const counter: MotionStyle = {
  walkStep: 1,
  runStep: 1.1,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const mv = clamp01(m.wb);
    // Idle: a metronome head and a finger beating time.
    const tick = Math.sin(m.time * PI * 1.6);
    const tri = (2 / PI) * Math.asin(tick);
    p.headRot = mix(p.headRot, 0.12 * tri, i);
    p.armR = mix(p.armR, F * (0.55 + 0.12 * Math.abs(tick)), i);
    // Walk and run: a waltz — ONE-two-three, the first beat of each bar rises and turns. The
    // accent is a smooth swell peaking mid-way through the bar's first step (no switch between
    // beats); the head answers the body's sway a little late, the arms later still.
    const bar = m.phase / (3 * PI);
    const acc = 0.2 + 0.8 * (0.5 + 0.5 * Math.cos(2 * PI * (bar - 1 / 6))) ** 2;
    const sway = Math.sin(m.phase / 3);
    p.bodyY = mix(p.bodyY, Math.abs(m.s) * 0.075 * acc, mv);
    p.bodyRot = mix(p.bodyRot, 0.12 * sway, mv);
    p.headRot = mix(p.headRot, -0.1 * Math.sin(m.phase / 3 - 0.45), mv);
    const swayArms = Math.sin(m.phase / 3 - 0.7);
    arms(p, -0.35 - 0.12 * swayArms, 0.35 - 0.12 * swayArms, mv);
  },
};

/** Дух Пустоты — the white void is home; never walks, floats. */
const voidSpirit: MotionStyle = {
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const mv = clamp01(m.wb);
    const r = running(m);
    // Always afloat: the contact shadow stays on the floor below, the legs follow the body.
    p.bodyY = 0.38 + 0.05 * Math.sin(m.time * 1.1);
    p.plantLegs = 0;
    // Idle: meditating in the air — lotus seat. The hips draw in under the body and each leg turns
    // over around its middle as it settles, taking its time: the foot swings in under the body up
    // to the hip, the knee rises outward. Moving off or jumping, the legs unfold again.
    arms(p, -0.55 + 0.04 * Math.sin(m.time), 0.55 - 0.04 * Math.sin(m.time), i);
    const lotus = smooth(m.settle);
    p.legL = mix(p.legL, -0.95, lotus);
    p.legR = mix(p.legR, 0.95, lotus);
    p.legLTurn = PI * lotus;
    p.legRTurn = -PI * lotus;
    p.legLX = -m.rig.legL.x * lotus;
    p.legRX = -m.rig.legR.x * lotus;
    // The crossed legs lie in front of the body once they are drawn in.
    if (lotus > 0.3) p.legLLayer = p.legRLayer = 1;
    p.headRot = mix(p.headRot, 0.04 * Math.sin(m.time * 0.6), i);
    // Glide: no steps at all, legs trailing behind like a scarf.
    p.legL = mix(p.legL, -F * (0.3 + 0.06 * Math.sin(m.time * 3)), mv);
    p.legR = mix(p.legR, -F * (0.42 + 0.06 * Math.sin(m.time * 3 + 1)), mv);
    p.legLBend = mix(p.legLBend, -F * 0.5, mv);
    p.legRBend = mix(p.legRBend, -F * 0.35, mv);
    p.bodyRot = mix(p.bodyRot, -F * 0.12, mv);
    arms(p, -F * 0.2, -F * 0.25, mv * (1 - r));
    // Run: a fish — strong tilt, arms swept back like fins, body and tail rippling.
    const wave = Math.sin(m.time * 9);
    p.bodyRot = mix(p.bodyRot, -F * 0.4 + 0.06 * wave, r);
    arms(p, -F * 0.75 + 0.15 * wave, -F * 0.85 - 0.15 * wave, r);
    p.headRot = mix(p.headRot, F * 0.2 - 0.06 * wave, r);
    p.tail = mix(p.tail, 0.5 * Math.sin(m.time * 9 - 1), r);
    // Walk-cycle frames would look like walking on air, so the idle frames stay.
    if (p.frameState === 'walk' || p.frameState === 'run') p.frameState = 'idle';
  },
};

/** Церетэл — the imp who owns the void; never leaves the lotus, sits low, almost on the floor. */
const cereteel: MotionStyle = {
  // Lazy hops: fewer of them for the same distance.
  walkStep: 0.8,
  apply(p, m) {
    const F = m.F;
    const rig = m.rig;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    // Always the lotus, whatever he does; the legs go where the body goes.
    CR.lotus(p, rig, 1);
    p.plantLegs = 0;
    // The crossed legs are never quite still. Sitting, the knees lazily rise and fall a little
    // (the left a beat behind the right), and now and then a foot wiggles. Running, they tremble
    // and the leading knee lifts in the wind. In the air they drift apart and dangle; landing,
    // they bounce up once.
    const flapR = 0.5 - 0.5 * Math.cos(m.time * 1.5);
    const flapL = 0.5 - 0.5 * Math.cos(m.time * 1.5 - 0.7);
    const wiggle = Math.sin(m.time * 11) * (every(m.time, 6.1, 0.9) + every(m.time, 6.1, 0.9, 3.4));
    const trem = Math.sin(m.time * 27);
    const leadUp = (s: 'L' | 'R') => (CR.lead(F) === s ? 0.07 : 0.025);
    const land = m.landT ?? 99;
    const dangle = m.air + 0.6 * bump(land, 0.05, 0.4);
    CR.kneesUp(
      p,
      0.07 * flapL * i + (leadUp('L') + 0.02 * trem) * r + 0.14 * dangle,
      0.07 * flapR * i + (leadUp('R') - 0.02 * trem) * r + 0.12 * dangle,
      0.07 * wiggle * i + 0.04 * trem * r + 0.12 * Math.sin(m.time * 7) * m.air,
      -0.05 * wiggle * i - 0.04 * trem * r - 0.1 * Math.sin(m.time * 7 + 1) * m.air,
    );
    CR.handsOnKnees(p, rig, F, 1);
    // Idle: lounging, looking down on everyone — chin up, a slow sway, and every few seconds the
    // gaze drifts somewhere new (eased over most of a second) and stays there.
    const breath = Math.sin(m.time * 1.2);
    const look = (n: number): number => (hash(n) - 0.5) * 0.16;
    const slot = Math.floor(m.time / 3.4);
    const gaze = mix(look(slot - 1), look(slot), smooth((m.time - slot * 3.4) / 0.9));
    p.bodyY = CR.seat(rig) + 0.006 * (breath + 1);
    p.squash += 0.012 * breath * i;
    p.bodyRot = mix(p.bodyRot, F * 0.05 + 0.035 * Math.sin(m.time * 0.75), i);
    p.headRot = mix(p.headRot, F * (0.1 + gaze) + 0.03 * Math.sin(m.time * 0.75 - 0.6), i);
    // Walk: lazy, rounded hops on the seat, hands staying on the knees — up and down like a
    // swell, no hard landings; leaning back, rocking to one side on one hop and to the other on
    // the next, the head nodding along a beat late and the cap floating a beat after that.
    const hop = 0.5 - 0.5 * Math.cos(2 * m.phase);
    const late = 0.5 - 0.5 * Math.cos(2 * m.phase - 0.8);
    p.bodyY += 0.075 * hop * w;
    p.squash += (0.02 * hop - 0.03 * (1 - hop) ** 3) * w;
    p.bodyRot = mix(p.bodyRot, F * 0.07 + 0.05 * Math.sin(m.phase), w);
    const nod = 0.05 * Math.sin(m.phase - 0.6);
    p.headRot = mix(p.headRot, F * (0.11 + 0.03 * Math.cos(2 * m.phase - 1.3)) + nod, w);
    p.hatY += 0.035 * (late - hop) * w;
    p.hatRot += (0.07 * Math.sin(m.phase - 1.2) - nod) * w;
    // Run: a sled — no more hops, rushing low and leaning back, the head keeping the horizon; the
    // seat rattles over the bumps.
    p.bodyY += 0.008 * (Math.sin(m.time * 31) + Math.sin(m.time * 19)) * r;
    p.bodyRot = mix(p.bodyRot, F * 0.26, r);
    p.headRot = mix(p.headRot, -F * 0.14 + 0.03 * Math.sin(m.time * 23), r);
    if (rig.hat.on) {
      // The wind gets under the brim: the cap rides up off the head and slides back onto the
      // back of it, front up — but it stays on. The trailing hand reaches up past the back of the
      // head (the arm stretching like rubber, it is far too short; drawn over the head and the cap
      // so the grip shows) and holds it by the back edge, and the cap flaps around that hand.
      const h = rig.hat;
      // Let go over the gust's dying down, so the hand comes back to the knee unhurried.
      const u = smooth(m.runLinger);
      const gx = -F * 0.9 * (F > 0 ? h.ax : 1 - h.ax) * h.w;
      const gy = (0.1 - h.ay) * h.h;
      p.hatX += -F * 0.14 * h.w * u;
      p.hatY += (0.05 + 0.015 * (1 + Math.sin(m.time * 13)) * r) * h.h * u;
      p.hatRot += F * 0.28 * u;
      CR.hatTurnAbout(p, gx, gy, F * (0.05 * Math.sin(m.time * 15) + 0.03 * Math.sin(m.time * 23 + 1)) * r);
      // Over the head from the start of the reach, while the hand is still low by the knee.
      CR.straightTo(p, rig, CR.trail(F), CR.hatPoint(p, rig, gx, gy), u, FRONT, 0.06);
      // Jump: the cap pops off the head and flies up above it, tipping back; after the landing it
      // drops back on — a beat later than him — squashes into the head and bounces once.
      const flight = m.airT ?? 0;
      const lift = 0.3 * h.w * smooth(flight / 0.45);
      const tip = F * 0.35 * smooth(flight / 0.5);
      const fall = 0.2;
      const down = land < fall ? 1 - (land / fall) ** 2 : 0;
      const k = land === 0 ? 1 : down;
      p.hatY += lift * k + CR.capBounce(land, fall, 0.1);
      p.hatRot += tip * (land === 0 ? 1 : 1 - smooth(land / fall)) - F * 0.06 * bump(land, fall + 0.08, fall + 0.45);
    }
    // However he leans, the lower knee stays on the floor (hops and emotes lift from there).
    p.bodyY += CR.seatAt(rig, p.bodyRot) - CR.seat(rig);
    // Walk-cycle frames would look like walking while seated, so the idle frames stay.
    if (p.frameState === 'walk' || p.frameState === 'run') p.frameState = 'idle';
  },
};

/** Суетливый — attention jumps from thing to thing. */
const fidget: MotionStyle = {
  walkStep: 1.1,
  runStep: 1.2,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    // Idle: absent-minded rocking heel to toe, glances darting around.
    const rock = Math.sin(m.time * 2.4);
    p.bodyY += 0.012 * (rock + 1) * i;
    p.bodyRot += -F * 0.03 * rock * i;
    const glance = Math.floor(m.time / 0.9);
    const target = (hash(glance) - 0.5) * 0.45;
    const snap = smooth(((m.time % 0.9) / 0.9) * 8);
    p.headRot = mix(p.headRot, mix((hash(glance - 1) - 0.5) * 0.45, target, snap), i);
    // Walk: bouncy, and every couple of seconds a hand shoots out — "oh, look!" — out in 0.15 s,
    // held, back in 0.2 s (eased at both ends, so it neither starts nor stops with a jolt).
    const pt = m.time % 2.2;
    const point = smooth(pt / 0.15) * (1 - smooth((pt - 0.5) / 0.2));
    p.bodyY += 0.05 * Math.abs(m.s) * w;
    armTo(p, 'R', F * 1.7, 0, point * w);
    // The pointing arm is drawn over the head, like a hand shooting up in front of the face.
    if (point * w > 0.35) p.armRLayer = FRONT;
    p.headRot += -F * 0.1 * point * w;
    // Run: chasing a butterfly — arms up, leaping, head tipped back.
    arms(p, -2.5 + 0.3 * m.s, 2.5 + 0.3 * m.s, r);
    p.bodyY += 0.1 * Math.abs(m.s) * r;
    p.headRot = mix(p.headRot, F * 0.3, r);
  },
};

/** Дед у подъезда — the kind grumbler from the bench. */
const grandpa: MotionStyle = {
  walkStep: 0.8,
  runStep: 1.7,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const r = running(m);
    const rig = m.rig;
    // The hand on the side he looks toward holds the (invisible) cane; the other stays clasped at
    // the small of his back whatever he does.
    const a = GP.lead(F);
    const len = rig.armR.length;
    // Hunched: the spine bends forward, the head juts out (tipped back to look ahead).
    p.bodyRot += -F * 0.18;
    // Idle: hands behind the back, a slow breath, and now and then a quiet "tut-tut" head shake.
    const shake = every(m.time, 6, 1.6) * Math.sin(m.time * 9);
    const breath = Math.sin(m.time * 1.3);
    behindBack(p, rig, F, 1);
    p.headRot = mix(p.headRot, F * (0.14 + 0.015 * breath) + 0.07 * shake, i);
    p.squash += 0.012 * breath * i;
    // Moving off, the cane hand leaves the back by way of his side, clear of the torso, and only
    // there changes its draw layer; stopping, it goes back the same way.
    // Moving off it takes 0.3 s (the settle clock); a standing jump doesn't move it.
    const mv = Math.min(1 - m.settle, clamp01(m.wb * 5));
    const outW = smooth(clamp01(mv * 2));
    const useW = smooth(clamp01(mv * 2 - 1));
    GP.limb(p, a, F * 0.7, 0, outW);
    // Walk: the cane plants ahead, stays on the floor while the body passes it (the hand slides
    // back), then lifts and swings forward in an arc; the body leans onto it as it plants.
    const u = (((m.phase / (2 * PI)) % 1) + 1) % 1;
    const PLANT = 0.62;
    let cx: number;
    let lift = 0;
    let lean = 0;
    if (u < PLANT) {
      cx = 1 - (2 * u) / PLANT;
      lean = Math.sin((Math.PI * u) / PLANT);
    } else {
      // Hermite swing from back to front, leaving and arriving at the planted speed.
      const s = (u - PLANT) / (1 - PLANT);
      const d = (-2 / PLANT) * (1 - PLANT);
      const s2 = s * s;
      const s3 = s2 * s;
      cx = -(2 * s3 - 3 * s2 + 1) + (s3 - 2 * s2 + s) * d + (-2 * s3 + 3 * s2) + (s3 - s2) * d;
      lift = Math.sin(Math.PI * s);
    }
    const shoulder = a === 'R' ? rig.armR : rig.armL;
    const cane = { x: shoulder.x + F * (0.42 + 0.2 * cx) * len, y: shoulder.y - (0.8 - 0.14 * lift) * len };
    const w = useW * (1 - r);
    reach(p, rig, a, cane, F, w, { hint: { x: -F * 0.5, y: -1 } });
    p.bodyRot += -F * (0.08 + 0.025 * lean) * mv * (1 - r);
    p.headRot = mix(p.headRot, F * 0.12 - F * 0.025 * Math.cos(2 * m.phase - 1), walking(m));
    p.legL *= mix(1, 0.6, walking(m));
    p.legR *= mix(1, 0.6, walking(m));
    // Run: an old man's hurry — bent further forward, one hand still on his back, the other
    // elbow pumping, tiny shuffling steps, the head bobbing a beat behind them.
    GP.limb(p, a, F * (0.4 + 0.2 * m.s), F * (0.9 - 0.15 * m.s), useW * r);
    p.bodyRot += -F * 0.12 * r;
    const bob = Math.sin(m.phase - 0.6);
    p.headRot = mix(p.headRot, F * 0.16 - F * 0.04 * bob * bob, r);
    p.legL *= mix(1, 0.35, r);
    p.legR *= mix(1, 0.35, r);
    p.bodyY = mix(p.bodyY, 0.015 * Math.abs(m.s), r);
    GP.freedLayer(p, a, 1, 0, useW > 0.02);
    // Jumping: a stiff little hop — the legs barely tuck.
    p.legL *= 1 - 0.85 * m.air;
    p.legR *= 1 - 0.85 * m.air;
    p.legLBend *= 1 - 0.85 * m.air;
    p.legRBend *= 1 - 0.85 * m.air;
  },
};

/**
 * Цундере — not that she cares. Her arms hang straight and stiff at her sides, fists down, nose
 * up; now and then she folds them (rounded elbows, the forearms across the chest), holds it with a
 * small "hmph" and lets them drop. Standing, she now and then glances our way, catches herself,
 * huffs and turns her back for a moment. She walks with a stomp on every step, the straight arms
 * swinging short and stiff in time with it, and runs "not in a hurry at all".
 */
const tsundere: MotionStyle = {
  walkStep: 1.05,
  runStep: 1.8,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const w = walking(m);
    const r = running(m);
    const rig = m.rig;
    // Arms: straight, held a little out from her sides, a little stiffer than the gait's.
    TS.hang(p, 'L', 1);
    TS.hang(p, 'R', 1);
    // Walking and running: a short stiff swing that reaches its end on the footfall and rests
    // there a moment (a squared sine), like an offended march; shorter and quicker in the run.
    // (Squared less as she runs: at that cadence a square swing would jump across in one frame.)
    const g = 2.4 - 1.7 * m.run;
    const sw = Math.tanh(g * m.s) / Math.tanh(g);
    const swing = (0.3 * w + 0.22 * r) * sw;
    p.armL += -swing;
    p.armR += swing;
    // In the air the fists stay down, pressed a touch further out.
    p.armL -= 0.08 * m.air;
    p.armR += 0.08 * m.air;

    // Standing, a 15 s round: 2.0–2.58 she folds her arms (the trailing one first) · a small huff at 2.7 ·
    // held, breathing, to 5.4 · 5.4–6.0 the arms drop (the lead one first) · 9.0–9.4 the head lowers a
    // little, a peek, held to 9.95 · 9.95 a huff · 10.15–10.55 she turns her back, held ·
    // 12.6–13.0 turns round again, chin back up.
    const breath = Math.sin(m.time * 1.2);
    const u = (m.time + 1.5) % 15;
    // The turn only once she has settled (a turn mid-stride would flip her while walking). Folded
    // arms stay folded under a gag that leaves the arms alone; an emote that uses them sets its own.
    const settled = Math.min(i, m.settle);
    // The trailing forearm lies on top: it folds first and lets go last, so the arms never trade
    // places (TS.crossPoint).
    const foldTop = smooth(clamp01((u - 2.0) / 0.5)) * (1 - smooth(clamp01((u - 5.55) / 0.45)));
    const foldUnder = smooth(clamp01((u - 2.08) / 0.5)) * (1 - smooth(clamp01((u - 5.4) / 0.45)));
    // The fold lets go as smoothly as she starts walking (`settle` drops at once when she moves).
    TS.fold(p, rig, F, foldUnder * i, 0, TS.lead(F));
    TS.fold(p, rig, F, foldTop * i, 0, TS.trail(F));
    const folded = Math.min(foldTop, foldUnder) * i;
    const peek = smooth(clamp01((u - 9.0) / 0.4)) * (1 - smooth(clamp01((u - 9.95) / 0.25)));
    const huff = bump(u, 9.95, 10.35) + 0.8 * bump(u, 2.6, 3.0);
    // Nor while an emote plays (hers set their own facing): one that starts mid-turn turns her back.
    const away = smooth(clamp01((u - 10.15) / 0.4)) * (1 - smooth(clamp01((u - 12.6) / 0.4))) * settled * (1 - (m.emote ?? 0));
    // Idle: chin up, weight on one hip, a slow breath; shoulders a touch higher while folded.
    p.headRot = mix(p.headRot, F * (0.17 + 0.012 * breath - 0.16 * peek + 0.06 * huff + 0.03 * folded), i);
    p.bodyRot += (0.035 - F * 0.03 * peek) * i;
    p.squash += (0.01 * breath + 0.025 * huff * settled + 0.01 * folded) * i;
    p.legL += 0.06 * i;
    p.legR += 0.02 * i;
    // On top of the animator's own turning (it uses spin too), not instead of it.
    p.spin *= Math.cos(Math.PI * away);

    // Walk: a stomp on every step — the knee lifts high on the swing, the foot comes down hard (a
    // short squash and the head jolting with it), chin up. Footfall is where the legs spread most.
    const frac = (((m.phase / Math.PI) % 1) + 1) % 1;
    const hit = Math.exp(-(((frac - 0.54) / 0.11) ** 2));
    const c = Math.cos(m.phase);
    p.legL *= mix(1, 1.2, w);
    p.legR *= mix(1, 1.2, w);
    p.legLBend += -F * 0.55 * Math.max(0, F * c) * w;
    p.legRBend += -F * 0.55 * Math.max(0, -F * c) * w;
    p.squash -= 0.045 * hit * w;
    p.headRot = mix(p.headRot, F * 0.15 - F * 0.035 * hit, w);
    p.bodyRot *= mix(1, 0.4, w);
    // Run: «I am not in a hurry at all» — upright, even leaning back a touch, short quick steps,
    // chin up.
    p.legL *= mix(1, 0.7, r);
    p.legR *= mix(1, 0.7, r);
    p.bodyRot = mix(p.bodyRot, F * 0.05 + 0.02 * Math.sin(m.phase), r);
    p.headRot = mix(p.headRot, F * 0.2, r);
    p.bodyY *= mix(1, 0.6, r);
    // Jump: the legs hardly tuck, chin up.
    p.legL *= 1 - 0.6 * m.air;
    p.legR *= 1 - 0.6 * m.air;
    p.legLBend *= 1 - 0.6 * m.air;
    p.legRBend *= 1 - 0.6 * m.air;
    p.headRot += F * 0.08 * m.air;
  },
};

export const MOTION_STYLES: Record<CodeMotionStyleId, MotionStyle> = {
  sleepy,
  drained,
  sleepwalker,
  tragic,
  butler,
  diva,
  mime,
  slowmo,
  student,
  counter,
  voidSpirit,
  fidget,
  grandpa,
  tsundere,
  cereteel,
};
