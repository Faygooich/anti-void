import type { AssetId } from './assets';

/** Values stored in local (per object) and subspace-wide variables. */
export type VarValue = number | boolean | string;

export type InteractionTrigger =
  | { type: 'click' }
  | { type: 'interact' }
  | { type: 'touch' }
  | { type: 'proximity'; radius: number }
  | { type: 'enterArea'; radius: number }
  | { type: 'leaveArea'; radius: number };

export type TriggerType = InteractionTrigger['type'];

export type CompareOp = 'eq' | 'neq' | 'gt' | 'lt' | 'gte' | 'lte';
export type VarScope = 'local' | 'subspace';
export type PlayerStateKind = 'moving' | 'standing' | 'owner' | 'guest';

export type InteractionCondition =
  | { type: 'always' }
  | { type: 'playerState'; state: PlayerStateKind }
  | { type: 'objectEnabled' }
  | { type: 'objectDisabled' }
  | { type: 'variable'; scope: VarScope; name: string; op: CompareOp; value: VarValue }
  | { type: 'distance'; op: 'lt' | 'gt'; value: number };

export type ConditionType = InteractionCondition['type'];

export type ToggleMode = 'on' | 'off' | 'toggle';
export type VarOp = 'set' | 'add' | 'toggle';

export type InteractionAction =
  | { type: 'showText'; text: string; seconds: number }
  | { type: 'playAnimation'; mode: 'play' | 'stop' | 'toggle' | 'once' }
  | { type: 'setSprite'; assetId: AssetId | null; frameCount: number }
  | { type: 'setVisibility'; mode: ToggleMode }
  | { type: 'setCollision'; mode: ToggleMode }
  | { type: 'setEnabled'; mode: ToggleMode }
  | { type: 'moveObject'; relative: boolean; x: number; y: number; z: number }
  | { type: 'moveMatia'; x: number; z: number }
  | { type: 'playSound'; assetId: AssetId | null; volume: number }
  | { type: 'showImage'; assetId: AssetId | null; seconds: number }
  | { type: 'setLocalVar'; name: string; op: VarOp; value: VarValue }
  | { type: 'setSubspaceVar'; name: string; op: VarOp; value: VarValue }
  | { type: 'openGuestbook' }
  /** A Blinkie: carry the player to another subspace by its @id ("" = not set up yet). */
  | { type: 'goToSubspace'; handle: string; customArrival: boolean; x: number; z: number }
  /** Holds the rest of the rule's actions back for `seconds`. */
  | { type: 'wait'; seconds: number };

export type ActionType = InteractionAction['type'];

/** Trigger → Conditions (all must pass) → Actions (run in order). Pure JSON, never code. */
export interface InteractionRule {
  id: string;
  enabled: boolean;
  trigger: InteractionTrigger;
  conditions: InteractionCondition[];
  actions: InteractionAction[];
  /** Minimum seconds between two firings of this rule. */
  cooldown: number;
}
