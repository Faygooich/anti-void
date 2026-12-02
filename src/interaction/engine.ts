import { fillText } from './context';
import { fillDeep } from './substitutions';
import { buildNavGrid, type NavGrid } from '../model/navgrid';
import type { Fx, WorldOp } from '../core/ops';
import type { Ease, HeldItem, InteractionAction, InteractionCondition, InteractionRule, MatiaTarget, ObjectTarget, TriggerType, VarDef, VarValue } from '../types/interaction';
import type { RoomAmbience, RoomDimensions, SpawnPoint, SubspaceObject } from '../types/subspace';
import { LIMITS } from '../model/schemas';
import { scaleGroup, shiftGroup, turnGroup } from '../model/groups';
import { thingsIn } from '../model/tree';
import { ACTION_ADDRESSING, ACTIONS, resolveNumbers } from './actions';
import { CONDITIONS } from './conditions';
import { defKey, reachDistance, type ActionContext, type ConditionContext, type InteractionPlayer, type Prompt, type Spawn } from './context';

/**
 * The shortest pause between two firings of a rule by one player, whatever the rule says: with
 * a cooldown of 0 a held-down or hammered key would otherwise fire it as fast as the key repeats,
 * stacking sounds, flashes and world changes until the room lags.
 */
export const MIN_RULE_COOLDOWN = 0.25;

/** Triggers the room sets off by itself (its clock, players coming and going, variables changing). */
const SERVER_TRIGGERS: ReadonlySet<TriggerType> = new Set(['roomStart', 'every', 'clock', 'varChanged', 'playerJoin', 'playerLeave', 'itemDropped']);

/** What a player does to an object that its groups hear as done to them as well. */
const GROUP_TRIGGERS: ReadonlySet<TriggerType> = new Set(['click', 'interact', 'touch', 'useItem']);

/** How many signals deep a chain may go (A tells B tells C...): past it the signal is dropped and logged. */
export const MAX_SIGNAL_DEPTH = 8;

/** The most actions (and delivered signals) one run may take, whatever the room's budget says. */
export const RUN_ACTION_CAP = 300;

/** The room as the rules see it. Never mutated: a run works on copies. */
export interface LogicWorld {
  objects: readonly SubspaceObject[];
  room: RoomDimensions;
  vars: Readonly<Record<string, VarValue>>;
  ambience: RoomAmbience;
  /** The owner's variable list. */
  defs?: readonly VarDef[];
  /** A player's own variables in this subspace (what they hold now). */
  playerVars?(playerId: string): Readonly<Record<string, VarValue>>;
  /** The subspace's spawn point («Изменить точку спавна» for everyone moves it; none: the step does nothing). */
  spawn?: SpawnPoint;
}

/** Something that sets rules off: a player's click, key or zone, or a signal from another rule. */
export interface LogicEvent {
  objectId: string;
  trigger: TriggerType;
  /** Only this rule (a zone crossing is detected per rule). */
  ruleId?: string;
  /** For `signal`: its name. */
  signal?: string;
  /** Who started the chain; a signal carries them along. */
  player: InteractionPlayer;
  /** Signals deep: 0 for what a player did. */
  depth: number;
  /** For `signal`: the object that sent it. */
  from?: string;
}

export interface LogicClock {
  /** Seconds; used for cooldowns. */
  now: number;
  /** Last firing time per cooldown key (see cooldownKey). Mutated. */
  cooldowns: Map<string, number>;
  /** Cooldown keys of rules still waiting on a pause: they don't fire again until done. */
  paused?: ReadonlySet<string>;
  /** Everyone in the room, for actions on "all the Матии in the room / near the object". */
  players?: readonly InteractionPlayer[];
  /** Actions the room may still spend this second (capped at RUN_ACTION_CAP). */
  budget?: number;
  /** Authority clock, ms since epoch, for {time}. */
  clock?: number;
}

/** A player's variable a run changed. */
export interface PlayerVarChange {
  playerId: string;
  name: string;
  value: VarValue;
}

/**
 * One line of the editor's log: a rule that heard its trigger, and what came of it.
 *  - `fired` / `else`: ran its actions / its "иначе" actions;
 *  - `failed`: the conditions did not pass (`condition`: the first that failed, -1 = none of "any");
 *  - `cooldown` / `busy`: too soon, or still in a pause;
 *  - `depth`: a signal went past MAX_SIGNAL_DEPTH; `budget`: the room spent its actions;
 *  - `resumed`: a pause ended and the rest of the rule ran;
 *  - `far`: the authority did not believe the player was close enough (set by the authority);
 *  - `cancelled`: "Остановить ожидания" dropped the rest of a paused rule (set by the authority);
 *  - `unreachable`: an NPC was sent where it can't get, and went as near as it could.
 */
export type LogOutcome = 'fired' | 'else' | 'failed' | 'cooldown' | 'busy' | 'depth' | 'budget' | 'resumed' | 'far' | 'cancelled' | 'unreachable';

export interface LogEntry {
  objectId: string;
  ruleId: string | null;
  outcome: LogOutcome;
  trigger: TriggerType;
  playerId: string;
  depth: number;
  signal?: string;
  from?: string;
  condition?: number;
}

/** The rest of a rule held back by a `wait` action, for the authority to run after `delay` seconds. */
export interface PausedChain {
  /** The rule's cooldown key. */
  key: string;
  ruleId: string;
  objectId: string;
  delay: number;
  actions: InteractionAction[];
  depth: number;
}

export interface InteractionResult {
  ops: WorldOp[];
  fx: Fx[];
  firedRules: string[];
  paused: PausedChain[];
  log: LogEntry[];
  /** Actions taken, for the room's budget. */
  spent: number;
  playerVars: PlayerVarChange[];
  /** Menus and questions to show. */
  prompts: Prompt[];
  /** Objects whose waiting pauses the authority is to stop. */
  cancels: string[];
  /** Hands that changed: what each player holds now (null = nothing). */
  items: { playerId: string; item: HeldItem | null }[];
  spawns: Spawn[];
  /** Temporary copies to remove. */
  deletes: string[];
  /** Achievements given: each to its player, once (the authority checks what they already have). */
  achievements: { playerId: string; id: string; objectId?: string }[];
  /** Signals that reached NPCs: their own logic may take an arrow on them. */
  npcSignals: { objectId: string; name: string; playerId: string }[];
  npcGoto: ActionContext['npcGoto'];
  /** Players' own spawn points this run set (null = dropped: back to the room's). */
  ownSpawns: { playerId: string; spawn: SpawnPoint | null }[];
}

/**
 * Who sets off what nobody did — the room's clock, a variable changing by itself: no Матия, so
 * steps about "whoever set it off" do nothing and conditions about a player fail.
 */
export const NOBODY: InteractionPlayer = { id: '', position: { x: 1e6, y: 0, z: 1e6 }, moving: false, isOwner: false };

const PLAYER_CONDITIONS: ReadonlySet<string> = new Set(['hasAchievement', 'holdsItem', 'playerState', 'distance']);

/**
 * Whether a rule has anything about a player in it: a condition on one, a step for whoever set it off,
 * a player's variable, a {player...} word. A timer ("Каждые N секунд") runs such a rule once for each
 * player inside, since nobody sets it off; any other rule it runs once.
 */
export function needsPlayer(rule: InteractionRule): boolean {
  for (const c of rule.conditions) {
    if (PLAYER_CONDITIONS.has(c.type) || (c.type === 'variable' && c.scope === 'player')) return true;
  }
  const steps = [...rule.actions, ...(rule.else ?? [])];
  for (const a of steps) {
    if (ACTION_ADDRESSING[a.type] === 'matia' && (a.who ?? { kind: 'trigger' }).kind === 'trigger') return true;
    // A dialogue is aimed at an object, but it is told to someone.
    if (a.type === 'startDialogue' || ('scope' in a && a.scope === 'player')) return true;
  }
  return JSON.stringify([rule.conditions, steps]).includes('{player');
}

// The registries are keyed by the discriminant, so these casts only re-join what TS splits apart.
// Every word of a condition or a step may hold {…}: filled in for the bound object and player first.
function evaluate(c: InteractionCondition, ctx: ConditionContext): boolean {
  const handler = CONDITIONS[c.type] as { evaluate(c: InteractionCondition, ctx: ConditionContext): boolean };
  return handler.evaluate(fillDeep(c, (s) => fillText(s, ctx)), ctx) !== !!c.not;
}

/** A step with its {…} filled in and the sums of its number fields worked out, for the bound object and player. */
function settle<A extends InteractionAction>(a: A, ctx: ConditionContext): A {
  return resolveNumbers(fillDeep(a, (s) => fillText(s, ctx)));
}

function execute(a: InteractionAction, ctx: ActionContext): void {
  const handler = ACTIONS[a.type] as { execute(a: InteractionAction, ctx: ActionContext): void };
  const filled = settle(a, ctx);
  // An indicator's words are filled in on each screen, live; here they go as written.
  handler.execute(a.type === 'showHud' && filled.type === 'showHud' ? { ...filled, label: a.label } : filled, ctx);
}

/**
 * The key a rule's cooldown and pause are kept under: per player, or one for everyone. The object is
 * part of it: a duplicated object keeps its rules' ids, and its copies must not share a cooldown.
 */
export function cooldownKey(objectId: string, rule: Pick<InteractionRule, 'id' | 'sharedCooldown'>, playerId: string): string {
  return `${objectId}:${rule.id}:${rule.sharedCooldown ? '*' : playerId}`;
}

/** -2: the conditions pass; otherwise the first that failed (-1: "any" and none passed). */
function firstFailure(rule: InteractionRule, ctx: ConditionContext): number {
  if (!rule.conditions.length) return -2;
  if (rule.match === 'any') return rule.conditions.some((c) => evaluate(c, ctx)) ? -2 : -1;
  const i = rule.conditions.findIndex((c) => !evaluate(c, ctx));
  return i < 0 ? -2 : i;
}

type Ctx = { -readonly [K in keyof ActionContext]: ActionContext[K] };

/** One pass of the rules over the room: events in, ops and effects out. */
class Run {
  private readonly originals = new Map<string, SubspaceObject>();
  private readonly work = new Map<string, SubspaceObject>();
  private readonly queue: LogicEvent[] = [];
  private readonly pausedNow = new Set<string>();
  /** Working copies of players' variables, and which names changed. */
  private readonly pvars = new Map<string, { vars: Record<string, VarValue>; changed: Set<string> }>();
  private readonly budget: number;
  private overBudget = false;
  readonly ctx: Ctx;
  readonly fired: string[] = [];
  readonly paused: PausedChain[] = [];
  readonly log: LogEntry[] = [];
  spent = 0;

  constructor(
    private readonly world: LogicWorld,
    private readonly clock: LogicClock,
  ) {
    for (const o of world.objects) this.originals.set(o.id, o);
    this.budget = Math.min(RUN_ACTION_CAP, clock.budget ?? RUN_ACTION_CAP);
    this.ctx = {
      object: undefined as unknown as SubspaceObject,
      vars: { ...world.vars },
      playerVars: {},
      changedPlayerVars: new Set(),
      defs: new Map((world.defs ?? []).map((d) => [defKey(d.scope, d.name), d])),
      clock: clock.clock ?? Date.now(),
      player: undefined as unknown as InteractionPlayer,
      distance: 0,
      changedVars: new Set(),
      fx: [],
      prompts: [],
      cancels: new Set(),
      items: new Map(),
      spawns: [],
      deletes: new Set(),
      achievements: [],
      ambience: structuredClone(world.ambience),
      ambienceFade: 0,
      spawn: world.spawn ? { ...world.spawn } : null,
      ownSpawns: new Map(),
      room: world.room,
      nav: () => (this.navGrid ??= buildNavGrid(world.room, world.objects)),
      missed: [],
      npcGoto: [],
    };
  }

  /** The working copy of an object (made on first use), or undefined if there is no such object. */
  obj(id: string): SubspaceObject | undefined {
    let o = this.work.get(id);
    if (!o) {
      const original = this.originals.get(id);
      if (!original) return undefined;
      o = structuredClone(original);
      this.work.set(id, o);
    }
    return o;
  }

  private bind(object: SubspaceObject, player: InteractionPlayer): void {
    let pv = this.pvars.get(player.id);
    if (!pv) {
      pv = { vars: { ...(this.world.playerVars?.(player.id) ?? {}) }, changed: new Set() };
      this.pvars.set(player.id, pv);
    }
    this.ctx.object = object;
    this.ctx.player = player;
    this.ctx.playerVars = pv.vars;
    this.ctx.changedPlayerVars = pv.changed;
    this.ctx.distance = reachDistance(object, this.world.room, player.position.x, player.position.y, player.position.z, this.ctx.clock);
    // «Группы» variables: the nearest group's (a group's own rules: its own).
    const group = object.kind === 'group' ? object.id : object.parent;
    this.ctx.group = group ? this.obj(group) : undefined;
  }

  /** The room's objects as this run has them now (working copies where it changed them). */
  private current(): SubspaceObject[] {
    return this.world.objects.map((o) => this.work.get(o.id) ?? o);
  }

  /** Puts objects a step worked out as a whole (a group moved, turned, grown) into the run's working copies. */
  private keep(list: readonly SubspaceObject[], glideFor: { seconds: number; ease: Ease } | null): void {
    for (const o of list) {
      const next = structuredClone(o);
      if (next.kind !== 'group') {
        // A rule's move stops a walk; the change glides on every screen as for one object.
        if (next.kind !== 'wall') delete next.path;
        if (glideFor && glideFor.seconds > 0) next.glide = { seconds: glideFor.seconds, ease: glideFor.ease, at: this.ctx.clock };
        else delete next.glide;
      }
      this.work.set(o.id, next);
    }
  }

  /**
   * A step aimed at a group: it acts on the group whole. A move, a turn or a resize carries everything
   * in it round the group's point; showing, switching, variables and its own waits are the group's
   * own; «Сказать» and a sound come once from its point; any other step (a picture, a light, a walk...)
   * goes to every object inside.
   */
  private runOnGroup(action: InteractionAction, group: SubspaceObject, player: InteractionPlayer, depth: number): void {
    this.bind(group, player);
    const a = settle(action, this.ctx);
    const room = this.world.room;
    const g = group as Extract<SubspaceObject, { kind: 'group' }>;
    switch (a.type) {
      case 'moveObject': {
        const d = a.relative ? { x: a.x, y: a.y, z: a.z } : { x: a.x - g.position.x, y: a.y - g.position.y, z: a.z - g.position.z };
        this.keep(shiftGroup(g, this.current(), d, room), { seconds: a.seconds ?? 0, ease: a.ease ?? 'smooth' });
        return;
      }
      case 'turnObject':
        this.keep(turnGroup(g, this.current(), a.relative ? a.degrees : a.degrees - g.rotation, room), { seconds: a.seconds, ease: a.ease });
        return;
      case 'resizeObject':
        this.keep(scaleGroup(g, this.current(), a.multiply ? a.scale : a.scale / g.scale, room).list, { seconds: a.seconds, ease: a.ease });
        return;
      case 'setVisibility':
      case 'setEnabled':
      case 'setVar':
      case 'cancelWaits':
      case 'playSound':
        this.run(action, depth);
        return;
      case 'showText':
        // A group has no picture to speak over: the words hang over its point.
        this.run(a.atPoint || action.type !== 'showText' ? action : { ...action, atPoint: true, relative: true, x: 0, y: 1.8, z: 0 }, depth);
        return;
      default:
        for (const t of thingsIn(g.id, this.current())) {
          const o = this.obj(t.id);
          if (!o) continue;
          this.bind(o, player);
          this.run(action, depth);
        }
    }
  }

  push(ev: LogicEvent): void {
    this.queue.push(ev);
  }

  /** `text` with its {names} filled in at the object for the player. */
  filled(objectId: string, text: string, player: InteractionPlayer): string {
    const o = this.obj(objectId);
    if (!o) return text;
    this.bind(o, player);
    return fillText(text, this.ctx);
  }

  /** Whether all of `conditions` pass at the object for the player (as a rule's would). */
  passes(objectId: string, conditions: readonly InteractionCondition[], player: InteractionPlayer): boolean {
    const o = this.obj(objectId);
    if (!o) return false;
    this.bind(o, player);
    return conditions.every((c) => evaluate(c, this.ctx));
  }

  drain(): void {
    for (let ev = this.queue.shift(); ev; ev = this.queue.shift()) this.handle(ev);
  }

  private note(ev: LogicEvent, ruleId: string | null, outcome: LogOutcome, extra?: Partial<LogEntry>): void {
    this.log.push({
      objectId: ev.objectId,
      ruleId,
      outcome,
      trigger: ev.trigger,
      playerId: ev.player.id,
      depth: ev.depth,
      ...(ev.signal !== undefined ? { signal: ev.signal } : {}),
      ...(ev.from !== undefined ? { from: ev.from } : {}),
      ...extra,
    });
  }

  private handle(ev: LogicEvent): void {
    if (ev.depth > MAX_SIGNAL_DEPTH) return this.note(ev, null, 'depth');
    const object = this.obj(ev.objectId);
    if (!object) return;
    if (ev.trigger === 'signal' && object.kind === 'npc' && ev.signal !== undefined) this.npcSignals.push({ objectId: object.id, name: ev.signal, playerId: ev.player.id });
    const { now, cooldowns } = this.clock;
    for (const rule of object.rules) {
      if (!rule.enabled || rule.trigger.type !== ev.trigger) continue;
      if (ev.ruleId !== undefined && rule.id !== ev.ruleId) continue;
      if (rule.trigger.type === 'signal') {
        this.bind(object, ev.player);
        if (fillText(rule.trigger.name, this.ctx) !== ev.signal) continue;
      }
      // E with a thing at an object: a rule for a named thing is only for that thing (the one on top), as the client picks it.
      if (rule.trigger.type === 'useItem' && rule.trigger.item.trim()) {
        this.bind(object, ev.player);
        if (fillText(rule.trigger.item, this.ctx).trim() !== ev.player.item?.name) continue;
      }
      const key = cooldownKey(object.id, rule, ev.player.id);
      if (this.clock.paused?.has(key) || this.pausedNow.has(key)) {
        this.note(ev, rule.id, 'busy');
        continue;
      }
      const last = cooldowns.get(key);
      // The shortest pause guards against keys hammered by a player; the room's own triggers only keep the rule's.
      // A timer fires a tick late now and then: a rest as long as its period must not eat every other round.
      const least = ev.trigger === 'every' ? Math.max(0, rule.cooldown - 0.25) : SERVER_TRIGGERS.has(ev.trigger) ? rule.cooldown : Math.max(MIN_RULE_COOLDOWN, rule.cooldown);
      if (last !== undefined && now - last < least) {
        this.note(ev, rule.id, 'cooldown');
        continue;
      }
      this.bind(object, ev.player);
      const failed = firstFailure(rule, this.ctx);
      const passed = failed === -2;
      if (!passed && !rule.else?.length) {
        this.note(ev, rule.id, 'failed', { condition: failed });
        continue;
      }
      cooldowns.set(key, now);
      this.fired.push(rule.id);
      this.note(ev, rule.id, passed ? 'fired' : 'else', passed ? {} : { condition: failed });
      this.chain(rule.id, key, object.id, passed ? rule.actions : rule.else!, ev.player, ev.depth);
    }
    // A player's click, E, touch or thing on an object counts for the group around it too (and so on
    // up: that group's own event goes to its group in turn).
    if (ev.depth === 0 && ev.ruleId === undefined && GROUP_TRIGGERS.has(ev.trigger) && object.parent) {
      const around = this.obj(object.parent);
      if (around?.kind === 'group') this.push({ ...ev, objectId: around.id });
    }
  }

  /** Runs `actions` in order up to the first `wait`; whatever follows it goes to `paused`. */
  chain(ruleId: string, key: string, homeId: string, actions: InteractionAction[], player: InteractionPlayer, depth: number): void {
    for (let i = 0; i < actions.length; i++) {
      let action = actions[i]!;
      // The steps that steer the run itself read their numbers here, before anything binds them.
      if (action.type === 'repeat' || action.type === 'oneOf' || action.type === 'wait') {
        const home = this.obj(homeId);
        if (home) {
          this.bind(home, player);
          action = settle(action, this.ctx);
        }
      }
      if (action.type === 'repeat') {
        // The steps after it, `times` times in a row: one plain list, so a pause among them works as anywhere.
        const rest = actions.slice(i + 1);
        const times = Math.max(1, Math.min(LIMITS.maxRepeat, Math.floor(action.times)));
        actions = [...actions.slice(0, i + 1), ...Array.from({ length: times }, () => rest).flat()];
        continue;
      }
      if (action.type === 'oneOf') {
        // Keeps one of the next `count` steps; the rest are dropped from this run.
        const count = Math.max(1, Math.min(actions.length - i - 1, Math.floor(action.count)));
        if (count < 1) continue;
        const keep = i + 1 + Math.floor(Math.random() * count);
        actions = [...actions.slice(0, i + 1), actions[keep]!, ...actions.slice(i + 1 + count)];
        continue;
      }
      if (action.type === 'wait') {
        this.paused.push({ key, ruleId, objectId: homeId, delay: action.seconds, actions: actions.slice(i + 1), depth });
        this.pausedNow.add(key);
        return;
      }
      if (!this.spend(homeId, ruleId, player, depth)) return;
      const home = this.obj(homeId);
      if (!home) return;
      // A signal's name and a target's tag are words too: filled in at the rule's own object.
      this.bind(home, player);
      const target = fillDeep(action.target, (s) => fillText(s, this.ctx));
      if (action.type === 'sendSignal') {
        const signal = fillText(action.name, this.ctx);
        for (const id of this.targets(target ?? { kind: 'all' }, homeId)) {
          if (!this.spend(homeId, ruleId, player, depth)) return;
          this.push({ objectId: id, trigger: 'signal', signal, player, depth: depth + 1, from: homeId });
        }
        continue;
      }
      this.ctx.missed.length = 0;
      switch (ACTION_ADDRESSING[action.type]) {
        case 'object':
          for (const id of this.targets(target ?? { kind: 'self' }, homeId)) {
            const o = this.obj(id);
            if (!o) continue;
            if (o.kind === 'group') {
              this.runOnGroup(action, o, player, depth);
              continue;
            }
            this.bind(o, player);
            this.run(action, depth);
          }
          break;
        case 'matia':
          for (const p of this.matiae(action.who ?? { kind: 'trigger' }, home, player)) {
            this.bind(home, p);
            this.run(action, depth);
          }
          break;
        case 'none':
          this.bind(home, player);
          this.run(action, depth);
          break;
      }
      // An NPC sent where it can't get: it went as near as it could, and the log says so.
      for (const id of this.ctx.missed) this.log.push({ objectId: id, ruleId, outcome: 'unreachable', trigger: 'signal', playerId: player.id, depth });
    }
  }

  /** One step on the bound object and player; a window it opens remembers how deep the chain was. */
  private run(action: InteractionAction, depth: number): void {
    const before = this.ctx.prompts.length;
    execute(action, this.ctx);
    for (let i = before; i < this.ctx.prompts.length; i++) this.ctx.prompts[i]!.depth = depth;
  }

  private navGrid: NavGrid | null = null;
  private readonly npcSignals: InteractionResult['npcSignals'] = [];

  /** Takes one action from the budget; false (and one line in the log) once it is spent. */
  private spend(objectId: string, ruleId: string, player: InteractionPlayer, depth: number): boolean {
    if (this.spent < this.budget) {
      this.spent++;
      return true;
    }
    if (!this.overBudget) {
      this.overBudget = true;
      this.log.push({ objectId, ruleId, outcome: 'budget', trigger: 'signal', playerId: player.id, depth });
    }
    return false;
  }

  private targets(t: ObjectTarget, selfId: string): string[] {
    switch (t.kind) {
      case 'self':
        return [selfId];
      case 'object':
        return this.originals.has(t.id) ? [t.id] : [];
      case 'tag':
        return this.world.objects.filter((o) => o.tags?.includes(t.tag)).map((o) => o.id);
      case 'all':
        return this.world.objects.map((o) => o.id);
    }
  }

  private matiae(who: MatiaTarget, home: SubspaceObject, player: InteractionPlayer): readonly InteractionPlayer[] {
    if (who.kind === 'trigger') return player.id ? [player] : [];
    const everyone = this.clock.players?.length ? this.clock.players : [player];
    if (who.kind === 'room') return everyone;
    return everyone.filter((m) => reachDistance(home, this.world.room, m.position.x, m.position.y, m.position.z, this.ctx.clock) <= who.radius);
  }

  finish(): InteractionResult {
    const ops: WorldOp[] = [];
    for (const [id, o] of this.work) {
      if (JSON.stringify(o) !== JSON.stringify(this.originals.get(id))) ops.push({ op: 'objectUpdate', object: o });
    }
    const ctx = this.ctx;
    if (JSON.stringify(ctx.ambience) !== JSON.stringify(this.world.ambience)) {
      ops.push({ op: 'ambienceSet', ambience: ctx.ambience, fade: ctx.ambienceFade, ...(ctx.cameraInstant ? { cameraInstant: true as const } : {}) });
    }
    if (ctx.spawn && JSON.stringify(ctx.spawn) !== JSON.stringify(this.world.spawn)) ops.push({ op: 'spawnSet', spawn: ctx.spawn });
    for (const name of ctx.changedVars) {
      const value = ctx.vars[name];
      if (value !== undefined) ops.push({ op: 'varSet', name, value });
    }
    const playerVars: PlayerVarChange[] = [];
    for (const [playerId, pv] of this.pvars) for (const name of pv.changed) playerVars.push({ playerId, name, value: pv.vars[name]! });
    return { ops, fx: ctx.fx, firedRules: this.fired, paused: this.paused, log: this.log, spent: this.spent, playerVars, prompts: ctx.prompts, cancels: [...ctx.cancels], items: [...ctx.items].map(([playerId, item]) => ({ playerId, item })), spawns: ctx.spawns, deletes: [...ctx.deletes], achievements: ctx.achievements, npcSignals: this.npcSignals, npcGoto: ctx.npcGoto, ownSpawns: [...ctx.ownSpawns].map(([playerId, spawn]) => ({ playerId, spawn })) };
  }
}

/**
 * Runs every rule the events set off, and every rule their signals set off in turn. Pure: returns
 * the world ops and effects instead of touching any state, so the authority decides what is committed.
 */
export function runLogic(world: LogicWorld, events: LogicEvent[], clock: LogicClock): InteractionResult {
  const run = new Run(world, clock);
  for (const ev of events) run.push(ev);
  run.drain();
  return run.finish();
}

/** Picks a paused rule up where its `wait` left it, against the world as it is now. */
export function continueLogic(world: LogicWorld, chain: PausedChain, player: InteractionPlayer, clock: LogicClock): InteractionResult {
  const run = new Run(world, clock);
  run.log.push({ objectId: chain.objectId, ruleId: chain.ruleId, outcome: 'resumed', trigger: 'signal', playerId: player.id, depth: chain.depth });
  run.chain(chain.ruleId, chain.key, chain.objectId, chain.actions, player, chain.depth);
  run.drain();
  return run.finish();
}

/**
 * Steps that are no rule's (an NPC's state coming in, an answer in its dialogue), run at `objectId`
 * for the player; `key` stands for a rule's cooldown key (a `wait` among them holds it).
 */
export function runSteps(world: LogicWorld, objectId: string, key: string, label: string, actions: InteractionAction[], player: InteractionPlayer, clock: LogicClock): InteractionResult {
  const run = new Run(world, clock);
  run.chain(label, key, objectId, actions, player, 0);
  run.drain();
  return run.finish();
}

/** Text as a rule would show it at the object for the player ({names} filled in). */
export function textFor(world: LogicWorld, objectId: string, text: string, player: InteractionPlayer, clock: LogicClock): string {
  return text.includes('{') ? new Run(world, clock).filled(objectId, text, player) : text;
}

/** Whether `conditions` pass at the object for the player (an NPC's answer shown or not). */
export function conditionsPass(world: LogicWorld, objectId: string, conditions: readonly InteractionCondition[], player: InteractionPlayer, clock: LogicClock): boolean {
  if (!conditions.length) return true;
  return new Run(world, clock).passes(objectId, conditions, player);
}

// ── one object at a time (the shape the rules had before signals) ──

export interface InteractionInput {
  object: SubspaceObject;
  room: RoomDimensions;
  vars: Readonly<Record<string, VarValue>>;
  ambience: RoomAmbience;
  trigger: TriggerType;
  player: InteractionPlayer;
  now: number;
  cooldowns: Map<string, number>;
  paused?: ReadonlySet<string>;
}

export type ContinueInput = Omit<InteractionInput, 'trigger' | 'now' | 'cooldowns' | 'paused'>;

/** Runs every enabled rule of `object` listening to `trigger`. */
export function runInteraction(input: InteractionInput): InteractionResult {
  const world = { objects: [input.object], room: input.room, vars: input.vars, ambience: input.ambience };
  return runLogic(world, [{ objectId: input.object.id, trigger: input.trigger, player: input.player, depth: 0 }], {
    now: input.now,
    cooldowns: input.cooldowns,
    paused: input.paused,
  });
}

export function continueInteraction(input: ContinueInput, chain: PausedChain): InteractionResult {
  const world = { objects: [input.object], room: input.room, vars: input.vars, ambience: input.ambience };
  return continueLogic(world, chain, input.player, { now: 0, cooldowns: new Map() });
}
