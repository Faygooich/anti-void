import type { Fx, WorldOp } from '../core/ops';
import type { InteractionAction, InteractionCondition, TriggerType, VarValue } from '../types/interaction';
import type { RoomAmbience, RoomDimensions, SubspaceObject } from '../types/subspace';
import { ACTIONS } from './actions';
import { CONDITIONS } from './conditions';
import { objectFloorPosition, type ActionContext, type ConditionContext, type InteractionPlayer } from './context';

export interface InteractionInput {
  object: SubspaceObject;
  room: RoomDimensions;
  vars: Readonly<Record<string, VarValue>>;
  ambience: RoomAmbience;
  trigger: TriggerType;
  player: InteractionPlayer;
  /** Seconds; used for per-rule cooldowns. */
  now: number;
  /** Last firing time per `ruleId:playerId`. Mutated. */
  cooldowns: Map<string, number>;
  /** `ruleId:playerId` of rules still waiting on a pause — they don't fire again until done. */
  paused?: ReadonlySet<string>;
}

/** The rest of a rule held back by a `wait` action, for the authority to run after `delay` seconds. */
export interface PausedChain {
  /** `ruleId:playerId`. */
  key: string;
  ruleId: string;
  delay: number;
  actions: InteractionAction[];
}

export interface InteractionResult {
  ops: WorldOp[];
  fx: Fx[];
  firedRules: string[];
  paused: PausedChain[];
}

/**
 * The shortest pause between two firings of a rule by one player, whatever the rule says: with
 * a cooldown of 0 a held-down or hammered key would otherwise fire it as fast as the key repeats,
 * stacking sounds, flashes and world changes until the room lags.
 */
export const MIN_RULE_COOLDOWN = 0.25;

export type ContinueInput = Omit<InteractionInput, 'trigger' | 'now' | 'cooldowns' | 'paused'>;

// The registries are keyed by the discriminant, so these casts only re-join what TS splits apart.
function evaluate(c: InteractionCondition, ctx: ConditionContext): boolean {
  const handler = CONDITIONS[c.type] as { evaluate(c: InteractionCondition, ctx: ConditionContext): boolean };
  return handler.evaluate(c, ctx);
}

function execute(a: InteractionAction, ctx: ActionContext): void {
  const handler = ACTIONS[a.type] as { execute(a: InteractionAction, ctx: ActionContext): void };
  handler.execute(a, ctx);
}

function createContext(input: ContinueInput): ActionContext {
  const { object, player } = input;
  const floor = objectFloorPosition(object, input.room);
  return {
    object: structuredClone(object),
    vars: { ...input.vars },
    player,
    distance: Math.hypot(player.position.x - floor.x, player.position.z - floor.z),
    changedVars: new Set(),
    fx: [],
    ambience: structuredClone(input.ambience),
    ambienceFade: 0,
    room: input.room,
  };
}

/** Runs `actions` in order up to the first `wait`; whatever follows it goes to `paused`. */
function runChain(ruleId: string, key: string, actions: InteractionAction[], ctx: ActionContext, paused: PausedChain[]): void {
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i]!;
    if (action.type === 'wait') {
      paused.push({ key, ruleId, delay: action.seconds, actions: actions.slice(i + 1) });
      return;
    }
    execute(action, ctx);
  }
}

function finish(input: ContinueInput, ctx: ActionContext, firedRules: string[], paused: PausedChain[]): InteractionResult {
  const ops: WorldOp[] = [];
  if (JSON.stringify(ctx.object) !== JSON.stringify(input.object)) ops.push({ op: 'objectUpdate', object: ctx.object });
  if (JSON.stringify(ctx.ambience) !== JSON.stringify(input.ambience)) ops.push({ op: 'ambienceSet', ambience: ctx.ambience, fade: ctx.ambienceFade });
  for (const name of ctx.changedVars) {
    const value = ctx.vars[name];
    if (value !== undefined) ops.push({ op: 'varSet', name, value });
  }
  return { ops, fx: ctx.fx, firedRules, paused };
}

/**
 * Runs every enabled rule of `object` listening to `trigger`. Pure: returns the world ops and
 * effects instead of touching any state, so the authority decides what is committed.
 */
export function runInteraction(input: InteractionInput): InteractionResult {
  const { object, trigger, player, now, cooldowns } = input;
  const ctx = createContext(input);
  const firedRules: string[] = [];
  const paused: PausedChain[] = [];

  for (const rule of object.rules) {
    if (!rule.enabled || rule.trigger.type !== trigger) continue;
    const key = `${rule.id}:${player.id}`;
    if (input.paused?.has(key)) continue;
    const last = cooldowns.get(key);
    if (last !== undefined && now - last < Math.max(MIN_RULE_COOLDOWN, rule.cooldown)) continue;
    if (!rule.conditions.every((c) => evaluate(c, ctx))) continue;
    cooldowns.set(key, now);
    firedRules.push(rule.id);
    runChain(rule.id, key, rule.actions, ctx, paused);
  }

  if (!firedRules.length) return { ops: [], fx: [], firedRules, paused };
  return finish(input, ctx, firedRules, paused);
}

/** Picks a paused rule up where its `wait` left it, against the world as it is now. */
export function continueInteraction(input: ContinueInput, chain: PausedChain): InteractionResult {
  const ctx = createContext(input);
  const paused: PausedChain[] = [];
  runChain(chain.ruleId, chain.key, chain.actions, ctx, paused);
  return finish(input, ctx, [chain.ruleId], paused);
}
