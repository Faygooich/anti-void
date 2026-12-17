import type { Activity, EmoteId, Vec3 } from './character';

export type MotionState = 'idle' | 'walk' | 'run' | 'jump';

/** Local Player State: what a client owns about itself — its own Матия's body in the world. */
export interface PlayerState {
  position: Vec3;
  velocity: Vec3;
  /** +1 facing screen-right, -1 facing screen-left. */
  facing: 1 | -1;
  motion: MotionState;
  emote: EmoteId | null;
  /** The emote is a rule's: no loop is held under it. */
  solo?: boolean;
  /** Its key is held down: the emote plays again each time it ends. */
  rep?: boolean;
  /** The admin's /size: how many times bigger the Матия is drawn (absent = 1). */
  scale?: number;
  /** What the player is busy with in the interface (absent = nothing): the Матия plays its loop for it. */
  activity?: Activity;
  /** Sitting on this object (by id), drawn over it for everyone (a rule's «Сесть или лечь здесь»). */
  over?: string;
}

/**
 * `owner` created the subspace; `admin` is server staff (the owner's powers in every subspace);
 * `editor` may change the world; `guest` only visits.
 */
export type PlayerRole = 'owner' | 'admin' | 'editor' | 'guest';

/** Owner and staff: may change settings and moderate. */
export const canManage = (role: PlayerRole): boolean => role === 'owner' || role === 'admin';

export interface PlayerInfo {
  /** Account id on the server — stable across devices and sessions. */
  id: string;
  /** The Матия's name. */
  name: string;
  /** Account login, shown as @username. */
  username: string;
  role: PlayerRole;
  characterId: string;
  /** Server staff (admin or moderator), vouched for by the server. */
  rank?: 'admin' | 'moderator';
  /** The admin went invisible (/hide): only staff get this player at all, and see this mark. */
  hidden?: boolean;
}
