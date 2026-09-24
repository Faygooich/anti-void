import type { AssetId, SpriteSheet } from './assets';
import type { Vec2, Vec3 } from './character';
import type { InteractionRule, VarValue } from './interaction';

export const WALL_IDS = ['north', 'east', 'south', 'west'] as const;
export type WallId = (typeof WALL_IDS)[number];
/** Room surfaces that can occlude the view (and fade out). */
export type SurfaceId = WallId | 'floor' | 'ceiling';
/** Every room surface: the four walls, then floor and ceiling. Wall objects can go on any of them. */
export const SURFACE_IDS = [...WALL_IDS, 'floor', 'ceiling'] as const;
/** Surfaces that can be taken away entirely; the floor always stays. */
export const REMOVABLE_SURFACES = ['ceiling', ...WALL_IDS] as const;
export type RemovableSurface = (typeof REMOVABLE_SURFACES)[number];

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

/**
 * Hangs on a room surface like a poster: lies in its plane, never billboards. Mostly on a wall,
 * but it can also lie on the floor (a rug, a hatch) or on the ceiling.
 */
export interface WallObject extends SubspaceObjectBase {
  kind: 'wall';
  /** The surface it is on (despite the name, the floor and the ceiling too). */
  wallId: SurfaceId;
  /**
   * Position of the object's centre on its surface, metres (see `surfaceFrame`). On a wall: x from
   * the wall's centre, y from the floor. On the floor or ceiling: x to the right, y towards the far
   * (north) wall, both from the room's centre.
   */
  local: Vec2;
  /** Distance from the surface, metres. */
  depthOffset: number;
  /** Makes the object a window: it cuts a hole in its surface. The object's own picture is the frame. */
  cutout?: WindowCut;
}

/**
 * The hole a window cuts in its wall, the size of the object's frame. Where the mask is
 * transparent (or black, for a picture without transparency) the wall opens; `invert` swaps that.
 * No mask: the whole frame is open.
 */
export interface WindowCut {
  mask: AssetId | null;
  invert: boolean;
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

/** Faces of a sky cube, named by where they are seen: behind which wall, above, below. */
export const SKY_FACES = ['north', 'east', 'south', 'west', 'top', 'bottom'] as const;
export type SkyFace = (typeof SKY_FACES)[number];

/**
 * What is around the room — seen through windows and where walls are taken away: a plain colour,
 * a 360° panorama (equirectangular, 2:1) or a cube of six pictures.
 */
export interface SkyLook {
  kind: 'color' | 'panorama' | 'cube';
  /** '#rrggbb', or null for the default near-white. Also shows while pictures load and in empty cube faces. */
  color: string | null;
  panorama: AssetId | null;
  cube: Record<SkyFace, AssetId | null>;
}

/** Floor, ceiling, one look shared by the walls, and walls that differ from it; what's gone; what's around. */
export interface RoomSurfaces {
  floor: SurfaceLook;
  ceiling: SurfaceLook;
  walls: SurfaceLook;
  wallOverrides: Partial<Record<WallId, SurfaceLook>>;
  removed: RemovableSurface[];
  sky: SkyLook;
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
