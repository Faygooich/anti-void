import type { Activity, AnimationProfile, EmoteId, FrameState } from '../../types/character';
import type { MotionState } from '../../types/player';
import { Spring } from '../../ui/motion/spring';
import { bodySpring, softSpring } from '../../ui/motion/tokens';
import { clamp } from '../../utils/timing';
import { activityClip } from './activity';
import { applyCarry } from './carry';
import { mix, smooth, TAU } from './animMath';
import { GAME_EMOTES, type EmoteTable } from './emoteTable';
import { GAME_STYLES, type StyleTable } from './styleTable';
import { DEFAULT_RIG, type Rig } from './rig';
import { mirrorPose, mirrorRig } from './mirror';
import { activitySource, builtinProfile, hasParts, motionParts } from '../../model/profileParts';
import { hasBodyTune, PartTuner, type Clocks } from './partTune';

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
  /** How much each limb curls along its length (rubber-hose arc), radians; 0 = straight. */
  armLBend: number;
  armRBend: number;
  legLBend: number;
  legRBend: number;
  /** Limb length factors: < 1 foreshortens a limb pointing toward the viewer. */
  armLScale: number;
  armRScale: number;
  /** How much of an arm's bend gathers into a rounded elbow, 0..1 (rig.ts arcPoint); 0 = the even arc. */
  armLElbow: number;
  armRElbow: number;
  legLScale: number;
  legRScale: number;
  /**
   * Spin of a leg's image around its own centre, radians: π turns it end for end in place (lotus:
   * the foot by the hip, the knee outside), values in between show it turning over.
   */
  legLTurn: number;
  legRTurn: number;
  /** Sideways shift of the hips from their rest place (lotus: the legs cross under the body). */
  legLX: number;
  legRX: number;
  /** Arm draw order: -1 behind the torso, 0 the part's own layer, 1 over the head. */
  armLLayer: number;
  armRLayer: number;
  /** Leg draw order: 0 the part's own layer, 1 over the torso (lotus: the crossed legs lie in front of the body). */
  legLLayer: number;
  legRLayer: number;
  tail: number;
  /** Multiplier on the facing scale, used by the spin emote. */
  spin: number;
  /** Tilt of the whole figure (lying down, fainting, somersaults), radians. */
  figureRot: number;
  /** Height above the feet the figure tilts around, metres. */
  figurePivot: number;
  /** Extra vertical offset of the whole figure; negative sinks it below the floor. */
  figureY: number;
  /** 1 = legs stay upright when the torso tilts (standing on the floor); 0 = they follow it (floating). */
  plantLegs: number;
  /** Size of the whole figure around the point `figurePivot` above the feet (1 = itself). */
  figureScale: number;
  /** Headwear moved off its place on the head, in the head's own space: shift (x toward the face when F = +1, y up, character units), tilt around its pivot and size. */
  hatX: number;
  hatY: number;
  hatRot: number;
  hatScale: number;
  /** Headwear draw order: 0 its own layer, -1 behind the head (blown off the back of it). Stepped, never blended. */
  hatLayer: number;
  frameState: FrameState;
}

/** Little effects an emote can spawn over the Матия (digits, sparkles, ripples). */
export type CharacterFxEvent = { kind: 'glyph'; text: string } | { kind: 'ring' } | { kind: 'popper' };

export interface MotionInput {
  /** Horizontal speed, m/s. */
  speed: number;
  /** Speed of a plain walk at this temperament — normalises the gait. */
  walkSpeed: number;
  motion: MotionState;
  grounded: boolean;
  /** Screen-space facing: +1 right, -1 left. */
  facing: 1 | -1;
  /** Sat by a rule onto a seat: its height above the floor under the feet, metres (sitDown rests the hips on it). */
  seat?: number;
}

/** What a motion style sees each frame. */
/** Seconds MotionCtx.emote takes to fall back to 0 after an emote. */
const EMOTE_LINGER = 0.8;

export interface MotionCtx {
  /** Idle clock, scaled by the profile's idle speed. */
  t: number;
  /** Real seconds since the animator started. */
  time: number;
  /** Gait phase; one step is π. */
  phase: number;
  s: number;
  /** 0 standing … 1 walking. */
  wb: number;
  /** 0 walking … 1 running. */
  run: number;
  /** `run` let go slowly: it rises with it but falls over RUN_LINGER seconds (a gust dying down). */
  runLinger: number;
  /** 0 → 1 over a second after the Матия stops and stays on the floor (sitting down, settling in). */
  settle: number;
  moving: boolean;
  air: number;
  /** Seconds since the feet left the floor; after landing it keeps the length of that flight. */
  airT?: number;
  /** Seconds since the last landing (0 while in the air, large before the first jump). */
  landT?: number;
  A: number;
  /** +1 when the artwork faces +x in the billboard plane: multiply "forward" angles by this. */
  F: number;
  rig: Rig;
  /**
   * How much an emote or a busy loop plays over the style (0..1): its weight last frame, let go
   * slowly once it ends, so a style's own idle move that stepped aside for it comes back unhurried.
   */
  emote?: number;
}

/**
 * A layer over the finished pose (after the gait, the style and the emote): the home screen's Матия
 * looks at the cursor, flinches from a poke or gets squeezed this way. `F` as in MotionCtx.
 */
export type PoseOverlay = (pose: Pose, dt: number, ctx: { F: number; rig: Rig }) => void;

export interface MotionStyle {
  /** Step frequency multipliers for walking and running. */
  walkStep?: number;
  runStep?: number;
  apply(pose: Pose, m: MotionCtx): void;
}

export interface EmoteCtx {
  /** Seconds since the emote started. */
  t: number;
  /** Envelope 0..1: eases in, holds, eases out (or fades when a loop is interrupted). */
  k: number;
  A: number;
  F: number;
  rig: Rig;
  /** True exactly once, on the frame `t` crosses `time`. */
  at(time: number): boolean;
  fx(ev: CharacterFxEvent): void;
  /** Activity loops with an `outro` only: seconds into their own way out (undefined while they play). */
  out?: number;
  /** Sat by a rule: the seat's height above the floor, metres (see MotionInput.seat). */
  seat?: number;
}

export interface EmoteDef {
  seconds: number;
  /** Plays until the Матия moves or another emote starts. */
  loop?: boolean;
  /** Stops (softly) as soon as the Матия moves. Loops always do. */
  still?: boolean;
  /** Classic sine envelope (the first five temperaments' emotes). */
  sine?: boolean;
  /** Ease in/out time, seconds. */
  ease?: number;
  /**
   * Activity loops only: seconds of a way out of their own. When the activity ends (or the Матия
   * walks off) the loop keeps its full weight and plays `e.out` 0 → outro, which must end on the
   * style's rest pose — then it is gone. For hands that live behind the back: a plain fade would
   * pull them back through the torso.
   */
  outro?: number;
  apply(pose: Pose, e: EmoteCtx): void;
}

/**
 * Held clocks for the animation studio: the idle clock, the gait phase or an emote's time stay
 * where they are put, so a scrubbed timeline shows exactly that moment. `full` shows the emote at
 * full strength, without its ease in and out.
 */
export interface AnimPin {
  idleT?: number;
  phase?: number;
  emote?: { id: EmoteId; t: number; full: boolean };
}

/** An emote's envelope at time `t`: eases in, holds, eases out (0 → 1 → 0). */
export function emoteEnvelope(def: EmoteDef, t: number): number {
  const T = def.seconds;
  const ease = def.ease ?? 0.3;
  if (def.sine) return Math.sin((Math.PI * Math.min(t, T)) / T); // the classic emotes ease in and out
  if (def.loop) return smooth(t / ease);
  return smooth(Math.min(t / ease, (T - t) / ease));
}

/** Fade-out of an interrupted emote, seconds. */
const EMOTE_FADE = 0.35;
/** The arm takes a thing up (or lets it go) over this long, seconds. */
const HOLD_BLEND_S = 0.3;

/** An activity's loop fades out this long after it ends (or another one takes its place). */
const ACTIVITY_EXIT = 0.45;
/** Walking off (or a jump) puts the activity away this fast… */
const ACTIVITY_AWAY = 0.25;
/** …and it starts again from its beginning once `settle` is past this, a moment after stopping. */
const ACTIVITY_BACK = 0.25;
/** Fade-in of a busy loop carried over from another temperament's stance, s: its own way in starts from that stance. */
const CARRY_EASE = 0.55;

/** One activity loop being played: the current one, or one fading out behind it. */
interface ActivityRun {
  kind: Activity;
  /** The temperament it was picked for: a new one starts its own loop and lets this one go. */
  profileId: string;
  def: EmoteDef;
  t: number;
  prevT: number;
  /** Weight 0..1, eased (smooth) when used. */
  w: number;
  leaving: boolean;
  /** Seconds into its own way out (EmoteDef.outro), or null. */
  outT: number | null;
}
/** Seconds `runLinger` takes to fall from 1 to 0 after running stops. */
const RUN_LINGER = 0.6;
/** Seconds to settle in after stopping, and to get up again on moving off (see MotionCtx.settle). */
const SETTLE_IN = 1.1;
const SETTLE_OUT = 0.3;
/** Base step frequency (steps/s) for a walk at profile.stepRate = 1. */
const BASE_STEP_HZ = 1.7;

/** What every part's gait shares in one frame (see CharacterAnimator.gaitPose). */
interface GaitFrame {
  s: number;
  c: number;
  wb: number;
  run: number;
  air: number;
  lean: number;
  squash: number;
  moving: boolean;
  F: number;
  frameState: FrameState;
}

/** Pose channels that step rather than blend: the heaviest pose decides them. */
const STEPPED = new Set<keyof Pose>(['armLLayer', 'armRLayer', 'legLLayer', 'legRLayer', 'hatLayer', 'frameState']);

/** Where an arm goes round the body between parts drawn in different layers: out to its side, radians. */
const ARM_ROUTE = 0.8;
/** How far out the arm must be before its layer flips (of the way to ARM_ROUTE). */
const ROUTE_FLIP = 0.9;

/** An arm going round the body while what it does changes layer (see CharacterAnimator.routeArm). */
interface ArmRoute {
  /** How far out each arm is, 0..1. */
  spring: { L: Spring; R: Spring };
  /** The layer each arm is drawn in meanwhile: it flips only once the arm is out. */
  layer: { L: number | null; R: number | null };
}
const newRoute = (): ArmRoute => ({ spring: { L: new Spring(0, softSpring), R: new Spring(0, softSpring) }, layer: { L: null, R: null } });

/** The layer most of the mixed parts keep an arm in, and how far the change toward it has got (0..1). */
function armLayerVote(poses: Pose[], weights: number[], layer: 'armLLayer' | 'armRLayer'): { top: number; k: number; split: boolean } {
  const byLayer = new Map<number, number>();
  for (let i = 0; i < poses.length; i++) byLayer.set(poses[i]![layer], (byLayer.get(poses[i]![layer]) ?? 0) + weights[i]!);
  const [top, w] = [...byLayer].sort((a, b) => b[1] - a[1])[0]!;
  return { top, k: smooth(Math.min(1, 2 * (1 - w))), split: byLayer.size > 1 };
}

/** Arm channels a busy loop carried over from another stance sets outright; the rest it adds to. */
const ARM_CHANNELS = new Set<keyof Pose>(['armL', 'armR', 'armLBend', 'armRBend', 'armLScale', 'armRScale', 'armLElbow', 'armRElbow']);

/**
 * Puts a busy loop played on another temperament's stance (`busy`, over `stance`) onto `pose` at
 * weight `k`: the arms go where the loop has them, everything else (a bow over the book, a tapping
 * foot) is added as the loop moved it from that stance.
 */
function carryOver(pose: Pose, stance: Pose, busy: Pose, k: number): void {
  for (const key of Object.keys(pose) as (keyof Pose)[]) {
    if (key === 'armLLayer' || key === 'armRLayer') {
      if (k > 0.5) (pose[key] as number) = busy[key];
      continue;
    }
    if (STEPPED.has(key)) continue;
    if (ARM_CHANNELS.has(key)) (pose[key] as number) = mix(pose[key] as number, busy[key] as number, k);
    else (pose[key] as number) += ((busy[key] as number) - (stance[key] as number)) * k;
  }
}

/** Adds to `pose` what `up` (in the air) does past `down` (the same part on the floor). */
function addJump(pose: Pose, up: Pose, down: Pose, air: number): void {
  for (const key of Object.keys(pose) as (keyof Pose)[]) {
    if (STEPPED.has(key)) {
      if (air > 0.5 && key !== 'frameState' && up[key] !== down[key]) (pose[key] as unknown) = up[key];
      continue;
    }
    (pose[key] as number) += (up[key] as number) - (down[key] as number);
  }
}

/** A weighted mix of poses (weights add up to 1); the first is reused for the result. */
function blendPoses(poses: Pose[], weights: number[]): Pose {
  let top = 0;
  for (let i = 1; i < weights.length; i++) if (weights[i]! > weights[top]!) top = i;
  const out = { ...poses[0]! };
  for (const key of Object.keys(out) as (keyof Pose)[]) {
    if (STEPPED.has(key)) {
      (out[key] as unknown) = poses[top]![key];
      continue;
    }
    let v = 0;
    for (let i = 0; i < poses.length; i++) v += (poses[i]![key] as number) * weights[i]!;
    (out[key] as number) = v;
  }
  return out;
}

/**
 * Procedural animation driven by an AnimationProfile: idle breathing, walk/run gait, jump, soft
 * stop inertia and emotes. The numbers give every temperament its "volume"; an optional motion
 * style (see motionStyles.ts) gives it a manner of its own.
 */
export class CharacterAnimator {
  private idleT = Math.random() * 10;
  private phase = 0;
  private walkBlend = new Spring(0, softSpring);
  private runBlend = new Spring(0, softSpring);
  private lean: Spring;
  private squash = new Spring(1, bodySpring);
  private air = new Spring(0, softSpring);
  private wasGrounded = true;
  private airT = 0;
  private landT = 99;
  private settle = 0;
  private runLinger = 0;
  private emote: { id: EmoteId; t: number; prevT: number; fade: number | null; solo?: boolean } | null = null;
  /** A loop held under a short emote played over it (see playEmote). */
  private under: { id: EmoteId; t: number; prevT: number } | null = null;
  private activityKind: Activity | null = null;
  private activityRuns: ActivityRun[] = [];
  private frameClock = 0;
  /** «Анимации» → «Части» (see partTune.ts). */
  private tuner = new PartTuner();
  private forward = 1;
  private rig: Rig = DEFAULT_RIG;
  private emotes: EmoteTable = GAME_EMOTES;
  private styles: StyleTable = GAME_STYLES;
  private pin: AnimPin | null = null;
  private lastPose: Pose | null = null;
  private overlay: PoseOverlay | null = null;
  private holding = false;
  /** How far the arm is into its holding pose, 0..1 (eased). */
  private holdK = 0;
  /** The current emote's envelope after the last step (0 when none plays). */
  emoteK = 0;
  /** `emoteK` (or the busy loop's weight) let go slowly, over EMOTE_LINGER s: what a style sees as MotionCtx.emote. */
  private emoteLinger = 0;
  /** The rule's seat under her this frame (MotionInput.seat). */
  private seat: number | undefined;
  /** Facing and rig the hands work with: mirrored for a left-handed temperament (see mirror.ts). */
  private handF = 1;
  private handRig: Rig = DEFAULT_RIG;
  /** How far each arm is going round the body between parts in different layers (see routeArms), 0..1. */
  private partsRoute = newRoute();
  /** This frame's shared gait clocks (see gaitPose). */
  private gaitFrame: GaitFrame | null = null;
  /** The same for what goes over the gait of a temperament put together from parts (emotes, busy loops, a held thing). */
  private overRoute = newRoute();
  /** Effects spawned this frame; the renderer drains them. */
  readonly fx: CharacterFxEvent[] = [];

  constructor(private profile: AnimationProfile) {
    this.lean = new Spring(0, this.leanToken());
  }

  setProfile(profile: AnimationProfile): void {
    this.profile = profile;
    this.lean.setToken(this.leanToken());
    // A new temperament doesn't keep the old one's endless loop going.
    const e = this.emote;
    if (e && !profile.emotes.includes(e.id) && !profile.idleGags?.includes(e.id)) this.stopEmote();
  }

  /** Which way the artwork looks inside the billboard: +1 = +x ("right"), -1 = -x. */
  setArtForward(sign: 1 | -1): void {
    this.forward = sign;
  }

  /** Where this Матия's shoulders, hips and head are (see rig.ts). */
  setRig(rig: Rig): void {
    this.rig = rig;
  }

  /** Higher inertia = softer damping = the body keeps swaying a little after a stop. */
  private leanToken() {
    // Swaying on after a stop is the walk's: a temperament put together from parts takes it from that one.
    const inertia = hasParts(this.profile) ? motionParts(this.profile).walk.inertia : this.profile.inertia;
    return { stiffness: softSpring.stiffness, damping: softSpring.damping - 8 * inertia };
  }

  private styleOf(p: AnimationProfile): MotionStyle | null {
    return p.style ? (this.styles[p.style] ?? null) : null;
  }

  /** Plays emotes from another table (the animation studio previews unsaved tweaks this way). */
  setEmoteTable(table: EmoteTable): void {
    this.emotes = table;
  }

  /** Plays gaits from another table (the animation studio's unsaved edits). */
  setStyleTable(table: StyleTable): void {
    this.styles = table;
  }

  /** Holds the clocks (see AnimPin); null lets them run again. */
  setPin(pin: AnimPin | null): void {
    this.pin = pin;
  }

  /** Something in the right hand (a cup, a key): the arm holds it while this is on. */
  setHolding(on: boolean): void {
    this.holding = on;
  }

  /** See PoseOverlay; null removes it. */
  setOverlay(overlay: PoseOverlay | null): void {
    this.overlay = overlay;
  }

  /** «Левша»: gestures and the held thing are on the left hand. */
  get leftHanded(): boolean {
    return !!this.profile.leftHanded;
  }

  /** The pose of the last step. */
  get pose(): Pose | null {
    return this.lastPose;
  }

  /** Where the clocks are: the idle clock, the gait phase and the current emote's time. */
  get clock(): { idleT: number; phase: number; emote: EmoteId | null; emoteT: number } {
    return { idleT: this.idleT, phase: this.phase, emote: this.emote?.id ?? null, emoteT: this.emote?.t ?? 0 };
  }

  /** `solo`: a rule's emote - it ends whatever loop was going, nothing waits under it. */
  playEmote(id: EmoteId, solo = false): void {
    const cur = this.emote;
    // The same loop again (a remote Матия hearing it once more): it goes on, not from the start.
    if (cur && cur.fade === null && cur.id === id && this.emotes[id]?.loop) {
      if (solo) cur.solo = true;
      return;
    }
    // A short emote over a held loop (a sip while sitting): the loop stays under it and goes on after.
    const curDef = cur && cur.fade === null ? this.emotes[cur.id] : undefined;
    const def = this.emotes[id];
    this.under = !solo && curDef?.loop && def && !def.loop ? { id: cur!.id, t: cur!.t, prevT: cur!.prevT } : null;
    this.emote = { id, t: 0, prevT: -1, fade: null, solo };
  }

  /** Softly ends the current emote (a loop keeps going otherwise). */
  stopEmote(): void {
    if (this.emote && this.emote.fade === null) this.emote.fade = 0;
  }

  /** The emote being shown; a fading-out one already counts as finished. */
  get currentEmote(): EmoteId | null {
    return this.emote && this.emote.fade === null ? this.emote.id : null;
  }

  /** Whether the emote being shown came from a rule (sent along, so everyone drops the loop). */
  get soloEmote(): boolean {
    return this.emote !== null && this.emote.fade === null && this.emote.solo === true;
  }

  /**
   * What the player is busy with (null = nothing): the temperament's loop for it plays until it is
   * set back to null, steps aside for walking and for emotes, and fades into the next one.
   */
  setActivity(kind: Activity | null): void {
    this.activityKind = kind;
  }

  get activity(): Activity | null {
    return this.activityKind;
  }

  /** The activity loop in front (for the lab): its clock and its weight this frame. */
  get activityClock(): { kind: Activity; t: number; k: number } | null {
    const r = this.activityRuns.find((x) => !x.leaving) ?? this.activityRuns[this.activityRuns.length - 1];
    return r ? { kind: r.kind, t: r.t, k: smooth(r.w) } : null;
  }

  get frameTime(): number {
    return this.frameClock;
  }

  step(dt: number, input: MotionInput): Pose {
    const p = this.profile;
    const F = this.forward;
    // A temperament put together from parts: each part moves in its own manner, mixed by how she moves.
    const parts = hasParts(p) ? motionParts(p) : null;
    const W = parts?.walk ?? p;
    const R = parts?.run ?? p;
    const J = parts?.jump ?? p;
    const style = this.styleOf(p);
    this.seat = input.seat;
    const was: Clocks = { phase: this.phase, idleT: this.idleT, frame: this.frameClock };
    this.frameClock += dt;
    this.idleT += dt * p.idleSpeed;
    if (this.pin?.idleT !== undefined) this.idleT = this.pin.idleT;

    const moving = input.speed > 0.05;
    this.settle = moving || !input.grounded ? Math.max(0, this.settle - dt / SETTLE_OUT) : Math.min(1, this.settle + dt / SETTLE_IN);
    const gait = clamp(input.speed / Math.max(0.1, input.walkSpeed), 0, 2);
    this.walkBlend.target = moving ? Math.min(1, gait) : 0;
    const wb = clamp(this.walkBlend.update(dt), 0, 1.2);
    this.runBlend.target = moving && input.motion === 'run' ? 1 : 0;
    const run = clamp(this.runBlend.update(dt), 0, 1);
    this.runLinger = Math.max(run, this.runLinger - dt / RUN_LINGER);
    let stepHz: number;
    if (parts) stepHz = mix(W.stepRate * (this.styleOf(W)?.walkStep ?? 1), R.stepRate * (this.styleOf(R)?.runStep ?? 1), run);
    else stepHz = p.stepRate * (style ? mix(style.walkStep ?? 1, style.runStep ?? 1, run) : 1);
    this.phase += dt * TAU * BASE_STEP_HZ * stepHz * Math.max(0.35, gait) * (moving ? 1 : 0.5 * wb);
    if (this.pin?.phase !== undefined) this.phase = this.pin.phase;

    // Forward lean: the top of the torso tilts toward where the artwork looks.
    this.lean.target = moving ? -F * mix(W.lean, R.lean, run) * Math.min(1, gait) : 0;
    const lean = this.lean.update(dt);

    // Landing squash: a nudge on the squash spring, which then settles softly.
    if (input.grounded && !this.wasGrounded) this.squash.impulse(-1.6 * J.amplitude);
    if (input.grounded) {
      this.landT = this.wasGrounded ? this.landT + dt : 0;
    } else {
      this.airT = this.wasGrounded ? 0 : this.airT + dt;
      this.landT = 0;
    }
    this.wasGrounded = input.grounded;
    this.air.target = input.grounded ? 0 : 1;
    const air = this.air.update(dt);

    const breathe = Math.sin(this.idleT * 2.2);
    this.squash.target = 1 + 0.012 * p.amplitude * breathe * (1 - wb);
    const squash = this.squash.update(dt);

    const g: GaitFrame = (this.gaitFrame = { s: Math.sin(this.phase), c: Math.cos(this.phase), wb, run, air, lean, squash, moving, F, frameState: !input.grounded ? 'jump' : moving ? (input.motion === 'run' ? 'run' : 'walk') : 'idle' });
    const pose = this.blendGait(g, dt, true);
    const one = parts && parts.idle === W && W === R && R === J ? parts.idle : null;
    // «Анимации» → «Части»: each body part's own way of moving, over the gait (not the emotes).
    if (hasBodyTune(p.bodyTune) && !this.pin) {
      const w = smooth(clamp(wb, 0, 1));
      const r = smooth(run);
      const weights = { idle: 1 - w, walk: w * (1 - r), run: w * r, jump: air };
      const main: Clocks = { phase: this.phase, idleT: this.idleT, frame: this.frameClock };
      const step: Clocks = { phase: this.phase - was.phase, idleT: this.idleT - was.idleT, frame: this.frameClock - was.frame };
      this.tuner.apply(pose, dt, p.bodyTune, weights, F, main, step, (c) => this.gaitAt(g, c));
    }

    // What the hands do next was made for each temperament's own stance: on another part's stance
    // (hands behind the back under a loop that types in front) the arms go round as they come and go.
    const bare = parts && !one ? { ...pose } : null;
    // A left-handed one: what the hands do is played on the mirror image (see mirror.ts).
    const lefty = !!p.leftHanded;
    this.handF = lefty ? -F : F;
    this.handRig = lefty ? mirrorRig(this.rig) : this.rig;
    if (lefty) mirrorPose(pose);
    const under = this.advanceUnder(dt, moving);
    if (under) under.def.apply(pose, under.ctx);
    const emote = this.advanceEmote(dt, moving || !input.grounded);
    // The short one is over: the loop under it is the emote again, where it got to.
    if (!this.emote && this.under) {
      this.emote = { ...this.under, fade: null };
      this.under = null;
    }
    // The activity goes under the emote, and steps aside while one plays over it.
    const busyK = this.applyActivity(dt, pose, moving || !input.grounded, emote?.k ?? 0);
    // A busy loop counts too: a style's idle move waits for it as for an emote.
    this.emoteLinger = Math.max(this.emoteLinger, busyK);
    if (emote) emote.def.apply(pose, emote.ctx);
    this.emoteK = emote?.k ?? 0;
    this.emoteLinger = Math.max(this.emoteK, this.emoteLinger - dt / EMOTE_LINGER);
    // A thing in the hand: the right arm (the left of a left-handed one) holds it in the temperament's manner, and lends it to an emote for a moment.
    this.holdK += (this.holding ? 1 : -1) * (dt / HOLD_BLEND_S);
    this.holdK = Math.min(1, Math.max(0, this.holdK));
    const holdK = smooth(this.holdK) * (1 - (emote?.k ?? 0));
    if (this.holdK > 0) applyCarry(pose, activitySource(this.profile, 'carry'), this.frameClock, this.handF, this.handRig, holdK);
    if (lefty) mirrorPose(pose);
    if (bare) {
      const k = Math.max(emote?.k ?? 0, busyK, this.holdK > 0 ? holdK : 0, under ? 1 - (emote?.k ?? 0) : 0);
      this.routeArm(this.overRoute, pose, [bare, pose], [1 - k, k], 'L', dt, false);
      this.routeArm(this.overRoute, pose, [bare, pose], [1 - k, k], 'R', dt, false);
    }
    this.overlay?.(pose, dt, { F, rig: this.rig });
    // Legs hang from the hips: a bending or swaying torso must not tilt them along with it.
    pose.legL -= pose.bodyRot * pose.plantLegs;
    pose.legR -= pose.bodyRot * pose.plantLegs;
    this.maybeIdleEmote(dt, moving);
    this.lastPose = pose;
    return pose;
  }

  /**
   * Two parts that keep an arm in different layers (hands behind the back, hands in front) would
   * flip it through the torso halfway between them. Like the emotes that put a hand behind the
   * back, the arm goes round instead: it swings out to its side (most at the middle of the change),
   * its layer flips only once it is out there, clear of the body, and then it comes back in.
   */
  private routeArm(route: ArmRoute, pose: Pose, poses: Pose[], weights: number[], side: 'L' | 'R', dt: number, follow = true): void {
    const layer = side === 'L' ? 'armLLayer' : 'armRLayer';
    const vote = armLayerVote(poses, weights, layer);
    const spring = route.spring[side];
    let cur = route.layer[side];
    // All agree: the layer is theirs (a part flips its own as it likes) - unless `follow` is off,
    // when a change that ended before the arm got out (a loop let go quickly) still waits for it.
    if (!vote.split && follow) cur = vote.top;
    cur ??= vote.top;
    spring.target = cur !== vote.top ? 1 : vote.split ? vote.k : 0;
    const out = spring.update(dt);
    if (cur !== vote.top && out > ROUTE_FLIP) cur = vote.top;
    route.layer[side] = cur;
    pose[layer] = cur;
    // Straight out to its own side: clear of the torso whatever the parts were doing with it.
    const k = smooth(out);
    if (side === 'L') {
      pose.armL = mix(pose.armL, -ARM_ROUTE, k);
      pose.armLBend = mix(pose.armLBend, 0, k);
      pose.armLScale = mix(pose.armLScale, 1, k);
      pose.armLElbow = mix(pose.armLElbow, 0, k);
    } else {
      pose.armR = mix(pose.armR, ARM_ROUTE, k);
      pose.armRBend = mix(pose.armRBend, 0, k);
      pose.armRScale = mix(pose.armRScale, 1, k);
      pose.armRElbow = mix(pose.armRElbow, 0, k);
    }
  }

  /**
   * The gait of this frame: the temperament's parts (standing, walking, running) each in its own pure
   * state, mixed by how she moves, and its jump laid over in the air. `route` = the arms go round when
   * two parts keep them in different layers (off when the gait is played again for a part's own pace).
   */
  private blendGait(g: GaitFrame, dt: number, route: boolean): Pose {
    const p = this.profile;
    const parts = hasParts(p) ? motionParts(p) : null;
    const W = parts?.walk ?? p;
    const R = parts?.run ?? p;
    const J = parts?.jump ?? p;
    const one = parts && parts.idle === W && W === R && R === J ? parts.idle : null;
    if (!parts || one) return this.gaitPose(one ?? p, one ? this.styleOf(one) : this.styleOf(p), g);
    const { wb, run, air } = g;
    // Each part plays in its own pure state (standing, walking, running) and the three are mixed
    // once, by how she moves: weighting a part already eased by its own style again would square
    // the blend and hurry it.
    // Eased once more: the springs start moving at full pace, and two parts far apart (a limp
    // walk, a butterfly-chasing run) would jerk a hand off at the first frame of the change.
    const w = smooth(clamp(wb, 0, 1));
    const r = smooth(run);
    const g0 = air > 1e-4 ? { ...g, air: 0 } : g;
    const walking = Math.max(1, wb);
    const ways: [AnimationProfile, GaitFrame, number][] = [
      [parts.idle, { ...g0, wb: 0, run: 0 }, 1 - w],
      [W, { ...g0, wb: walking, run: 0 }, w * (1 - r)],
      [R, { ...g0, wb: walking, run: 1 }, w * r],
    ];
    const used = ways.filter((x) => x[2] > 1e-6);
    const poses = used.map(([q, f]) => this.gaitPose(q, this.styleOf(q), f));
    const weights = used.map((x) => x[2]);
    const pose = blendPoses(poses, weights);
    if (route) {
      this.routeArm(this.partsRoute, pose, poses, weights, 'L', dt);
      this.routeArm(this.partsRoute, pose, poses, weights, 'R', dt);
    }
    // In the air the jumping part adds what its jump does (arms flung, legs tucked); the way she
    // holds herself stays the walk's or the run's, so taking off doesn't snap the body upright.
    if (air > 1e-4) addJump(pose, this.gaitPose(J, this.styleOf(J), g), this.gaitPose(J, this.styleOf(J), g0), air);
    return pose;
  }

  /** The gait again on other clocks: a part with its own pace takes its channels from it. */
  private gaitAt(g: GaitFrame, c: Clocks): Pose {
    const keep = { phase: this.phase, idleT: this.idleT, frame: this.frameClock };
    this.phase = c.phase;
    this.idleT = c.idleT;
    this.frameClock = c.frame;
    const pose = this.blendGait({ ...g, s: Math.sin(c.phase), c: Math.cos(c.phase) }, 0, false);
    this.phase = keep.phase;
    this.idleT = keep.idleT;
    this.frameClock = keep.frame;
    return pose;
  }

  /** The numeric gait of one temperament (or one part of one), with its motion style over it. */
  private gaitPose(p: AnimationProfile, style: MotionStyle | null, g: GaitFrame): Pose {
    const A = p.amplitude;
    const { s, c, wb, run, air, F } = g;
    const stride = 0.5 * A * wb * (1 + 0.25 * run);
    const swing = p.armSwing * wb * (1 + 0.3 * run);
    const idleSway = Math.sin(this.idleT * 0.9) * p.bodySway * 0.45 * A * (1 - wb);

    const jitter = p.jitter * 0.035 * (Math.sin(this.idleT * 23.1) * 0.6 + Math.sin(this.idleT * 37.7) * 0.4);

    // Limbs stay straight standing and walking; running curls the arms a little and the leg
    // swinging forward, and a jump tucks the legs.
    const elbow = F * 0.7 * run * wb;
    const knee = 0.45 * run * wb * A;
    const pose: Pose = {
      bodyY: Math.abs(s) * p.bounce * wb,
      bodyRot: g.lean + s * p.bodySway * 0.5 * wb + idleSway + jitter * 0.5,
      squash: g.squash,
      headRot: Math.sin(this.idleT * 1.3) * p.headMotion * 0.6 * A - s * p.headMotion * 0.4 * wb + jitter,
      headY: Math.sin(this.idleT * 2.2 + 0.6) * 0.006 * A,
      armL: -p.armSpread - s * swing + Math.sin(this.idleT * 1.7) * 0.03 * A + jitter - air * 0.55,
      armR: p.armSpread + s * swing - Math.sin(this.idleT * 1.7 + 1) * 0.03 * A - jitter + air * 0.55,
      legL: s * stride - air * 0.18,
      legR: -s * stride + air * 0.18,
      armLBend: elbow,
      armRBend: elbow,
      legLBend: -F * (knee * Math.max(0, F * c) + 0.4 * air),
      legRBend: -F * (knee * Math.max(0, -F * c) + 0.4 * air),
      armLScale: 1,
      armRScale: 1,
      armLElbow: 0,
      armRElbow: 0,
      legLScale: 1,
      legRScale: 1,
      legLTurn: 0,
      legRTurn: 0,
      legLX: 0,
      legRX: 0,
      armLLayer: 0,
      armRLayer: 0,
      legLLayer: 0,
      legRLayer: 0,
      tail: Math.sin(this.idleT * 1.6) * 0.12 * A + s * 0.15 * wb,
      spin: 1,
      figureRot: 0,
      figurePivot: 0,
      figureY: 0,
      plantLegs: 1,
      figureScale: 1,
      hatX: 0,
      hatY: 0,
      hatRot: 0,
      hatScale: 1,
      hatLayer: 0,
      frameState: g.frameState,
    };

    style?.apply(pose, { t: this.idleT, time: this.frameClock, phase: this.phase, s, wb, run, settle: this.settle, runLinger: this.runLinger, moving: g.moving, air, airT: this.airT, landT: this.landT, A, F, rig: this.rig, emote: this.emoteLinger });
    return pose;
  }

  /** Whether it rolls its own idle gags (an NPC's are rolled for every screen alike, see NpcObjectView). */
  idleGags = true;

  private maybeIdleEmote(dt: number, moving: boolean): void {
    const p = this.profile;
    const pool = p.idleGags ?? p.emotes;
    if (!this.idleGags || moving || this.emote || this.activityKind || !pool.length) return;
    if (Math.random() < p.idleEmoteChance * dt) this.playEmote(pool[Math.floor(Math.random() * pool.length)]!);
  }

  /** The loop under a short emote, moved on with it; walking off drops it. */
  private advanceUnder(dt: number, moving: boolean): { def: EmoteDef; ctx: EmoteCtx } | null {
    const u = this.under;
    if (!u) return null;
    const def = this.emotes[u.id];
    if (!def || moving) {
      this.under = null;
      return null;
    }
    u.prevT = u.t;
    u.t += dt;
    const k = emoteEnvelope(def, u.t);
    const fx = this.fx;
    return { def, ctx: { t: u.t, k, A: this.profile.amplitude, F: this.handF, rig: this.handRig, seat: this.seat, at: (time) => u.prevT < time && u.t >= time, fx: (ev) => fx.push(ev) } };
  }

  /** Moves the emote's clock on; what to apply this frame (its weight is `ctx.k`), or null. */
  private advanceEmote(dt: number, leaving: boolean): { def: EmoteDef; k: number; ctx: EmoteCtx } | null {
    const pinned = this.pin?.emote;
    if (pinned) {
      if (this.emote?.id !== pinned.id || this.emote.fade !== null) this.emote = { id: pinned.id, t: pinned.t, prevT: pinned.t, fade: null };
      const def = this.emotes[pinned.id];
      if (!def) return null;
      this.emote.t = this.emote.prevT = pinned.t;
      const k = pinned.full ? 1 : emoteEnvelope(def, pinned.t);
      return { def, k, ctx: { t: pinned.t, k, A: this.profile.amplitude, F: this.handF, rig: this.handRig, at: () => false, fx: () => {} } };
    }
    const e = this.emote;
    if (!e) return null;
    const def = this.emotes[e.id];
    if (!def) {
      this.emote = null;
      return null;
    }
    // Walking or jumping off ends a loop (a seat): a jump in place has no speed, but the feet left the floor.
    if (leaving && (def.loop || def.still)) this.stopEmote();
    e.prevT = e.t;
    // A home-made character may play an emote slower or faster (its own tempo for it).
    e.t += dt * (this.profile.emoteSpeed?.[e.id] ?? 1);
    let fadeK = 1;
    if (e.fade !== null) {
      e.fade += dt;
      fadeK = 1 - smooth(e.fade / EMOTE_FADE);
      if (fadeK <= 0) {
        this.emote = null;
        return null;
      }
    } else if (!def.loop && e.t >= def.seconds) {
      this.emote = null;
      return null;
    }
    const k = emoteEnvelope(def, e.t) * fadeK;
    const fx = this.fx;
    return {
      def,
      k,
      ctx: {
        t: e.t,
        k,
        A: this.profile.amplitude,
        F: this.handF,
        rig: this.handRig,
        seat: this.seat,
        at: (time) => e.fade === null && e.prevT < time && e.t >= time,
        fx: (ev) => fx.push(ev),
      },
    };
  }

  /**
   * The activity's loop, weighted by its own fade and by `1 − emoteK` (an emote over it takes the
   * body for a moment). `away` (walking, in the air) puts it away; standing again it starts over.
   */
  /** Returns the largest weight a loop was played with this frame. */
  private applyActivity(dt: number, pose: Pose, away: boolean, emoteK: number): number {
    let played = 0;
    const want = this.activityKind;
    const runs = this.activityRuns;
    let cur = runs.find((r) => !r.leaving);
    const source = activitySource(this.profile, want);
    if (cur && (cur.kind !== want || cur.profileId !== source)) {
      cur.leaving = true;
      cur = undefined;
    }
    if (!cur && want) {
      cur = { kind: want, profileId: source, def: activityClip(source, want), t: 0, prevT: -1, w: 0, leaving: false, outT: null };
      runs.push(cur);
      // Two at a time are enough for a cross-fade; an older one still fading is let go.
      while (runs.length > 2) runs.shift();
    }
    // Busy loops of another temperament than the stance's were made for that one's stance (hands
    // behind the back, in the lap): they play on it and only their result is carried over.
    const native = hasParts(this.profile) && source !== motionParts(this.profile).idle.id ? builtinProfile(source) : undefined;
    // A loop on its own way out has the body until it is done: the next one waits for it.
    const exiting = runs.some((r) => r.outT !== null);
    const fx = this.fx;
    for (const r of [...runs]) {
      const going = r.leaving || away;
      // Carried over, a loop's way out would end on the other stance: it fades like any other.
      const outro = native ? 0 : (r.def.outro ?? 0);
      if (going && outro > 0 && r.outT === null && r.w >= 0.999) r.outT = 0;
      if (r.outT !== null) {
        r.outT += dt;
        if (r.outT >= outro) {
          if (r.leaving) {
            runs.splice(runs.indexOf(r), 1);
            continue;
          }
          r.w = 0;
          r.t = 0;
          r.prevT = -1;
          r.outT = null;
        }
      } else if (r.leaving) r.w = Math.max(0, r.w - dt / ACTIVITY_EXIT);
      else if (away) {
        r.w = Math.max(0, r.w - dt / ACTIVITY_AWAY);
        if (r.w === 0) {
          r.t = 0;
          r.prevT = -1;
        }
      } else if ((r.w > 0 || this.settle > ACTIVITY_BACK) && !(exiting && r.w === 0)) r.w = Math.min(1, r.w + dt / (native ? Math.max(CARRY_EASE, r.def.ease ?? 0.3) : (r.def.ease ?? 0.3)));
      if (r.leaving && r.w === 0) {
        runs.splice(runs.indexOf(r), 1);
        continue;
      }
      if (r.w === 0) continue;
      if (r.outT === null) {
        r.prevT = r.t;
        r.t += dt;
      }
      const k = smooth(r.w) * (1 - emoteK);
      if (k <= 0) continue;
      played = Math.max(played, k);
      const ctx: EmoteCtx = {
        t: r.t,
        k,
        A: this.profile.amplitude,
        F: this.handF,
        rig: this.handRig,
        at: (time) => !r.leaving && r.outT === null && r.prevT < time && r.t >= time,
        fx: (ev) => fx.push(ev),
        ...(r.outT !== null ? { out: r.outT } : {}),
      };
      if (!native || !this.gaitFrame) {
        r.def.apply(pose, ctx);
        continue;
      }
      const stance = this.gaitPose(native, this.styleOf(native), { ...this.gaitFrame, wb: 0, run: 0, air: 0, moving: false });
      if (this.handF !== this.forward) mirrorPose(stance);
      const busy = { ...stance };
      r.def.apply(busy, { ...ctx, k: 1 });
      carryOver(pose, stance, busy, k);
    }
    return played;
  }
}
