import type { WindowLook } from '../model/look';
import type { AssetId } from './assets';
import type { FogMode, ParticleKind, RoomCamera } from './subspace';

/** Values stored in local (per object) and subspace-wide variables. */
export type VarValue = number | boolean | string;

export type ZoneShape = 'circle' | 'rect';
export type ZoneEdge = 'in' | 'out';

/**
 * A zone around the object: a cylinder of `radius`, or a `w` × `d` box turned by `yaw`. It stands
 * on the object's floor spot, moved by `offset` (room axes, y up from the object's own height), and
 * rises `height` metres; without a height it goes on up for ever, as zones always did. Rules from
 * before zones (proximity, enter/leave area) are read as such endless circles.
 */
export interface Zone {
  shape: ZoneShape;
  radius: number;
  w: number;
  d: number;
  height?: number;
  offset?: { x: number; y: number; z: number };
  /** Degrees about the vertical, for a box. */
  yaw?: number;
}

export type InteractionTrigger =
  | { type: 'click' }
  | { type: 'interact' }
  | { type: 'touch' }
  | ({ type: 'zone'; edge: ZoneEdge } & Zone)
  /** Another rule sent this signal to the object (the player who started the chain comes with it). */
  | { type: 'signal'; name: string }
  /** A player within `radius` wrote one of `words` (comma separated) in the chat. */
  | { type: 'chat'; words: string; radius: number }
  /** The room came to life: loaded on the server (or opened by its host), nobody needed. */
  | { type: 'roomStart' }
  /** Every `seconds` while the room is alive (nobody sets it off). */
  | { type: 'every'; seconds: number }
  /** Every day at `hour`:`minute`, Moscow time; caught up when the room was asleep at that moment. */
  | { type: 'clock'; hour: number; minute: number }
  /** A variable changed (a player's: that player set it off). `local`: this object's own. */
  | { type: 'varChanged'; scope: VarScope; name: string }
  /** Someone came into the subspace, or left it. */
  | { type: 'playerJoin' }
  | { type: 'playerLeave' }
  /** A player holding a thing pressed E at the object (`item` "" = any thing). */
  | { type: 'useItem'; item: string }
  /** A player threw away a thing (key G, «Выкинуть»; `item` "" = any thing). */
  | { type: 'itemDropped'; item: string }
  /** The object (an NPC) finished walking its route or reached its point. */
  | { type: 'arrived' };

/** How a smooth change runs: evenly, easing in and out, speeding up, slowing down, or with a bounce at the end. */
export type Ease = 'linear' | 'smooth' | 'in' | 'out' | 'bounce';

/** A point on the floor, metres. */
export interface FloorPoint {
  x: number;
  z: number;
}

/** A number, or a sum in braces that comes out a number when it is used: `{Random(1, 5)}`, `{player.pos.x} + 1`. */
export type Expr = number | string;

/** A point on the floor whose coordinates may be sums: where a player stands now (`{player.pos.x}`), a variable. */
export interface ExprPoint {
  x: Expr;
  z: Expr;
}

export type TriggerType = InteractionTrigger['type'];

/** Which objects an action works on. Without one: the rule's own object. An object may be a group: the step acts on it whole. */
export type ObjectTarget =
  | { kind: 'self' }
  | { kind: 'object'; id: string }
  | { kind: 'tag'; tag: string }
  /** Every object in the room (signals only). */
  | { kind: 'all' };

/** Which Матии an action works on. Without one: whoever set the rule off. */
export type MatiaTarget = { kind: 'trigger' } | { kind: 'near'; radius: number } | { kind: 'room' };

/** `contains`: the text holds the other text (case does not matter). */
export type CompareOp = 'eq' | 'neq' | 'gt' | 'lt' | 'gte' | 'lte' | 'contains';
/** Where a variable lives: on the object (`local`), in the subspace, or on each player in the subspace. */
/** group: the nearest group's (a group's own rules: its own), as {group.x} in words. */
export type VarScope = 'local' | 'subspace' | 'player' | 'group';

/**
 * A variable as the owner declared it in the room's list: rules pick names from here instead of
 * typing them, so a typo can't make a second variable. `remember` (players only): kept between visits.
 */
export interface VarDef {
  name: string;
  scope: VarScope;
  initial: VarValue;
  description?: string;
  remember?: boolean;
}

/** Another variable whose value a step takes instead of a typed one. */
export interface VarRef {
  scope: VarScope;
  name: string;
}
/** `crew`: on the subspace's list of staff (a barista behind the counter). */
export type PlayerStateKind = 'moving' | 'standing' | 'owner' | 'guest' | 'crew';

/** A thing a Матия holds in its hand or wears on its head: one at a time; gone when it leaves the subspace. */
export interface HeldItem {
  name: string;
  image: AssetId | null;
  /** The player may throw it away themselves (key G). */
  droppable: boolean;
  /** Worn on the head instead of held in the hand. */
  onHead?: boolean;
  /** The picture is pixel art: kept sharp. */
  pixelArt?: boolean;
  /** On the head, stacked: the things under this one, the lowest first (this one is the top). */
  under?: WornItem[];
}

/** One thing of a stack on the head, under its top. */
export type WornItem = Pick<HeldItem, 'name' | 'image' | 'droppable' | 'pixelArt'>;

/** Where "Дать предмет" puts the thing. */
export type ItemSlot = 'hand' | 'head';

/** How a sitting Матия draws against its seat: over it, or by distance like everything else. */
export type SeatLayer = 'over' | 'auto';

type ConditionBody =
  | { type: 'always' }
  | { type: 'playerState'; state: PlayerStateKind }
  | { type: 'objectEnabled' }
  | { type: 'objectDisabled' }
  /** The object is an NPC busy with this state (by id) now. */
  | { type: 'npcState'; state: string }
  /** `useVar`: compare with the variable `from` instead of `value`. */
  | { type: 'variable'; scope: VarScope; name: string; op: CompareOp; value: VarValue; useVar?: boolean; from?: VarRef }
  | { type: 'distance'; op: 'lt' | 'gt'; value: number }
  /** Passes this often, percent. */
  | { type: 'chance'; percent: number }
  /** The player holds a thing (named `item`; "" = anything). */
  | { type: 'holdsItem'; item: string }
  /** The player has already earned this subspace's achievement (by its id). */
  | { type: 'hasAchievement'; achievement: string };

/** `not`: the condition passes when it is false. */
export type InteractionCondition = ConditionBody & { not?: boolean };

export type ConditionType = InteractionCondition['type'];

export type ToggleMode = 'on' | 'off' | 'toggle';
/** Whose spawn point «Изменить точку спавна» moves (see its step). */
export type SpawnMode = 'room' | 'player' | 'reset';
/** Who sees an ambience action: everyone in the room (and it stays), or only whoever set it off (until they leave). */
export type Audience = 'all' | 'self';
/** `random`: a whole number from `value` to `max`. */
export type VarOp = 'set' | 'add' | 'sub' | 'mul' | 'toggle' | 'random';

/** One choice of a menu: what it says, its price (any text), a picture, and the signal it sends. */
export interface MenuButton {
  label: string;
  price: string;
  image: AssetId | null;
  signal: string;
}

type ActionBody =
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
  /** `seconds` > 0: glides there (with `ease`) instead of jumping. */
  | { type: 'moveObject'; relative: boolean; x: number; y: number; z: number; seconds?: number; ease?: Ease }
  /** Turns the object (degrees; added to its turn when `relative`). */
  | { type: 'turnObject'; relative: boolean; degrees: number; tiltX?: number; tiltZ?: number; turnCollider?: boolean; seconds: number; ease: Ease }
  /** Sizes the object: `scale` is the new size, or a factor when `multiply`. */
  | { type: 'resizeObject'; multiply: boolean; scale: number; seconds: number; ease: Ease }
  /** How see-through the object is: 1 solid, 0 gone. */
  | { type: 'fadeObject'; opacity: number; seconds: number; ease: Ease }
  /** Walks (an NPC) or slides the object along the points, `speed` metres a second; `loop` goes round. */
  | { type: 'walkRoute'; points: FloorPoint[]; loop: boolean; speed: number }
  /** Walks to one point (from this object when `relative`). */
  | { type: 'walkTo'; relative: boolean; x: number; z: number; speed: number }
  /** Stops a walk where the object is now. */
  | { type: 'stopWalking' }
  /** The object (an NPC Матия) plays an emote. */
  | { type: 'npcEmote'; emote: string }
  /** An NPC starts one of its dialogues with the player (see NpcDialogue). */
  | { type: 'startDialogue'; dialogue: string }
  /** An NPC goes into one of its states (by id), whatever its arrows say. */
  | { type: 'setNpcState'; state: string }
  /** `relative`: x/z measured from the object (older rules: from the room's centre). */
  | { type: 'moveMatia'; x: number; z: number; /** Height above the floor, metres; none = on the floor (she falls from there). */ y?: number; relative?: boolean }
  /**
   * Moves the spawn point: `room` the subspace's own (as if the owner moved it in the editor),
   * `player` one of the player who set it off (kept with their account, like a checkpoint),
   * `reset` drops that player's own, so they come in at the room's again. x/z/y/relative as moveMatia's.
   */
  | { type: 'setSpawn'; mode: SpawnMode; x: number; z: number; y?: number; relative?: boolean }
  | { type: 'playSound'; assetId: AssetId | null; volume: number }
  /** `size`: percent of the uploaded picture's own size (older rules: 100); the window still caps it. `offsetX/Y`: percent of the window's width/height from the middle (older rules: 0). */
  | { type: 'showImage'; assetId: AssetId | null; seconds: number; size?: number; offsetX?: number; offsetY?: number; caption?: string; captionFont?: string; captionColor?: string | null }
  /**
   * Changes a variable of the object, the subspace or the player (older rules' setLocalVar and
   * setSubspaceVar are read as this). `useVar`: the value comes from the variable `from`.
   */
  | { type: 'setVar'; scope: VarScope; name: string; op: VarOp; value: VarValue; max?: number; useVar?: boolean; from?: VarRef }
  /** A menu at the bottom of the screen; each button signals the object that showed it. */
  /** `speaker`: a line of an NPC: the text shows over this object too, and the box carries its name. */
  /** `image`: a picture over the window, as in a visual novel: it comes and goes with the window. */
  | { type: 'showMenu'; title: string; text: string; buttons: MenuButton[]; speaker?: boolean; look?: WindowLook; image?: AssetId | null; imageSize?: number; imageOffsetX?: number; imageOffsetY?: number }
  /** Asks the player to type something: the answer goes into a variable, then `signal` goes to this object. */
  | { type: 'askPlayer'; text: string; scope: VarScope; name: string; signal: string; look?: WindowLook; image?: AssetId | null }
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
  /**
   * «Сменить камеру»: everyone's camera (the room's own, for good) or only whoever set it off (until
   * they leave). `camera` null = back to the room's camera. `instant`: cut instead of gliding.
   */
  | { type: 'setCamera'; camera: RoomCamera | null; instant: boolean; audience: Audience }
  /** Turns the object's own light on or off; `color` null keeps its colour. */
  | { type: 'setGlow'; mode: ToggleMode; color: string | null; audience: Audience }
  | { type: 'flash'; color: string; seconds: number; strength: number; audience: Audience }
  | { type: 'lightning'; strikes: number; audience: Audience }
  | { type: 'shake'; strength: number; seconds: number; audience: Audience }
  /** Sets off the `signal` rules named `name` of the target objects. */
  | { type: 'sendSignal'; name: string }
  /** Runs the steps after it `times` times over (pauses among them included). */
  | { type: 'repeat'; times: number }
  /** Of the next `count` steps, runs one, picked at random; the others are skipped. */
  | { type: 'oneOf'; count: number }
  /** Stops the pauses still waiting in the target objects' rules (the guest left: the order is off). */
  | { type: 'cancelWaits' }
  /** Gives the Матия's player one of the subspace's achievements (once: a second time does nothing). */
  | { type: 'giveAchievement'; achievement: string }
  /**
   * A small panel at the top of the screen: a variable's value after `label` ("Кофе: 3"), a text
   * (its {…} kept up to date), a countdown from `seconds`, or a bar filling up over `seconds`. A
   * variable or a text with `seconds` 0 stays until "Убрать индикатор". `key` is its own id, made
   * with the step (older rules: a typed name); showing it again replaces it.
   */
  | { type: 'showHud'; key: string; label: string; mode: HudMode; seconds: number; audience: Audience; var?: VarRef }
  /** Takes the indicator `key` away, or every one (`key` "*"). */
  | { type: 'hideHud'; key: string; audience: Audience }
  /** Switches the object's looping sound on or off. */
  | { type: 'setLoopSound'; mode: ToggleMode }
  /**
   * Puts a thing in the hand or on the head (instead of whatever was there); older steps: the hand.
   * `stack`: on the head, it goes on top of the things already there (up to LIMITS.maxItemStack).
   */
  | { type: 'giveItem'; name: string; image: AssetId | null; droppable: boolean; slot?: ItemSlot; pixelArt?: boolean; stack?: boolean }
  /** Takes the thing out of the hand (`item` "" = whatever it is; otherwise only that one). */
  | { type: 'takeItem'; item: string }
  /**
   * A temporary copy of the object `template` at a point (measured from this object when
   * `relative`): it lives `minutes`, then is gone; never saved with the world.
   */
  | { type: 'spawnCopy'; template: string; relative: boolean; x: number; y: number; z: number; minutes: number }
  /** Removes the target objects if they are temporary copies (the template and other objects stay). */
  | { type: 'deleteCopy' }
  /**
   * The Матия sits (or lies) on this object, at its spot, facing `facing` (+1 right, -1 left, 0 as
   * it was); it gets up when its player walks.
   */
  | {
      type: 'sitOn';
      pose: 'sit' | 'lie';
      facing: number;
      /** Its own seat point instead of the object's spot on the floor: x/y/z from the object when `relative` (else from the room's centre). */
      atPoint?: boolean;
      relative?: boolean;
      x?: number;
      y?: number;
      z?: number;
      /** `over` (or absent): the sitting Матия draws over the object it sits on; `auto`: by distance, as everything else. */
      layer?: SeatLayer;
    }
  /** The Матия plays an emote (any, e.g. «Попить»), or busies itself (`activity`) for `seconds`. */
  | { type: 'matiaEmote'; emote: string; activity: '' | 'build' | 'write' | 'read' | 'type'; seconds: number }
  /** The player can't move for `seconds` (a cutscene). */
  | { type: 'freezePlayer'; seconds: number }
  /** The player's camera turns to look at this object. */
  | { type: 'lookAt' };

export type HudMode = 'variable' | 'text' | 'countdown' | 'progress';

/**
 * `target`: the objects an object action works on (its own object when missing); `who`: the
 * Матии a Матия action works on (whoever set the rule off when missing). Each action reads only
 * the one that applies to it.
 */
export type InteractionAction = ActionBody & { target?: ObjectTarget; who?: MatiaTarget };

export type ActionType = InteractionAction['type'];

/**
 * Trigger → Conditions → Actions (run in order), or the `else` actions when the conditions fail.
 * Pure JSON, never code. Fields added later are optional: older rules read as they always did.
 */
export interface InteractionRule {
  id: string;
  enabled: boolean;
  /** The owner's own name for it, shown in the editor and the log. */
  name?: string;
  trigger: InteractionTrigger;
  /** `all` (the default): every condition must pass; `any`: one is enough. */
  match?: 'all' | 'any';
  conditions: InteractionCondition[];
  actions: InteractionAction[];
  /** Run instead of `actions` when the conditions fail. */
  else?: InteractionAction[];
  /** Minimum seconds between two firings of this rule. */
  cooldown: number;
  /** The cooldown (and a running pause) holds for everyone, not only for whoever set it off. */
  sharedCooldown?: boolean;
}
