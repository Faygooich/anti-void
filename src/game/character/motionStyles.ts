import type { CodeMotionStyleId } from '../../types/character';
import { bump, clamp01, hash, mix, smooth } from './animMath';
import type { MotionCtx, MotionStyle, Pose } from './CharacterAnimator';
import { ahead, armTo, behindBack, FRONT, handOnHip, handToFace, reach, step } from './poseKit';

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
    // Idle: as if in bed — head resting on an invisible pillow, deep slow breathing.
    const breath = Math.sin(m.time * 1.1);
    p.headRot = mix(p.headRot, 0.28 + 0.03 * breath, i) + mix(0, -F * 0.2, w + r);
    p.squash += 0.025 * breath * i;
    arms(p, -0.05 + 0.02 * breath, 0.05 - 0.02 * breath, i);
    p.bodyRot += 0.04 * Math.sin(m.time * 0.5) * i;
    // Walk: shuffling in slippers — feet barely leave the floor, no bounce.
    p.legL *= mix(1, 0.35, w);
    p.legR *= mix(1, 0.35, w);
    p.bodyY *= 1 - w;
    // Run without waking: limp arms dangling behind, head lolling.
    const lag = Math.sin(m.phase - 1.2);
    arms(p, -F * 0.35 + 0.15 * lag, -F * 0.35 - 0.15 * lag, r);
    p.headRot += 0.15 * Math.sin(m.phase * 0.5) * r;
    p.bodyY *= 1 - 0.6 * r;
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
    p.headRot = mix(p.headRot, -F * 0.25 + 0.06 * m.s, w);
    p.bodyY = mix(p.bodyY, 0.012 * Math.abs(m.s), w);
    p.bodyRot += -F * 0.08 * w;
    // Run through effort: bent forward, head bobbing hard, arms swinging heavily.
    p.bodyRot += -F * 0.22 * r;
    p.headRot += -F * 0.12 * Math.abs(m.s) * r;
    p.squash -= 0.03 * r;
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
    const out = 1 - m.air;
    armTo(p, 'L', F * 1.45 + 0.02 * Math.sin(m.time * 0.8), 0, out);
    armTo(p, 'R', F * 1.5 + 0.02 * Math.sin(m.time * 0.8 + 1), 0, out);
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
    const w = walking(m);
    const r = running(m);
    // Idle: heavy sighs every few seconds; now and then the back of the hand goes to the brow.
    const sigh = every(m.time, 4.2, 1.6);
    p.squash += 0.05 * sigh * i;
    p.headRot += F * 0.18 * sigh * i;
    const brow = every(m.time, 9.5, 2.4, 3);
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
    // Hands behind the back, spine like a string, always.
    behindBack(p, m.rig, F, 1 - m.air);
    const mv = clamp01(m.wb);
    // Idle: only breathing moves; the body barely stirs.
    p.bodyRot *= 0.15;
    p.headRot *= 0.2;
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
    // Run: "ah, the heels" — tiny rapid steps, elbows in, hands flapping at the shoulders.
    p.legL *= mix(1, 0.4, r);
    p.legR *= mix(1, 0.4, r);
    armTo(p, 'L', -0.4 + 0.12 * m.s, F * 1.5, r);
    armTo(p, 'R', 0.4 - 0.12 * m.s, F * 1.5, r);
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
    // Idle: a living-statue mannequin — frozen, one part twitches every couple of seconds.
    const beat = Math.floor(m.time / 2.3);
    const part = Math.floor(hash(beat) * 4);
    const tw = bump(m.time % 2.3, 0, 0.5) > 0 ? Math.sign(hash(beat + 7) - 0.5) * 0.3 : 0;
    const frozen = ['armL', 'armR', 'headRot', 'bodyRot'] as const;
    arms(p, -0.35, 0.35, i);
    p.headRot = mix(p.headRot, 0, i);
    p.bodyRot = mix(p.bodyRot, 0, i);
    p.squash = mix(p.squash, 1, i);
    const key = frozen[part]!;
    p[key] += tw * (key === 'bodyRot' ? 0.3 : 1) * i;
    // Walk: cartoon tiptoe — a leg rises high, hangs, and sets down softly.
    const tip = Math.sign(m.s) * Math.pow(Math.abs(m.s), 0.5);
    p.legL = mix(p.legL, F * 0.45 * Math.max(0, tip), w);
    p.legR = mix(p.legR, F * 0.45 * Math.max(0, -tip), w);
    p.bodyY = mix(p.bodyY, 0.05 * Math.abs(m.s), w);
    armTo(p, 'L', F * 0.5 + 0.2 * tip, 0, w);
    armTo(p, 'R', F * 0.55 - 0.2 * tip, 0, w);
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
    p.bodyY = mix(p.bodyY, 0.08 + 0.01 * Math.sin(m.phase * 2), r);
  },
};

/** Неспешный — lives in slow motion. */
const slowmo: MotionStyle = {
  walkStep: 0.62,
  runStep: 0.5,
  apply(p, m) {
    const F = m.F;
    const i = still(m);
    const r = running(m);
    // Idle: underwater — every part drifts, each lagging behind the previous one.
    const t = m.time * 0.55;
    arms(p, -0.14 + 0.12 * Math.sin(t), 0.14 + 0.12 * Math.sin(t - 0.8), i);
    p.headRot = mix(p.headRot, 0.08 * Math.sin(t - 1.4), i);
    p.bodyRot = mix(p.bodyRot, 0.05 * Math.sin(t - 0.4), i);
    p.tail = mix(p.tail, 0.25 * Math.sin(t - 2), i);
    // Walk: long strides with inertia; arms and head follow late.
    const lag = Math.sin(m.phase - 0.9);
    p.legL *= 1 + 0.4 * clamp01(m.wb);
    p.legR *= 1 + 0.4 * clamp01(m.wb);
    p.headRot += 0.05 * lag * clamp01(m.wb);
    // Run: heroic slow motion — huge strides, sweeping arms, all at a third of the speed.
    p.legL = mix(p.legL, F * 0.8 * m.s, r);
    p.legR = mix(p.legR, -F * 0.8 * m.s, r);
    arms(p, -F * 1.1 * m.s - 0.2, F * 1.1 * m.s + 0.2, r);
    p.bodyRot = mix(p.bodyRot, -F * 0.2 + 0.05 * lag, r);
    p.bodyY = mix(p.bodyY, 0.07 * Math.abs(m.s), r);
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
    // Run: a creepy spider — bent double, arms reaching down and stepping like extra legs.
    const hitch = hash(Math.floor(m.time * 3)) > 0.8 ? 0 : 1; // micro-freezes
    const ph = m.phase * hitch + (1 - hitch) * Math.floor(m.phase);
    const s2 = Math.sin(ph);
    p.bodyRot = mix(p.bodyRot, -F * 1.0, r);
    arms(p, F * 1.0 + 0.55 * s2, F * 1.0 - 0.55 * s2, r);
    p.legL = mix(p.legL, -1.2 + 0.3 * Math.sin(ph), r);
    p.legLBend = mix(p.legLBend, 1.55, r);
    p.legR = mix(p.legR, 1.2 + 0.3 * Math.sin(ph + PI), r);
    p.legRBend = mix(p.legRBend, -1.55, r);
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
    // Walk and run: a waltz — ONE-two-three, the first beat of each bar rises and turns.
    const beat = Math.floor(m.phase / PI) % 3;
    const acc = beat === 0 ? 1 : 0.25;
    p.bodyY = mix(p.bodyY, Math.abs(m.s) * 0.07 * acc, mv);
    p.bodyRot = mix(p.bodyRot, 0.12 * Math.sin(m.phase / 3), mv);
    p.headRot = mix(p.headRot, -0.1 * Math.sin(m.phase / 3), mv);
    arms(p, -0.35 - 0.12 * Math.sin(m.phase / 3), 0.35 - 0.12 * Math.sin(m.phase / 3), mv);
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
    // Walk: bouncy, and every couple of seconds a hand shoots out — "oh, look!"
    const point = every(m.time, 2.2, 0.7);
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
    const w = walking(m);
    const r = running(m);
    // Hunched: the spine bends forward, the head juts out.
    p.bodyRot += -F * 0.18;
    // Idle: hands behind the back, shaking the head in quiet disapproval now and then.
    const shake = every(m.time, 6, 1.6) * Math.sin(m.time * 9);
    behindBack(p, m.rig, F, i);
    p.headRot = mix(p.headRot, F * 0.14 + 0.07 * shake, i);
    // Walk: leaning on an invisible cane that plants with every step.
    const len = m.rig.armR.length;
    const cane = { x: m.rig.armR.x + F * (0.42 + 0.1 * Math.sin(m.phase)) * len, y: m.rig.armR.y - 0.78 * len };
    reach(p, m.rig, 'R', cane, F, w, { hint: { x: -F * 0.5, y: -1 } });
    behindBack(p, m.rig, F, w, 'L');
    p.bodyRot += -F * 0.08 * w;
    p.headRot = mix(p.headRot, F * 0.12, w);
    p.legL *= mix(1, 0.6, w);
    p.legR *= mix(1, 0.6, w);
    // Run: an old man's jog — elbows tucked, tiny shuffling steps, barely faster than walking.
    armTo(p, 'L', F * 0.35 + 0.15 * m.s, F * 0.9, r);
    armTo(p, 'R', F * 0.35 - 0.15 * m.s, F * 0.9, r);
    p.legL *= mix(1, 0.35, r);
    p.legR *= mix(1, 0.35, r);
    p.bodyY = mix(p.bodyY, 0.015 * Math.abs(m.s), r);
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
};
