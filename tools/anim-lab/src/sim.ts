import type { Activity, AnimationProfile, EmoteId } from '../../../src/types/character';
import type { FigureKit } from './figure';
import type { CharacterFxEvent, Engine, Pose, PoseOverlay, ScriptModule } from './types';

/*
 * Plays a scenario through the game's CharacterAnimator at a fixed frame rate, the way
 * GameSession/LocalPlayer feed it: speed eases toward the walk or run speed, a jump is a ballistic
 * lift, the facing turns through the renderer's spring. Everything is seeded, so two runs (or the
 * working copy and a git revision) see exactly the same idle clock.
 */

export type Step =
  | { kind: 'stand' | 'walk' | 'run'; seconds: number }
  | { kind: 'emote'; id: EmoteId; seconds: number | null }
  /** Sets what the player is busy with (null = off) and stands; it stays on for the next steps. */
  | { kind: 'activity'; activity: Activity | null; seconds: number }
  | { kind: 'jump' }
  | { kind: 'turn' };

export const ACTIVITY_KINDS: readonly string[] = ['build', 'write', 'read', 'type'];

export interface Frame {
  t: number;
  pose: Pose;
  /** Billboard facing (the spring, before pose.spin). */
  facing: number;
  lift: number;
  speed: number;
  grounded: boolean;
  emote: EmoteId | null;
  emoteT: number;
  /** The emote's envelope (without the fade of an interrupted loop); else the activity loop's weight. */
  k: number;
  /** The activity loop in front and its own clock (null when none plays). */
  activity: Activity | null;
  activityT: number;
  step: number;
  fx: CharacterFxEvent[];
}

export interface StepSpan {
  label: string;
  from: number;
  to: number;
  emote?: EmoteId;
  activity?: Activity;
}

export interface Sim {
  fps: number;
  frames: Frame[];
  steps: StepSpan[];
}

const LOOP_DEFAULT = 3;

/** Pose fields a revision may not have yet (--vs an old ref): their "does nothing" values. */
const NEUTRAL: Partial<Pose> = {
  armLBend: 0, armRBend: 0, legLBend: 0, legRBend: 0, armLScale: 1, armRScale: 1, armLElbow: 0, armRElbow: 0, legLScale: 1, legRScale: 1,
  legLTurn: 0, legRTurn: 0, legLX: 0, legRX: 0, armLLayer: 0, armRLayer: 0, spin: 1, figureRot: 0, figurePivot: 0, figureY: 0, plantLegs: 1,
  figureScale: 1, hatX: 0, hatY: 0, hatRot: 0, hatScale: 1, hatLayer: 0,
};
const PREROLL = 1.5;

export function parseSteps(src: string, emoteIds: readonly string[]): Step[] {
  const out: Step[] = [];
  for (const raw of src.split(/[,;\n]+/)) {
    const w = raw.trim().split(/\s+/).filter(Boolean);
    if (!w.length) continue;
    const [cmd, a, b] = w as [string, string?, string?];
    const num = (s: string | undefined, def: number) => {
      if (s === undefined) return def;
      const n = Number(s);
      if (!Number.isFinite(n) || n < 0) throw new Error(`"${raw.trim()}": ${s} is not a number of seconds`);
      return n;
    };
    switch (cmd) {
      case 'stand':
      case 'idle':
      case 'wait':
      case 'stop':
        out.push({ kind: 'stand', seconds: num(a, 1) });
        break;
      case 'walk':
      case 'run':
        out.push({ kind: cmd, seconds: num(a, 2) });
        break;
      case 'jump':
        out.push({ kind: 'jump' });
        break;
      case 'turn':
        out.push({ kind: 'turn' });
        break;
      case 'activity':
      case 'act': {
        if (!a || (a !== 'off' && !ACTIVITY_KINDS.includes(a))) throw new Error(`activity <${ACTIVITY_KINDS.join('|')}|off> [s]`);
        out.push({ kind: 'activity', activity: a === 'off' ? null : (a as Activity), seconds: num(b, a === 'off' ? 0 : 6) });
        break;
      }
      case 'emote': {
        if (!a) throw new Error('emote needs an id');
        if (!emoteIds.includes(a)) throw new Error(`no emote "${a}". Known: ${emoteIds.join(' ')}`);
        out.push({ kind: 'emote', id: a as EmoteId, seconds: b === undefined ? null : num(b, 0) });
        break;
      }
      default:
        if (emoteIds.includes(cmd)) out.push({ kind: 'emote', id: cmd as EmoteId, seconds: a === undefined ? null : num(a, 0) });
        else throw new Error(`unknown step "${raw.trim()}" (stand|walk|run [s], jump, turn, emote <id> [s], activity <kind|off> [s])`);
    }
  }
  return out;
}

/** The animator's emote envelope; revisions before it was exported get a copy of the rule. */
function envelope(E: Engine, def: { seconds: number; loop?: boolean; sine?: boolean; ease?: number }, t: number): number {
  if (typeof E.emoteEnvelope === 'function') return E.emoteEnvelope(def as never, t);
  const T = def.seconds;
  const ease = def.ease ?? 0.3;
  const sm = (x: number) => {
    const c = Math.max(0, Math.min(1, x));
    return c * c * (3 - 2 * c);
  };
  if (def.sine) return Math.sin((Math.PI * Math.min(t, T)) / T);
  if (def.loop) return sm(t / ease);
  return sm(Math.min(t / ease, (T - t) / ease));
}

/** mulberry32 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SimOpts {
  fps: number;
  seed: number;
  /** Let the temperament's random idle gags play (off by default: they'd make runs differ). */
  gags: boolean;
  script: ScriptModule | null;
}

export function simulate(E: Engine, kit: FigureKit, profile: AnimationProfile, steps: Step[], opts: SimOpts): Sim {
  const realRandom = Math.random;
  Math.random = rng(opts.seed);
  try {
    return run(E, kit, opts.gags ? profile : { ...profile, idleEmoteChance: 0 }, steps, opts);
  } finally {
    Math.random = realRandom;
  }
}

function run(E: Engine, kit: FigureKit, profile: AnimationProfile, steps: Step[], opts: SimOpts): Sim {
  const dt = 1 / opts.fps;
  const anim = new E.CharacterAnimator(profile);
  anim.setArtForward(kit.F as 1 | -1);
  anim.setRig(kit.rig);
  // A revision without pose layers gets the overlay after the step (before its legs are planted
  // would be exact; this is close enough for a test layer).
  const withLayers = anim as unknown as { setOverlay?: (o: PoseOverlay | null) => void };
  let lateOverlay: PoseOverlay | null = null;
  if (opts.script?.overlay) {
    if (typeof withLayers.setOverlay === 'function') withLayers.setOverlay(opts.script.overlay);
    else lateOverlay = opts.script.overlay;
  }
  const M = E.MOVEMENT;
  const walkSpeed = M.walkSpeed * profile.walkSpeed;
  let dir: 1 | -1 = 1;
  const facing = new E.Spring(dir * kit.F, E.softSpring);
  let speed = 0;
  let target = 0;
  let running = false;
  let lift = 0;
  let vy = 0;
  let grounded = true;
  const frames: Frame[] = [];
  const spans: StepSpan[] = [];
  let t = 0;
  let stepIndex = -1;
  let label = 'preroll';

  const api = { playEmote: (id: string) => anim.playEmote(id as EmoteId), stopEmote: () => anim.stopEmote() };
  const tick = (record: boolean) => {
    const rate = target > speed ? M.acceleration : M.deceleration;
    speed += (target - speed) * (1 - Math.exp(-rate * dt));
    if (Math.abs(speed) < 1e-3 && target === 0) speed = 0;
    if (!grounded) {
      vy -= M.gravity * dt;
      lift += vy * dt;
      if (lift <= 0) {
        lift = 0;
        vy = 0;
        grounded = true;
      }
    }
    if (record) opts.script?.onFrame?.({ t, step: label }, api);
    const pose = anim.step(dt, { speed: Math.abs(speed), walkSpeed, motion: running ? 'run' : 'walk', grounded, facing: dir });
    lateOverlay?.(pose, dt, { F: kit.F, rig: kit.rig });
    facing.target = dir * kit.F;
    const face = facing.update(dt);
    const fx = anim.fx.splice(0);
    if (!record) return;
    // Revisions before the animation studio have no clock getter (--vs an old ref).
    const clock = (anim as Partial<typeof anim>).clock ?? { emote: anim.currentEmote, emoteT: 0 };
    const def = clock.emote ? E.GAME_EMOTES[clock.emote] : null;
    // Revisions before the activity loops have no activity clock.
    const act = (anim as Partial<typeof anim>).activityClock ?? null;
    frames.push({
      t,
      pose: { ...NEUTRAL, ...pose },
      facing: face,
      lift,
      speed: Math.abs(speed),
      grounded,
      emote: anim.currentEmote,
      emoteT: clock.emoteT,
      k: def ? envelope(E, def, clock.emoteT) : (act?.k ?? 0),
      activity: act && act.k > 0 ? act.kind : null,
      activityT: act?.t ?? 0,
      step: stepIndex,
      fx,
    });
    t += dt;
  };

  // Settle in first (the animator starts "just stopped"), unrecorded.
  for (let i = 0; i < PREROLL * opts.fps; i++) tick(false);

  steps.forEach((s, i) => {
    stepIndex = i;
    const from = t;
    const n = (sec: number) => Math.max(1, Math.round(sec * opts.fps));
    switch (s.kind) {
      case 'stand':
      case 'walk':
      case 'run': {
        label = s.kind === 'stand' ? 'stand' : s.kind;
        running = s.kind === 'run';
        target = s.kind === 'stand' ? 0 : walkSpeed * (running ? M.runMultiplier : 1);
        for (let k = n(s.seconds); k > 0; k--) tick(true);
        break;
      }
      case 'turn':
        label = 'turn';
        dir = dir === 1 ? -1 : 1;
        break;
      case 'jump':
        label = 'jump';
        grounded = false;
        vy = M.jumpVelocity;
        tick(true);
        while (!grounded) tick(true);
        break;
      case 'emote': {
        label = `emote ${s.id}`;
        target = 0;
        anim.playEmote(s.id);
        const def = E.GAME_EMOTES[s.id];
        // A loop runs past its own length once, so a keyframed loop's seam gets played too.
        const limit = s.seconds ?? (def?.loop ? Math.max(LOOP_DEFAULT, def.seconds + 1) : (def?.seconds ?? 1) + 0.05);
        for (let k = n(limit); k > 0; k--) {
          tick(true);
          if (s.seconds === null && !def?.loop && anim.currentEmote !== s.id) break;
        }
        if (def?.loop && s.seconds !== 0) anim.stopEmote();
        break;
      }
      case 'activity': {
        label = `activity ${s.activity ?? 'off'}`;
        target = 0;
        const withActivity = anim as unknown as { setActivity?: (a: Activity | null) => void };
        if (typeof withActivity.setActivity !== 'function') throw new Error('this revision has no activity loops');
        withActivity.setActivity(s.activity);
        for (let k = s.seconds > 0 ? n(s.seconds) : 0; k > 0; k--) tick(true);
        break;
      }
    }
    const extra = s.kind === 'emote' ? { emote: s.id } : s.kind === 'activity' && s.activity ? { activity: s.activity } : {};
    const name = s.kind === 'emote' ? s.id : s.kind === 'activity' ? `activity ${s.activity ?? 'off'}` : s.kind;
    spans.push({ label: name, from, to: t, ...extra });
  });
  return { fps: opts.fps, frames, steps: spans };
}
