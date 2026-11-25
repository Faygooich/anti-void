import type { ActionType, ConditionType, InteractionAction, InteractionRule, TriggerType } from '../types/interaction';
import { ACTION_ADDRESSING } from './actions';

/**
 * What the simple editor offers in its rules: no variables, signals, achievements, menus, copies
 * or walking routes, and steps aim only at this object or another one. A rule built from these
 * alone is edited right in the object's card; any other shows as its sentence there.
 */
export const SIMPLE_TRIGGERS: readonly TriggerType[] = ['click', 'interact', 'touch', 'zone', 'roomStart', 'every', 'clock'];

export const SIMPLE_CONDITIONS: readonly ConditionType[] = ['always', 'chance', 'distance', 'objectEnabled', 'objectDisabled', 'holdsItem'];

export const SIMPLE_ACTIONS: readonly ActionType[] = [
  // the object
  'setVisibility', 'setEnabled', 'setCollision', 'setGlow', 'playAnimation', 'setSprite', 'moveObject', 'showText', 'playSound', 'turnObject', 'resizeObject', 'fadeObject', 'setLoopSound',
  // the Матия
  'moveMatia', 'sitOn', 'matiaEmote', 'freezePlayer', 'lookAt', 'giveItem', 'takeItem',
  // the screen and the air of the room
  'flash', 'lightning', 'shake', 'showImage', 'setFog', 'setLight', 'setParticles', 'resetAmbience', 'setCamera',
  // elsewhere
  'goToSubspace', 'openGuestbook',
  // a pause between steps
  'wait',
];

const triggers = new Set(SIMPLE_TRIGGERS);
const conditions = new Set(SIMPLE_CONDITIONS);
const actions = new Set(SIMPLE_ACTIONS);

function simpleAction(a: InteractionAction): boolean {
  if (!actions.has(a.type)) return false;
  if (ACTION_ADDRESSING[a.type] !== 'object' || !a.target) return true;
  return a.target.kind === 'self' || a.target.kind === 'object';
}

/** Whether the simple editor can show this rule's card (or only its sentence). */
export function isSimpleRule(rule: InteractionRule): boolean {
  return (
    triggers.has(rule.trigger.type) &&
    !rule.sharedCooldown &&
    rule.conditions.every((c) => conditions.has(c.type)) &&
    rule.actions.every(simpleAction) &&
    (rule.else ?? []).every(simpleAction)
  );
}
