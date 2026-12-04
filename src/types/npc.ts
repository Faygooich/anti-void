import type { CompareOp, ExprPoint, InteractionAction, InteractionCondition, VarValue } from './interaction';

/**
 * An NPC's own logic: what it is busy with (states, each with an activity) and the arrows that
 * take it from one to another. The room's authority runs it; every screen shows the same.
 */

/** Walking at its temperament's walk, or running. */
export type NpcGait = 'walk' | 'run';

/** A patrol's stop: how long it stands there (a random time between the two) and what it plays. */
export interface NpcStop extends ExprPoint {
  pauseMin: number;
  pauseMax: number;
  /** An emote played on arriving; null: none. */
  emote: string | null;
}

export type NpcActivity =
  /** Stands where it is. */
  | { kind: 'stand' }
  /** Strolls about a circle, resting a random while between strolls. */
  | { kind: 'wander'; center: ExprPoint; radius: number; pauseMin: number; pauseMax: number; gait: NpcGait }
  /** Walks its stops in order, round and round or there and back. */
  | { kind: 'patrol'; stops: NpcStop[]; mode: 'loop' | 'pingpong'; gait: NpcGait }
  /**
   * Keeps `distance` from a player: the one who set it going, else the nearest one it notices.
   * `notice`: how far it sees a player (m); without it, it sees anyone in the room. It stops
   * when nobody is within it, so it works as a starting state too.
   */
  | { kind: 'follow'; distance: number; gait: NpcGait; notice?: number }
  /** Sits or lies: where it is, or on an object (walking up to it first). */
  | { kind: 'sit'; pose: 'sit' | 'lie'; objectId: string | null; gait: NpcGait }
  /** Walks to one point and stays there («Дошёл» fires). A point made of sums (the player's place) is followed as it moves. */
  | { kind: 'goTo'; point: ExprPoint; gait: NpcGait };

export type NpcActivityKind = NpcActivity['kind'];

export interface NpcState {
  id: string;
  name: string;
  /** Where its card lies in the logic editor, px. */
  at: { x: number; y: number };
  activity: NpcActivity;
  /** Steps run on coming into it (the same steps as a rule's). */
  onEnter: InteractionAction[];
  /** Turns to the nearest Матия within `lookRadius` while standing. */
  lookAtPlayer: boolean;
  lookRadius: number;
}

/** What takes an NPC along an arrow. */
export type NpcWhen =
  | { type: 'playerNear'; radius: number }
  | { type: 'playerLeft'; radius: number }
  | { type: 'click' }
  | { type: 'interact' }
  /** Its walk (goTo, sit on an object) is over. */
  | { type: 'arrived' }
  | { type: 'after'; seconds: number }
  | { type: 'signal'; name: string }
  /** A subspace's or its own variable compares so. */
  | { type: 'var'; scope: 'subspace' | 'local'; name: string; op: CompareOp; value: VarValue }
  /** «в чч:мм по Москве». */
  | { type: 'clock'; hours: number; minutes: number }
  /** Someone finished one of its dialogues (closed it, or it ran to its end). */
  | { type: 'dialogueEnd'; dialogue: string };

export type NpcWhenType = NpcWhen['type'];

export interface NpcTransition {
  id: string;
  /** A state's id, or 'any': from whatever it is busy with. */
  from: string;
  to: string;
  when: NpcWhen;
}

/** A player's answer to a line: shown only when its conditions pass; its steps run, then it goes on. */
export interface NpcAnswer {
  id: string;
  text: string;
  conditions: InteractionCondition[];
  actions: InteractionAction[];
  /** The line it leads to; null: the talk is over. */
  next: string | null;
  /** A state the NPC goes into on it; null: it stays busy as it was. */
  toState: string | null;
}

/** What the NPC says, typed out letter by letter in the player's card (and in a bubble over its head). */
export interface NpcLine {
  id: string;
  text: string;
  /** An emote it plays saying it; null: none. */
  emote: string | null;
  /** A picture over the card while this line is on; null or missing: none. */
  image?: string | null;
  answers: NpcAnswer[];
  /** A line without answers: the button's words ("" = «Дальше», or «Пока» at the end) and where it leads. */
  button: string;
  next: string | null;
}

/** A talk: lines and the answers between them, from `start`. Started by the «Начать диалог» step. */
export interface NpcDialogue {
  id: string;
  name: string;
  start: string;
  lines: NpcLine[];
}

export interface NpcBrain {
  states: NpcState[];
  /** The state it starts in (and goes back to when the room wakes with a state it no longer has). */
  start: string;
  transitions: NpcTransition[];
  dialogues: NpcDialogue[];
}

/** What it is doing now, kept with the room: a late joiner sees it sitting, the room wakes where it slept. */
export interface NpcLive {
  state: string;
  /** When it came into the state, authority ms. */
  since: number;
  /** The player who set the state going (whom «follow» follows, whose place `{player.pos.x}` is). */
  by?: string;
  /** Where a walk to a point made of sums is heading now (it goes again when the point moves). */
  goal?: { x: number; z: number };
  /** walk: on its way somewhere; rest: standing between walks (until `until`); done: arrived, nothing more to do. */
  phase: 'walk' | 'rest' | 'done';
  until?: number;
  /** A patrol's stop it is at or going to, and which way it goes along them (pingpong). */
  step?: number;
  back?: boolean;
  /** Holding a pose (sitting or lying) where it is. */
  pose?: 'sit' | 'lie';
  /** Talking: stands still, turned to this player (the first of those it talks with). */
  talk?: string;
}
