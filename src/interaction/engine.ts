import type { Fx, WorldOp } from '../core/ops';
import type { InteractionAction, InteractionCondition, TriggerType, VarValue } from '../types/interaction';
import type { RoomDimensions, SubspaceObject } from '../types/subspace';
import { ACTIONS } from './actions';
import { CONDITIONS } from './conditions';
import { objectFloorPosition, type ActionContext, type ConditionContext, type InteractionPlayer } from './context';

export interface InteractionInput {
  object: SubspaceObject;
  room: RoomDimensions;
  vars: Readonly<Record<string, VarValue>>;
  trigger: TriggerType;
  player: InteractionPlayer;
  /** Seconds; used for per-rule cooldowns. */
  now: number;
  /** Last firing time per `ruleId:playerId`. Mutated. */
  cooldowns: Map<string, number>;
}

export interface InteractionResult {
  ops: WorldOp[];
  fx: Fx[];
  firedRules: string[];
}

// The registries are keyed by the discriminant, so these casts only re-join what TS splits apart.
function evaluate(c: InteractionCondition, ctx: ConditionContext): boolean {
  const handler = CONDITIONS[c.type] as { evaluate(c: InteractionCondition, ctx: ConditionContext): boolean };
  return handler.evaluate(c, ctx);
}

function execute(a: InteractionAction, ctx: ActionContext): void {
  const handler = ACTIONS[a.type] as { execute(a: InteractionAction, ctx: ActionContext): void };
  handler.execute(a, ctx);
}

/**
 * Runs every enabled rule of `object` listening to `trigger`. Pure: returns the world ops and
 * effects instead of touching any state, so the authority decides what is committed.
 */
export function runInteraction(input: InteractionInput): InteractionResult {
  const { object, trigger, player, now, cooldowns } = input;
  const floor = objectFloorPosition(object, input.room);
  const distance = Math.hypot(player.position.x - floor.x, player.position.z - floor.z);
  const ctx: ActionContext = {
    object: structuredClone(object),
    vars: { ...input.vars },
    player,
    distance,
    changedVars: new Set(),
    fx: [],
  };
  const firedRules: string[] = [];

  for (const rule of object.rules) {
    if (!rule.enabled || rule.trigger.type !== trigger) continue;
    const key = `${rule.id}:${player.id}`;
    const last = cooldowns.get(key);
    if (last !== undefined && now - last < rule.cooldown) continue;
    if (!rule.conditions.every((c) => evaluate(c, ctx))) continue;
    cooldowns.set(key, now);
    firedRules.push(rule.id);
    for (const action of rule.actions) execute(action, ctx);
  }

  const ops: WorldOp[] = [];
  if (firedRules.length && JSON.stringify(ctx.object) !== JSON.stringify(object)) ops.push({ op: 'objectUpdate', object: ctx.object });
  for (const name of ctx.changedVars) {
    const value = ctx.vars[name];
    if (value !== undefined) ops.push({ op: 'varSet', name, value });
  }
  return { ops, fx: ctx.fx, firedRules };
}
