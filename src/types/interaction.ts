import type { AssetId } from './assets';
import type { FogMode, ParticleKind } from './subspace';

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
/** Who sees an ambience action: everyone in the room (and it stays), or only whoever set it off (until they leave). */
export type Audience = 'all' | 'self';
export type VarOp = 'set' | 'add' | 'toggle';

export type InteractionAction =
  /**
   * Over the object, or — `atPoint` — at a point: `relative` measures x/y/z from the object,
   * otherwise from the room's centre on the floor. Older rules have none of these: over the object.
   * `vars` fills `{name}` with the object's or the subspace's variable of that name.
   */
  | { type: 'showText'; text: string; seconds: number; vars?: boolean; atPoint?: boolean; relative?: boolean; x?: number; y?: number; z?: number }
  | { type: 'playAnimation'; mode: 'play' | 'stop' | 'toggle' | 'once' }
  | { type: 'setSprite'; assetId: AssetId | null; frameCount: number }
  | { type: 'setVisibility'; mode: ToggleMode }
  | { type: 'setCollision'; mode: ToggleMode }
  | { type: 'setEnabled'; mode: ToggleMode }
  | { type: 'moveObject'; relative: boolean; x: number; y: number; z: number }
  /** `relative`: x/z measured from the object (older rules: from the room's centre). */
  | { type: 'moveMatia'; x: number; z: number; relative?: boolean }
  | { type: 'playSound'; assetId: AssetId | null; volume: number }
  | { type: 'showImage'; assetId: AssetId | null; seconds: number }
  | { type: 'setLocalVar'; name: string; op: VarOp; value: VarValue }
  | { type: 'setSubspaceVar'; name: string; op: VarOp; value: VarValue }
  | { type: 'openGuestbook' }
  /** A Blinkie: carry the player to another subspace by its @id ("" = not set up yet), or out to the main menu. */
  | { type: 'goToSubspace'; handle: string; customArrival: boolean; x: number; z: number; toMenu?: boolean }
  /** Holds the rest of the rule's actions back for `seconds`. */
  | { type: 'wait'; seconds: number }
  /** Ambience: `fade` seconds to glide into it. `color` null = the sky's colour. */
  | { type: 'setFog'; mode: FogMode; color: string | null; density: number; near: number; fade: number; audience: Audience }
  | { type: 'setLight'; brightness: number; tint: string; vignette: number; fade: number; audience: Audience }
  /** `color` null = the kind's own colour; `texture` null = the kind's own shape. */
  | {
      type: 'setParticles';
      kind: ParticleKind;
      density: number;
      color: string | null;
      speed: number;
      wind: number;
      texture: AssetId | null;
      size: number;
      fade: number;
      audience: Audience;
    }
  /** Takes a personal fog, light and particles off whoever set it off: back to the room's own. */
  | { type: 'resetAmbience'; fade: number }
  /** Turns the object's own light on or off; `color` null keeps its colour. */
  | { type: 'setGlow'; mode: ToggleMode; color: string | null; audience: Audience }
  | { type: 'flash'; color: string; seconds: number; strength: number; audience: Audience }
  | { type: 'lightning'; strikes: number; audience: Audience }
  | { type: 'shake'; strength: number; seconds: number; audience: Audience };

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
