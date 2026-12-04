import { MOVEMENT } from '../config/player';
import type { Fx } from '../core/ops';
import { buildNavGrid, planWalk, standable, type NavGrid } from '../model/navgrid';
import { pathDuration } from '../model/path';
import { resolveProfile } from '../model/profiles';
import { LIMITS } from '../model/schemas';
import type { Expr, ExprPoint, InteractionAction, VarDef, VarValue } from '../types/interaction';
import type { NpcGait, NpcLive, NpcState, NpcTransition, NpcWhen } from '../types/npc';
import type { NpcObject, RoomDimensions, SubspaceObject } from '../types/subspace';
import { compareValues, defKey, moscowTime, numberOf, objectFloorPosition, type NumberSource } from './context';

/**
 * An NPC's own logic, one step at a time: which arrow takes it on now, and what its activity does
 * next (where it walks, when it rests, when it sits down). Pure: the authority calls it every tick
 * with the room as it is, writes the NPC it gets back and runs the steps of a state it came into.
 */

/**
 * What an NPC heard since its last step (and from whom): a click, E, a signal (`name`), the end of
 * one of its dialogues (`name`: its id), or an answer sending it into a state (`name`: the state).
 */
export interface BrainEvent {
  type: 'click' | 'interact' | 'signal' | 'dialogueEnd' | 'goto';
  name?: string;
  playerId: string;
}

export interface BrainWorld {
  now: number;
  room: RoomDimensions;
  objects: readonly SubspaceObject[];
  vars: Readonly<Record<string, VarValue>>;
  /** Players in the room (not hidden): who comes near, whom to follow, whose place `{player.pos.x}` is (`y`: height of the feet). */
  players: readonly { id: string; x: number; z: number; y?: number }[];
  /** A player's own variables, for `{player.coins}` in a point; the owner's list for a variable not set yet. */
  playerVars?(id: string): Readonly<Record<string, VarValue>>;
  defs?: ReadonlyMap<string, VarDef>;
  /** Where NPCs may walk (built once per change of the room). */
  nav(): NavGrid;
  random?: () => number;
}

export interface BrainStep {
  /** The NPC as it is now, when anything about it changed. */
  object: NpcObject | null;
  /** A state it just came into: its steps to run, and for whom. */
  entered: { state: NpcState; actions: InteractionAction[]; playerId: string | null } | null;
  fx: Fx[];
}

/** How far it walks per second at its temperament's walk (or run). */
export function gaitSpeed(o: NpcObject, gait: NpcGait): number {
  const profile = resolveProfile(o.npc.character);
  return Math.min(20, Math.max(0.1, MOVEMENT.walkSpeed * profile.walkSpeed * (gait === 'run' ? MOVEMENT.runMultiplier : 1)));
}

/** Whether the NPC's logic listens for a click or E (so the game sends them and shows the E hint). */
export function npcListens(o: SubspaceObject, type: 'click' | 'interact'): boolean {
  return o.kind === 'npc' && o.npc.brain.transitions.some((t) => t.when.type === type);
}

/** How long its walk lasts; a finished walk is gone from the NPC once the authority lands it. */
const walking = (o: NpcObject, now: number) => !!o.path && (o.path.loop || o.path.pausedAt !== undefined || now < o.path.start + pathDuration(o.path));

const between = (min: number, max: number, random: () => number) => min + (Math.max(min, max) - min) * random();

/** How far a point made of sums must move before a walk to it is planned again, metres. */
const GOAL_MOVE = 0.3;
/** How often, at most, a walk to a moving point is planned again, ms. */
const GOAL_EVERY = 500;

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
/** Whether a point has a sum in it (so it may move). */
export const isMoving = (p: ExprPoint): boolean => typeof p.x === 'string' || typeof p.z === 'string';

/** What the numbers of a point's sums read for this NPC: its own place, the player it is about, the room's variables. */
function pointSource(o: NpcObject, w: BrainWorld, here: { x: number; z: number }, who: { id: string; x: number; z: number; y?: number } | undefined, random: () => number): NumberSource {
  return {
    variable: (scope, name) => {
      if (scope === 'subspace') return Object.hasOwn(w.vars, name) ? w.vars[name] : w.defs?.get(defKey(scope, name))?.initial;
      if (scope === 'local') return Object.hasOwn(o.localVars, name) ? o.localVars[name] : w.defs?.get(defKey(scope, name))?.initial;
      if (!who) return undefined;
      const mine = w.playerVars?.(who.id) ?? {};
      return Object.hasOwn(mine, name) ? mine[name] : w.defs?.get(defKey(scope, name))?.initial;
    },
    pos: (side, axis) => (side === 'object' ? { x: here.x, y: o.position.y, z: here.z }[axis] : who ? { x: who.x, y: who.y ?? 0, z: who.z }[axis] : undefined),
    clock: w.now,
    random,
  };
}

const coordinate = (v: Expr, source: NumberSource): number | null => (typeof v === 'number' ? v : numberOf(v, source));
const inWorld = (v: number) => Math.min(LIMITS.worldCoord, Math.max(-LIMITS.worldCoord, v));

export function stepNpc(npc: NpcObject, w: BrainWorld, events: readonly BrainEvent[]): BrainStep {
  const random = w.random ?? Math.random;
  const brain = npc.npc.brain;
  let o: NpcObject = npc;
  let changed = false;
  const fx: Fx[] = [];
  let entered: BrainStep['entered'] = null;
  const set = (live: NpcLive) => {
    o = { ...o, npc: { ...o.npc, live } };
    changed = true;
  };
  const here = () => objectFloorPosition(o, w.room, w.now);

  /**
   * Comes into a state: stops what it was doing, and its steps run. Its very first state, if it
   * only stands, leaves a walk a rule already set off alone.
   */
  const enter = (state: NpcState, by: string | null) => {
    if (o.npc.live || state.activity.kind !== 'stand') {
      const p = here();
      const next: NpcObject = { ...o, position: { ...o.position, x: round2(p.x), z: round2(p.z) } };
      delete next.path;
      o = next;
    }
    // A talk still going on stays (it is the dialogue that sent it here).
    const talk = o.npc.live?.talk;
    set({ state: state.id, since: w.now, phase: 'rest', ...(by ? { by } : {}), ...(talk ? { talk } : {}) });
    entered = { state, actions: state.onEnter, playerId: by };
  };

  let live = o.npc.live;
  let state = live ? brain.states.find((s) => s.id === live!.state) : undefined;
  const goto = [...events].reverse().find((e) => e.type === 'goto');
  const sent = goto ? brain.states.find((s) => s.id === goto.name) : undefined;
  if (!state) {
    state = brain.states.find((s) => s.id === brain.start) ?? brain.states[0]!;
    enter(state, null);
  } else if (sent) {
    // An answer in its dialogue sends it there, whatever the arrows say.
    state = sent;
    enter(sent, goto!.playerId || null);
  } else if (live?.talk) {
    // Talking: it stands where it is, busy with whoever it talks to, until the talk is over.
    return { object: changed ? o : null, entered, fx };
  } else {
    const t = firstArrow(brain.transitions, state, o, w, events);
    if (t) {
      const to = brain.states.find((s) => s.id === t.arrow.to);
      if (to) {
        state = to;
        enter(to, t.by);
      }
    }
  }
  live = o.npc.live!;

  // Whose place `{player.pos.x}` is: whoever set this state going, else the nearest player.
  const whoPlayer = () => {
    const p = here();
    return (live!.by ? w.players.find((pl) => pl.id === live!.by) : undefined) ?? [...w.players].sort((a, b) => dist(a, p) - dist(b, p))[0];
  };
  /** A point as a place on the floor: its sums worked out now; null when one has no answer (nobody to read, an unknown name). */
  const resolve = (pt: ExprPoint): { x: number; z: number } | null => {
    if (!isMoving(pt)) return { x: pt.x as number, z: pt.z as number };
    const source = pointSource(o, w, here(), whoPlayer(), random);
    const x = coordinate(pt.x, source);
    const z = coordinate(pt.z, source);
    return x === null || z === null ? null : { x: round2(inWorld(x)), z: round2(inWorld(z)) };
  };

  const walkTo = (to: { x: number; z: number }, gait: NpcGait) => {
    const plan = planWalk(w.nav(), here(), [to], false, LIMITS.maxPathPoints);
    const next: NpcObject = { ...o, path: { points: plan.points, start: w.now, speed: gaitSpeed(o, gait), loop: false, lead: plan.lead } };
    delete next.glide;
    o = next;
    changed = true;
  };
  const still = !walking(o, w.now) && !o.path;
  const a = state.activity;
  switch (a.kind) {
    case 'stand':
      break;
    case 'goTo': {
      const chase = isMoving(a.point);
      if (live.phase === 'rest' || (chase && (live.until === undefined || w.now >= live.until))) {
        const to = resolve(a.point);
        if (!to) {
          // Nothing to read yet (nobody in the room): it waits and looks again.
          if (live.phase === 'rest') set({ ...live, until: w.now + GOAL_EVERY });
        } else if (live.phase === 'rest' || !live.goal || dist(to, live.goal) > GOAL_MOVE) {
          walkTo(to, a.gait);
          set({ ...live, phase: 'walk', goal: to, ...(chase ? { until: w.now + GOAL_EVERY } : {}) });
        } else if (live.phase === 'walk' && still) set({ ...live, phase: 'done' });
      } else if (live.phase === 'walk' && still) set({ ...live, phase: 'done' });
      break;
    }
    case 'wander':
      if (live.phase === 'rest' && (live.until === undefined || w.now >= live.until)) {
        const center = resolve(a.center);
        const to = center ? pickInCircle(w.nav(), center, a.radius, random) : null;
        if (to) {
          walkTo(to, a.gait);
          set({ ...live, phase: 'walk' });
        } else set({ ...live, until: w.now + 2000 });
      } else if (live.phase === 'walk' && still) set({ ...live, phase: 'rest', until: w.now + between(a.pauseMin, a.pauseMax, random) * 1000 });
      break;
    case 'patrol': {
      const n = a.stops.length;
      if (!n) break;
      const step = Math.min(live.step ?? 0, n - 1);
      if (live.phase === 'rest' && (live.until === undefined || w.now >= live.until)) {
        const to = resolve(a.stops[step]!);
        if (to) {
          walkTo(to, a.gait);
          set({ ...live, step, phase: 'walk' });
        } else set({ ...live, until: w.now + GOAL_EVERY });
      } else if (live.phase === 'walk' && still) {
        const stop = a.stops[step]!;
        if (stop.emote) fx.push({ kind: 'npcEmote', objectId: o.id, emote: stop.emote });
        let next = step;
        let back = !!live.back;
        if (a.mode === 'loop') next = (step + 1) % n;
        else if (n > 1) {
          if (!back && step === n - 1) back = true;
          else if (back && step === 0) back = false;
          next = back ? step - 1 : step + 1;
        }
        set({ ...live, phase: 'rest', step: next, back, until: w.now + between(stop.pauseMin, stop.pauseMax, random) * 1000 });
      }
      break;
    }
    case 'follow': {
      if (live.until !== undefined && w.now < live.until) break;
      const p = here();
      // Whom it follows: the one who set it going, else the nearest it notices. Beyond `notice` it sees nobody and stops.
      const sees = (pl: { x: number; z: number }) => a.notice === undefined || dist(pl, p) <= a.notice;
      const owner = live.by ? w.players.find((pl) => pl.id === live.by) : undefined;
      const target = owner && sees(owner) ? owner : [...w.players].filter(sees).sort((x, y) => dist(x, p) - dist(y, p))[0];
      if (!target) {
        // Nobody near: it stops where it is (a walk it was on is cut short).
        if (o.path) {
          const next: NpcObject = { ...o, position: { ...o.position, x: round2(p.x), z: round2(p.z) } };
          delete next.path;
          o = next;
          changed = true;
        }
        if (live.phase !== 'rest') set({ ...live, phase: 'rest' });
        break;
      }
      const d = Math.hypot(target.x - p.x, target.z - p.z);
      if (d > a.distance + 0.4) {
        // To `distance` short of them, on the line from it to them.
        const k = (d - a.distance) / d;
        walkTo({ x: round2(p.x + (target.x - p.x) * k), z: round2(p.z + (target.z - p.z) * k) }, a.gait);
      }
      set({ ...live, phase: 'walk', until: w.now + 500 });
      break;
    }
    case 'sit': {
      const seat = a.objectId ? w.objects.find((x) => x.id === a.objectId) : undefined;
      if (live.phase === 'rest') {
        if (!seat) {
          set({ ...live, phase: 'done', pose: a.pose });
          break;
        }
        walkTo(objectFloorPosition(seat, w.room, w.now), a.gait);
        set({ ...live, phase: 'walk' });
      } else if (live.phase === 'walk' && still) {
        // Up to it as near as it could get: onto it.
        if (seat && seat.kind !== 'wall') o = { ...o, position: { ...o.position, x: seat.position.x, z: seat.position.z } };
        set({ ...live, phase: 'done', pose: a.pose });
      }
      break;
    }
  }
  return { object: changed ? o : null, entered, fx };
}

/** The first arrow out of where it is that fires now, and who set it off. */
function firstArrow(arrows: readonly NpcTransition[], state: NpcState, o: NpcObject, w: BrainWorld, events: readonly BrainEvent[]): { arrow: NpcTransition; by: string | null } | null {
  const live = o.npc.live!;
  const p = objectFloorPosition(o, w.room, w.now);
  const nearest = (r: number) => {
    let best: { id: string; d: number } | null = null;
    for (const pl of w.players) {
      const d = Math.hypot(pl.x - p.x, pl.z - p.z);
      if (d <= r && (!best || d < best.d)) best = { id: pl.id, d };
    }
    return best;
  };
  for (const arrow of arrows) {
    // An arrow from «any» never takes it into the state it is already in.
    if (arrow.from !== state.id && !(arrow.from === 'any' && arrow.to !== state.id)) continue;
    const by = fires(arrow.when, live, o, w, events, nearest);
    if (by !== false) return { arrow, by };
  }
  return null;
}

/** Whether `when` holds now: false, or who set it off (null: nobody in particular). */
function fires(when: NpcWhen, live: NpcLive, o: NpcObject, w: BrainWorld, events: readonly BrainEvent[], nearest: (r: number) => { id: string } | null): string | null | false {
  switch (when.type) {
    case 'playerNear': {
      const n = nearest(when.radius);
      return n ? n.id : false;
    }
    case 'playerLeft':
      return nearest(when.radius) ? false : null;
    case 'click':
    case 'interact': {
      const e = events.find((x) => x.type === when.type);
      return e ? e.playerId : false;
    }
    case 'signal': {
      const e = events.find((x) => x.type === 'signal' && x.name === when.name);
      return e ? e.playerId || null : false;
    }
    case 'dialogueEnd': {
      const e = events.find((x) => x.type === 'dialogueEnd' && x.name === when.dialogue);
      return e ? e.playerId || null : false;
    }
    case 'arrived':
      return live.phase === 'done' && w.now > live.since ? (live.by ?? null) : false;
    case 'after':
      return w.now - live.since >= when.seconds * 1000 ? (live.by ?? null) : false;
    case 'var': {
      const v = when.scope === 'subspace' ? w.vars[when.name] : o.localVars[when.name];
      return compareValues(v, when.op, when.value) ? null : false;
    }
    case 'clock': {
      const t = moscowTime(w.now);
      // Once in that minute: not again if it came into this state within it.
      const minuteStart = w.now - (w.now % 60_000);
      return t.hours === when.hours && t.minutes === when.minutes && live.since < minuteStart ? null : false;
    }
  }
}

/** A free spot somewhere in the circle (a few tries), or null. */
function pickInCircle(g: NavGrid, c: { x: number; z: number }, r: number, random: () => number): { x: number; z: number } | null {
  for (let i = 0; i < 12; i++) {
    const a = random() * Math.PI * 2;
    const d = Math.sqrt(random()) * r;
    const p = { x: round2(c.x + Math.cos(a) * d), z: round2(c.z + Math.sin(a) * d) };
    if (standable(g, p)) return p;
  }
  return null;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** For tests: a world over a room with nothing but the given objects and players. */
export function testWorld(room: RoomDimensions, objects: readonly SubspaceObject[], players: BrainWorld['players'], now: number, random?: () => number): BrainWorld {
  let grid: NavGrid | null = null;
  return { now, room, objects, vars: {}, players, nav: () => (grid ??= buildNavGrid(room, objects)), ...(random ? { random } : {}) };
}
