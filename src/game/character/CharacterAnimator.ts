import type { AnimationProfile, EmoteId, FrameState } from '../../types/character';
import type { MotionState } from '../../types/player';
import { Spring } from '../../ui/motion/spring';
import { bodySpring, softSpring } from '../../ui/motion/tokens';
import { clamp } from '../../utils/timing';

/** Joint angles (radians, z-rotation in the billboard plane) and body offsets for one frame. */
export interface Pose {
  bodyY: number;
  bodyRot: number;
  squash: number;
  headRot: number;
  headY: number;
  armL: number;
  armR: number;
  legL: number;
  legR: number;
  tail: number;
  /** Multiplier on the facing scale, used by the spin emote. */
  spin: number;
  frameState: FrameState;
}

export interface MotionInput {
  /** Horizontal speed, m/s. */
  speed: number;
  /** Speed of a plain walk at this temperament — normalises the gait. */
  walkSpeed: number;
  motion: MotionState;
  grounded: boolean;
  /** Screen-space facing: +1 right, -1 left. */
  facing: 1 | -1;
}

const EMOTE_SECONDS: Record<EmoteId, number> = {
  wave: 1.6,
  hop: 0.7,
  nod: 1,
  shiver: 1,
  wiggle: 1.4,
  stretch: 1.8,
  shrug: 1.2,
  spin: 0.9,
};

const TAU = Math.PI * 2;
/** Base step frequency (steps/s) for a walk at profile.stepRate = 1. */
const BASE_STEP_HZ = 1.7;

/**
 * Procedural animation driven entirely by an AnimationProfile: idle breathing, walk/run gait,
 * jump, soft stop inertia and emotes. No keyframes, no per-character code — a temperament is
 * just a different set of numbers.
 */
export class CharacterAnimator {
  private idleT = Math.random() * 10;
  private phase = 0;
  private walkBlend = new Spring(0, softSpring);
  private lean: Spring;
  private squash = new Spring(1, bodySpring);
  private air = new Spring(0, softSpring);
  private wasGrounded = true;
  private emote: { id: EmoteId; t: number } | null = null;
  private frameClock = 0;

  constructor(private profile: AnimationProfile) {
    this.lean = new Spring(0, this.leanToken());
  }

  setProfile(profile: AnimationProfile): void {
    this.profile = profile;
    this.lean.setToken(this.leanToken());
  }

  /** Higher inertia = softer damping = the body keeps swaying a little after a stop. */
  private leanToken() {
    return { stiffness: softSpring.stiffness, damping: softSpring.damping - 8 * this.profile.inertia };
  }

  playEmote(id: EmoteId): void {
    this.emote = { id, t: 0 };
  }

  get currentEmote(): EmoteId | null {
    return this.emote?.id ?? null;
  }

  get frameTime(): number {
    return this.frameClock;
  }

  step(dt: number, input: MotionInput): Pose {
    const p = this.profile;
    const A = p.amplitude;
    this.frameClock += dt;
    this.idleT += dt * p.idleSpeed;

    const moving = input.speed > 0.05;
    const gait = clamp(input.speed / Math.max(0.1, input.walkSpeed), 0, 2);
    this.walkBlend.target = moving ? Math.min(1, gait) : 0;
    const wb = clamp(this.walkBlend.update(dt), 0, 1.2);
    this.phase += dt * TAU * BASE_STEP_HZ * p.stepRate * Math.max(0.35, gait) * (moving ? 1 : 0.5 * wb);

    this.lean.target = moving ? input.facing * -p.lean * Math.min(1, gait) : 0;
    const lean = this.lean.update(dt);

    // Landing squash: a nudge on the squash spring, which then settles softly.
    if (input.grounded && !this.wasGrounded) this.squash.impulse(-1.6 * A);
    this.wasGrounded = input.grounded;
    this.air.target = input.grounded ? 0 : 1;
    const air = this.air.update(dt);

    const breathe = Math.sin(this.idleT * 2.2);
    this.squash.target = 1 + 0.012 * A * breathe * (1 - wb);
    const squash = this.squash.update(dt);

    const s = Math.sin(this.phase);
    const stride = 0.5 * A * wb * (input.motion === 'run' ? 1.25 : 1);
    const swing = p.armSwing * wb * (input.motion === 'run' ? 1.3 : 1);
    const idleSway = Math.sin(this.idleT * 0.9) * p.bodySway * 0.45 * A * (1 - wb);

    const jitter = p.jitter * 0.035 * (Math.sin(this.idleT * 23.1) * 0.6 + Math.sin(this.idleT * 37.7) * 0.4);

    const pose: Pose = {
      bodyY: Math.abs(s) * p.bounce * wb,
      bodyRot: lean + s * p.bodySway * 0.5 * wb + idleSway + jitter * 0.5,
      squash,
      headRot: Math.sin(this.idleT * 1.3) * p.headMotion * 0.6 * A - s * p.headMotion * 0.4 * wb + jitter,
      headY: Math.sin(this.idleT * 2.2 + 0.6) * 0.006 * A,
      armL: -p.armSpread - s * swing + Math.sin(this.idleT * 1.7) * 0.03 * A + jitter - air * 0.55,
      armR: p.armSpread + s * swing - Math.sin(this.idleT * 1.7 + 1) * 0.03 * A - jitter + air * 0.55,
      legL: s * stride - air * 0.18,
      legR: -s * stride + air * 0.18,
      tail: Math.sin(this.idleT * 1.6) * 0.12 * A + s * 0.15 * wb,
      spin: 1,
      frameState: !input.grounded ? 'jump' : moving ? (input.motion === 'run' ? 'run' : 'walk') : 'idle',
    };

    this.applyEmote(dt, pose);
    this.maybeIdleEmote(dt, moving);
    return pose;
  }

  private maybeIdleEmote(dt: number, moving: boolean): void {
    const p = this.profile;
    if (moving || this.emote || !p.emotes.length) return;
    if (Math.random() < p.idleEmoteChance * dt) this.playEmote(p.emotes[Math.floor(Math.random() * p.emotes.length)]!);
  }

  private applyEmote(dt: number, pose: Pose): void {
    if (!this.emote) return;
    const e = this.emote;
    e.t += dt;
    const T = EMOTE_SECONDS[e.id];
    if (e.t >= T) {
      this.emote = null;
      return;
    }
    const k = Math.sin((Math.PI * e.t) / T); // 0 → 1 → 0 envelope: emotes ease in and out
    const A = this.profile.amplitude;
    switch (e.id) {
      case 'wave':
        pose.armR = pose.armR * (1 - k) + k * (2.5 + Math.sin(e.t * 13) * 0.3);
        break;
      case 'hop':
        pose.bodyY += 0.22 * k * Math.min(1.3, A);
        pose.legL -= 0.2 * k;
        pose.legR += 0.2 * k;
        break;
      case 'nod':
        pose.headY -= 0.025 * Math.max(0, Math.sin(e.t * 11)) * k;
        pose.headRot += 0.08 * Math.sin(e.t * 11) * k;
        break;
      case 'shiver':
        pose.bodyRot += Math.sin(e.t * 45) * 0.035 * k;
        pose.armL += Math.sin(e.t * 50) * 0.08 * k;
        pose.armR -= Math.sin(e.t * 47) * 0.08 * k;
        break;
      case 'wiggle':
        pose.bodyRot += Math.sin(e.t * 8) * 0.14 * k;
        pose.headRot -= Math.sin(e.t * 8) * 0.12 * k;
        pose.tail += Math.sin(e.t * 12) * 0.4 * k;
        break;
      case 'stretch':
        pose.armL = pose.armL * (1 - k) - 2.9 * k;
        pose.armR = pose.armR * (1 - k) + 2.9 * k;
        pose.squash += 0.07 * k;
        break;
      case 'shrug':
        pose.armL -= 0.5 * k;
        pose.armR += 0.5 * k;
        pose.headY -= 0.03 * k;
        pose.headRot += 0.1 * k;
        break;
      case 'spin':
        pose.spin = Math.cos((TAU * e.t) / T);
        break;
    }
  }
}
