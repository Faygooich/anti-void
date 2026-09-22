import type { EmoteId, Vec3 } from './character';

export type MotionState = 'idle' | 'walk' | 'run' | 'jump';

/** Local Player State: what a client owns about itself — its own Матия's body in the world. */
export interface PlayerState {
  position: Vec3;
  velocity: Vec3;
  /** +1 facing screen-right, -1 facing screen-left. */
  facing: 1 | -1;
  motion: MotionState;
  emote: EmoteId | null;
}

export interface PlayerInfo {
  id: string;
  name: string;
  isOwner: boolean;
  characterId: string;
}

export type ConnectionRole = 'solo' | 'owner' | 'guest';

/** Networked room bookkeeping (not the world itself — that's the shared SubspaceData). */
export interface RoomState {
  code: string;
  role: ConnectionRole;
  selfId: string;
  /** Version of the shared subspace; bumped by the owner on every change. */
  version: number;
  players: PlayerInfo[];
}
