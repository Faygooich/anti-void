import type { SpriteSheet } from './assets';
import type { Vec2, Vec3 } from './character';
import type { InteractionRule, VarValue } from './interaction';

export const WALL_IDS = ['north', 'east', 'south', 'west'] as const;
export type WallId = (typeof WALL_IDS)[number];
/** Room surfaces that can occlude the view (and fade out). */
export type SurfaceId = WallId | 'floor' | 'ceiling';

export interface ObjectAnimation {
  playing: boolean;
  loop: boolean;
}

interface SubspaceObjectBase {
  id: string;
  name: string;
  sprite: SpriteSheet;
  /** World size of one frame at scale 1, metres. */
  size: { w: number; h: number };
  scale: number;
  flipX: boolean;
  /** Degrees. Wall objects rotate within the wall; spatial ones around the vertical axis. */
  rotation: number;
  visible: boolean;
  /** Generic on/off state used by conditions ("объект включён"). */
  enabled: boolean;
  animation: ObjectAnimation;
  rules: InteractionRule[];
  localVars: Record<string, VarValue>;
}

/** Hangs on a wall like a poster: lies in the wall plane, never billboards. */
export interface WallObject extends SubspaceObjectBase {
  kind: 'wall';
  wallId: WallId;
  /** Position of the object's centre within the wall, metres: x from wall centre, y from floor. */
  local: Vec2;
  /** Distance from the wall surface, metres. */
  depthOffset: number;
}

export type BillboardMode = 'full' | 'yaw' | 'none';

/** A flat sprite standing in the room that faces the camera. */
export interface SpatialObject extends SubspaceObjectBase {
  kind: 'spatial';
  position: Vec3;
  anchor: Vec2;
  billboard: BillboardMode;
  collision: { enabled: boolean; width: number; depth: number };
}

export type SubspaceObject = WallObject | SpatialObject;
export type ObjectKind = SubspaceObject['kind'];

export interface RoomDimensions {
  width: number;
  depth: number;
  height: number;
}

export interface SubspaceData {
  id: string;
  name: string;
  createdAt: string;
  modifiedAt: string;
  room: RoomDimensions;
  objects: SubspaceObject[];
  variables: Record<string, VarValue>;
  spawn: Vec2;
}
