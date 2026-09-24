import type { AssetId, SpriteSheet } from './assets';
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

/** A rectangle of one sprite frame, normalised: (0,0) bottom-left, (1,1) top-right. */
export interface HitRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What of the sprite counts as the object for clicks and collisions.
 * - `sprite`: the whole frame (and the manual collision box for spatial objects);
 * - `auto`: rectangles fitted to the opaque pixels of the artwork (computed in the editor);
 * - `manual`: rectangles drawn by hand.
 */
export type HitboxMode = 'sprite' | 'auto' | 'manual';

export interface Hitbox {
  mode: HitboxMode;
  rects: HitRect[];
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
  hitbox: Hitbox;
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
  /**
   * Degrees. Tilts around the object's own x (forwards/back) and z (sideways) axes; only when it
   * does not turn to the camera (`billboard: 'none'`), where `rotation` is the turn around y.
   */
  tilt: { x: number; z: number };
  collision: { enabled: boolean; width: number; depth: number };
}

export type SubspaceObject = WallObject | SpatialObject;
export type ObjectKind = SubspaceObject['kind'];

export interface RoomDimensions {
  width: number;
  depth: number;
  height: number;
}

/** A background track: an uploaded file (content-addressed asset) or a direct audio URL. */
export type MusicSource = { kind: 'asset'; assetId: AssetId } | { kind: 'url'; url: string };

export interface MusicTrack {
  id: string;
  name: string;
  source: MusicSource;
}

/** `one` repeats the first track, `list` plays the playlist in a loop, `shuffle` in random order. */
export type MusicMode = 'one' | 'list' | 'shuffle';

/**
 * What is playing right now, on the authority's clock (ms since epoch). Every client derives the
 * same track and position from this, so the room hears the music in sync.
 */
export interface MusicPlayback {
  trackId: string | null;
  startedAt: number;
  /** Position (ms) the track was paused at, or null while it plays. */
  pausedAt: number | null;
}

export interface SubspaceMusic {
  playing: boolean;
  mode: MusicMode;
  /** 0..1, multiplied by each listener's own volume. */
  volume: number;
  tracks: MusicTrack[];
  playback: MusicPlayback;
}

/**
 * How one room surface is painted: a plain colour, a picture laid in tiles (tinted by the colour),
 * or — with neither — the default near-white tone.
 */
export interface SurfaceLook {
  /** '#rrggbb', or null for the default tone. */
  color: string | null;
  texture: AssetId | null;
  /** How many times the picture fits across the room's width (or the wall's length). */
  repeat: number;
  pixelArt: boolean;
}

/** Floor, ceiling, one look shared by the walls, and walls that differ from it. */
export interface RoomSurfaces {
  floor: SurfaceLook;
  ceiling: SurfaceLook;
  walls: SurfaceLook;
  wallOverrides: Partial<Record<WallId, SurfaceLook>>;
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
  music: SubspaceMusic;
  surfaces: RoomSurfaces;
}
