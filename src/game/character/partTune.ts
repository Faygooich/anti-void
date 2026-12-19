import type { BodyTune, MotionPart, PartTune, TunePart } from '../../types/character';
import { TUNE_PARTS } from '../../types/character';
import type { Pose } from './CharacterAnimator';

/**
 * «Анимации» → «Части»: each body part's own way of moving in each state, laid over what the
 * temperament does before the emotes and the busy loops (they keep their own motion).
 *
 * In order, for every part: its own pace (the gait played again on the part's own clock), the size
 * of its motion around where it rests, a lasting lean, a lag behind the body and a tremor. The
 * numbers of the four states are mixed by how she moves, as the gait itself is, so nothing snaps
 * when she starts walking or leaves the floor.
 */

/** The part's angle the numbers act on, and the channels its own pace carries over. */
const MAIN: Record<TunePart, keyof Pose> = { head: 'headRot', torso: 'bodyRot', leftArm: 'armL', rightArm: 'armR', leftLeg: 'legL', rightLeg: 'legR', tail: 'tail', hat: 'hatRot' };
const PACE: Record<TunePart, (keyof Pose)[]> = {
  head: ['headRot', 'headY'],
  torso: ['bodyRot', 'bodyY'],
  leftArm: ['armL', 'armLBend', 'armLScale', 'armLElbow'],
  rightArm: ['armR', 'armRBend', 'armRScale', 'armRElbow'],
  leftLeg: ['legL', 'legLBend', 'legLScale'],
  rightLeg: ['legR', 'legRBend', 'legRScale'],
  tail: ['tail'],
  hat: ['hatRot', 'hatX', 'hatY'],
};
/** Which way «forward» (+ «Наклон») turns each part's angle, times the facing F (the tail: up). */
const FORWARD: Record<TunePart, number> = { head: -1, torso: -1, leftArm: 1, rightArm: 1, leftLeg: 1, rightLeg: 1, tail: 1, hat: -1 };

/** The whole lag at «Задержка» 100 %, seconds. */
export const LAG_S = 0.3;
/** The strongest tremor at «Дрожь» 100 %, radians. */
const JITTER_RAD = 0.07;
/** How slowly the place a part rests at is followed (what «Размах» scales the motion around), seconds. */
const REST_S = 0.6;
/** How fast a part's own clock comes back to the body's once its pace is ×1 again, seconds. */
const REJOIN_S = 0.8;

const DEFAULT: Required<PartTune> = { amp: 1, tilt: 0, lag: 0, jitter: 0, speed: 1 };
const KEYS = Object.keys(DEFAULT) as (keyof PartTune)[];

/** How much each state counts this frame: the ground ones sum to 1, `jump` lays the air over them. */
export interface StateWeights {
  idle: number;
  walk: number;
  run: number;
  jump: number;
}

/** A part's numbers for this frame, mixed from its four states. */
export function mixTune(tune: Partial<Record<MotionPart, PartTune>> | undefined, w: StateWeights): Required<PartTune> {
  const out = { ...DEFAULT };
  if (!tune) return out;
  for (const k of KEYS) {
    const at = (s: MotionPart) => tune[s]?.[k] ?? DEFAULT[k];
    const ground = w.idle * at('idle') + w.walk * at('walk') + w.run * at('run');
    out[k] = ground + (at('jump') - ground) * w.jump;
  }
  return out;
}

/** Whether a temperament tunes any part at all (the work is skipped for the rest). */
export function hasBodyTune(t: BodyTune | undefined): t is BodyTune {
  if (!t) return false;
  return TUNE_PARTS.some((p) => {
    const states = t[p];
    return !!states && Object.values(states).some((x) => !!x && KEYS.some((k) => x[k] !== undefined && x[k] !== DEFAULT[k]));
  });
}

/** The body's clocks this frame and how far they went. */
export interface Clocks {
  phase: number;
  idleT: number;
  frame: number;
}

const ease = (dt: number, s: number) => 1 - Math.exp(-dt / Math.max(1e-4, s));

export class PartTuner {
  private clocks = new Map<TunePart, Clocks>();
  private rest = new Map<TunePart, number>();
  private lagged = new Map<TunePart, number>();
  /** The head as it was, late, for the headwear's own lag. */
  private headLate: number | null = null;
  private t = 0;

  /** Forget where everything was (a new temperament, a jump in time). */
  reset(): void {
    this.clocks.clear();
    this.rest.clear();
    this.lagged.clear();
    this.headLate = null;
  }

  /**
   * Tunes `pose` in place. `main` is where the body's clocks are now and `step` how far they went this
   * frame; `poseAt` plays the gait again on other clocks (for a part with its own pace).
   */
  apply(pose: Pose, dt: number, tune: BodyTune, w: StateWeights, F: number, main: Clocks, step: Clocks, poseAt: (c: Clocks) => Pose): void {
    this.t += dt;
    const shared = new Map<string, Pose>();
    for (const part of TUNE_PARTS) {
      const k = mixTune(tune[part], w);
      const ch = MAIN[part];

      // Its own pace: a clock of its own, which comes back to the body's when the pace is ×1 again.
      let c = this.clocks.get(part);
      if (Math.abs(k.speed - 1) > 1e-3 || c) {
        if (!c) this.clocks.set(part, (c = { ...main }));
        if (Math.abs(k.speed - 1) > 1e-3) {
          c.phase += step.phase * k.speed;
          c.idleT += step.idleT * k.speed;
          c.frame += step.frame * k.speed;
        } else {
          const e = ease(dt, REJOIN_S);
          c.phase += step.phase;
          c.idleT += step.idleT;
          c.frame += step.frame;
          c.phase += (main.phase - c.phase) * e;
          c.idleT += (main.idleT - c.idleT) * e;
          c.frame += (main.frame - c.frame) * e;
          if (Math.abs(c.phase - main.phase) < 1e-3 && Math.abs(c.idleT - main.idleT) < 1e-3) this.clocks.delete(part);
        }
        if (part !== 'hat') {
          const key = `${c.phase.toFixed(4)}|${c.idleT.toFixed(4)}`;
          let alt = shared.get(key);
          if (!alt) shared.set(key, (alt = poseAt(c)));
          for (const x of PACE[part]) (pose[x] as number) = alt[x] as number;
        }
      }

      if (part === 'hat') {
        this.tuneHat(pose, dt, k, F);
        continue;
      }
      let v = pose[ch] as number;
      // «Размах»: the motion around where the part rests (followed slowly, so it moves with the state).
      const r0 = this.rest.get(part);
      const rest = r0 === undefined ? v : r0 + (v - r0) * ease(dt, REST_S);
      this.rest.set(part, rest);
      v = rest + (v - rest) * k.amp;
      if (part === 'torso') pose.bodyY *= k.amp;
      if (part === 'head') pose.headY *= k.amp;
      // «Наклон».
      v += FORWARD[part] * (part === 'tail' ? 1 : F) * k.tilt;
      // «Задержка»: it follows where it should be, late.
      const l0 = this.lagged.get(part);
      const late = l0 === undefined || k.lag < 0.01 ? v : l0 + (v - l0) * ease(dt, k.lag * LAG_S);
      this.lagged.set(part, late);
      v = late;
      // «Дрожь».
      if (k.jitter > 0) v += k.jitter * JITTER_RAD * this.noise(part);
      (pose[ch] as number) = v;
    }
  }

  /** The headwear sits on the head: its numbers act on how it moves against the head. */
  private tuneHat(pose: Pose, dt: number, k: Required<PartTune>, F: number): void {
    const head = pose.headRot;
    const r0 = this.rest.get('head');
    const late0 = this.headLate ?? head;
    const late = k.lag < 0.01 ? head : late0 + (head - late0) * ease(dt, k.lag * LAG_S);
    this.headLate = late;
    let v = pose.hatRot;
    // More (or less) of the head's own sway than the head itself has.
    if (r0 !== undefined) v += (k.amp - 1) * (head - r0);
    v += FORWARD.hat * F * k.tilt;
    // Late: it turns back by what the head turned since.
    v += late - head;
    if (k.jitter > 0) v += k.jitter * JITTER_RAD * this.noise('hat');
    pose.hatRot = v;
  }

  private noise(part: TunePart): number {
    const s = TUNE_PARTS.indexOf(part) * 1.37;
    return Math.sin(this.t * 23.1 + s) * 0.6 + Math.sin(this.t * 37.7 + s * 1.7) * 0.4;
  }
}
