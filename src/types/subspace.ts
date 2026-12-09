import type { AssetId, SpriteSheet } from './assets';
import type { Vec2, Vec3 } from './character';

/** Where Матии come in: x, z on the floor (`y` is z, as everywhere), `h` the height they appear at, metres (none = the floor). */
export type SpawnPoint = Vec2 & { h?: number };
import type { Ease, FloorPoint, InteractionAction, InteractionRule, VarDef, VarValue } from './interaction';
import type { CharacterData } from './character';
import type { NpcBrain, NpcLive } from './npc';
import type { Look, WindowLook } from '../model/look';

/** A rule paused on a "wait" when the room went to sleep: it goes on when the room wakes. */
export interface SleepingWait {
  /** When it is due, ms since epoch. */
  at: number;
  key: string;
  ruleId: string;
  objectId: string;
  actions: InteractionAction[];
  depth: number;
  /** Who set it off, as they were then. */
  player: { id: string; position: Vec3; moving: boolean; isOwner: boolean; username?: string; name?: string };
}

export interface LogicSleep {
  savedAt: number;
  waits: SleepingWait[];
}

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

/**
 * One solid of a hand-made collider, in the object's own frame: x along its width, y up and z across,
 * metres from its turning point (its position), turning with it about the vertical, and scaled by
 * its size. A box is `w`×`h`×`d` about its centre and may be turned further by `yaw` degrees; a
 * cylinder stands on its centre with radius `r` and height `h`.
 */
export type ColliderShape =
  | { kind: 'box'; x: number; y: number; z: number; w: number; h: number; d: number; yaw: number }
  | { kind: 'cylinder'; x: number; y: number; z: number; r: number; h: number };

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
  /** Makes the object a lamp: a pool of light around it that shows in a darkened room. */
  glow?: ObjectGlow;
  /** Staff only: the position may go anywhere in the world, past the room's walls, floor and ceiling. */
  unbounded?: boolean;
  /** Editor only: a click in the room passes through it, and its place, turn and size stay put. */
  locked?: boolean;
  /** The group it is in (a GroupObject's id); none: it stands on its own. */
  parent?: string;
  /** The owner's labels ("столик"): rules can work on every object that carries one. */
  tags?: string[];
  /** A live sign: the object shows this text (variables filled in) instead of its picture. */
  sign?: ObjectSign;
  /** A sound playing round and round around the object, quieter with distance. */
  loop?: ObjectLoop;
  /**
   * Linked copies ("Сделать шаблоном", "Поставить ещё"): every object with the same `link` looks
   * and behaves the same; each keeps only its own place and variables. An edit in the editor to
   * one goes to all of them.
   */
  link?: string;
  /** A leaderboard: the object shows the top players by a variable instead of its picture. */
  board?: ObjectBoard;
  /** A temporary copy made by a rule: gone at `until` (ms since epoch), never kept with the world. */
  temp?: { until: number; from: string };
  /** How see-through: 1 (or missing) solid, 0 invisible. */
  opacity?: number;
  /**
   * The last change a rule made to its place, turn, size or see-through-ness runs over `seconds`
   * (every client glides it the same way). `at` tells one change from the next.
   */
  glide?: { seconds: number; ease: Ease; at: number };
  /**
   * Walking a route: along `points`, from `start` (authority clock, ms), `speed` m/s; round and round
   * when `loop`. An NPC's points go around what's in the way (see WalkPath for `lead`, `pausedAt`).
   */
  path?: { points: FloorPoint[]; start: number; speed: number; loop: boolean; lead?: number; pausedAt?: number };
  /** Pushed by Матии walking into it: a light thing rolls on, a heavy one stops when let go. */
  push?: { weight: 'light' | 'heavy' };
}

export interface ObjectSign {
  text: string;
  align: 'left' | 'center' | 'right';
  /** 0.3…1: how big the letters are next to the largest that fits. */
  size: number;
  /** Background, colours, plate and font, set up like a profile's. */
  look: Look;
}

export interface ObjectLoop {
  assetId: AssetId | null;
  on: boolean;
  volume: number;
  /** Silent past this many metres. */
  radius: number;
}

/** One of a subspace's achievements: what a player earns there and keeps in their profile. */
export interface Achievement {
  id: string;
  name: string;
  description: string;
  /** Its badge (a picture or a GIF); null: the first letter of the name. */
  image: AssetId | null;
  /** The picture is pixel art: drawn without smoothing. */
  pixelated?: boolean;
  /** Its card's own look; none: the room's window look. */
  look?: WindowLook;
}

/** A leaderboard on an object: the top players by one of their variables, drawn on the object. */
export interface ObjectBoard {
  /** The player variable it ranks by. */
  name: string;
  title: string;
  /** How many places it shows. */
  top: number;
  /** 'desc': the biggest first (scores); 'asc': the smallest first (times). */
  order: 'desc' | 'asc';
}

export const GLOW_FLICKERS = ['none', 'candle', 'faulty', 'pulse'] as const;
export type GlowFlicker = (typeof GLOW_FLICKERS)[number];

/**
 * An object's own light. Nothing in the room is really lit — the light is painted on: the room
 * darkens by its ambience, and a lamp brightens what is near it back up (see game/ambience).
 */
export interface ObjectGlow {
  on: boolean;
  /** '#rrggbb'. */
  color: string;
  /** How far the light reaches, metres. */
  radius: number;
  /** 0..2: how strongly it brightens what it reaches. */
  intensity: number;
  flicker: GlowFlicker;
  /** The object's own picture keeps its full brightness in the dark (a lamp's shade, a screen). */
  unlit: boolean;
  /** A soft halo around the object, seen in the dark. */
  halo: boolean;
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
   * Which part of its wall, counted from the left as seen from inside (a room drawn from cells may
   * have several stretches of wall facing the same way). Absent = the first; the floor and the
   * ceiling have none.
   */
  part?: number;
  /**
   * Position of the object's centre on its surface, metres (see `surfaceFrame`). On a wall: x from
   * the centre of its part, y from the floor. On the floor or ceiling: x to the right, y towards the far
   * (north) wall, both from the room's centre.
   */
  local: Vec2;
  /** Distance from the surface, metres. */
  depthOffset: number;
  /**
   * The point it turns around, in its frame: (0,0) bottom-left, (1,1) top-right. `local` stays the
   * picture's centre either way. Absent in older rooms = the centre.
   */
  pivot?: Vec2;
  /**
   * Degrees. Leans out of its surface around its pivot: `x` tips the top away from the surface (around
   * the picture's horizontal axis), `y` swings a side away (around its vertical one). `rotation` is the
   * turn in its own plane. Absent = flat on the surface, as in older rooms.
   */
  tilt?: { x: number; y: number };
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
   * Degrees. Tilts around the object's own x (forwards/back) and z (sideways) axes. Standing as
   * placed (`billboard: 'none'`) `rotation` is the turn around y, and the tips come after it; turning
   * to the camera, the tips come after that turn and `rotation` turns the picture in its own plane.
   */
  tilt: { x: number; z: number };
  /** `shapes` set: a hand-made collider that stands instead of the automatic one (width and depth then do nothing). */
  /** `yaw` (degrees): the collider's own turn, set by a «Повернуть объект» rule; absent = it follows the picture as before. */
  collision: { enabled: boolean; width: number; depth: number; yaw?: number; shapes?: ColliderShape[] };
  /** The soft spot under it on the floor. Absent in older rooms = the default one. */
  shadow?: ObjectShadow;
}

/** An object's contact shadow: a soft oval on the floor under it that fades as it rises. */
export interface ObjectShadow {
  on: boolean;
  /** 0..1, how dark its middle is. */
  opacity: number;
  /** Multiplies the default size (from the object's width): across and front-to-back. */
  width: number;
  depth: number;
  /** Shift from under the object, metres (world x and z). */
  x: number;
  z: number;
}

/** What makes an NPC an NPC: whom it is and how it shows. */
export interface NpcData {
  /** A copy of one of the owner's Матии: its look, proportions and temperament (the gait). */
  character: CharacterData;
  /** Its name in grey ink over its head. */
  showName: boolean;
  /** Plays its temperament's idle gags while standing (the same on every screen). */
  idle: boolean;
  /** Its own logic: states and arrows. */
  brain: NpcBrain;
  /** What it is doing now (none until the room first runs it). */
  live?: NpcLive;
}

/**
 * A room's inhabitant: one of the owner's Матии that walks, talks and plays emotes. It stands on
 * the floor like a spatial object, and keeps a spatial object's fields underneath (its sprite stays
 * an invisible box to click), but none of them is shown in the editor: it is set up as an NPC.
 */
export interface NpcObject extends Omit<SpatialObject, 'kind'> {
  kind: 'npc';
  npc: NpcData;
}

/**
 * A group: a folder of objects with no picture of its own. Its members (and groups inside it, up to
 * GROUP_DEPTH deep) name it as their `parent`. It is an object like any other to the rules: it has
 * its own rules, variables and tags; a step on it acts on it whole (moves, turns, hides everything
 * in it). Hidden or locked, it hides or locks what is inside, which keeps its own flags.
 */
export interface GroupObject {
  kind: 'group';
  id: string;
  name: string;
  parent?: string;
  /**
   * The group's own point in the world: set to the middle of its members when it is made, then it
   * stays where it is put. Its zones are measured from it, and it turns and grows around it.
   */
  position: Vec3;
  /** Degrees around the vertical that rules have turned it by (its members turned with it). */
  rotation: number;
  /** How many times rules have grown it (its members grew with it). */
  scale: number;
  visible: boolean;
  enabled: boolean;
  locked?: boolean;
  rules: InteractionRule[];
  localVars: Record<string, VarValue>;
  tags?: string[];
  /** Staff only: its point may go past the room's walls, as an unbounded object's. */
  unbounded?: boolean;
}

/** Groups inside groups: at most this many levels. */
export const GROUP_DEPTH = 5;

/** Something with a picture that stands or hangs in the room: anything but a group. */
export type ThingObject = WallObject | SpatialObject | NpcObject;
export type SubspaceObject = ThingObject | GroupObject;
/** An object that stands in the room at a `position`: a spatial object or an NPC. */
export type StandingObject = SpatialObject | NpcObject;

export function isStanding(o: SubspaceObject): o is StandingObject {
  return o.kind === 'spatial' || o.kind === 'npc';
}
export function isThing(o: SubspaceObject): o is ThingObject {
  return o.kind !== 'group';
}
export function isGroup(o: SubspaceObject): o is GroupObject {
  return o.kind === 'group';
}
export type ObjectKind = SubspaceObject['kind'];

export interface RoomDimensions {
  width: number;
  depth: number;
  height: number;
  /**
   * The floor plan on the 12×12 grid of 6 m cells (see `model/roomShape.ts`): 12 rows from north to
   * south, bit c = column c from the west. `width`/`depth` are then its bounding box. Absent in older
   * rooms: a 12 × 12 one is the four middle cells, any other is its own rectangle round the origin.
   */
  cells?: number[];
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
  /**
   * The picture is a sheet of this many frames (side by side, or top to bottom when `vertical`),
   * played in a loop at `fps`. Absent in older rooms = one still picture. A GIF plays by itself.
   */
  frames?: number;
  vertical?: boolean;
  fps?: number;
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

/** `linear` fades from `near` to a far distance set by density; `dense` thickens with distance from the eye. */
export type FogMode = 'off' | 'linear' | 'dense';

export interface AmbienceFog {
  mode: FogMode;
  /** '#rrggbb', or null for the colour of the sky (dimmed with the room). */
  color: string | null;
  /** Metres from the eye where a linear fog begins. */
  near: number;
  /** 0..1. */
  density: number;
}

export interface AmbienceLight {
  /** 0..1; 1 is the room as painted, 0 is pitch dark (lamps still light it). */
  brightness: number;
  /** '#rrggbb' laid over everything: blue night, orange sunset, red alarm. White = none. */
  tint: string;
  /** 0..1 darkening towards the screen's edges. */
  vignette: number;
  /** Whether the sky around the room darkens and takes the tint too. */
  sky: boolean;
}

export const PARTICLE_KINDS = ['none', 'dust', 'snow', 'rain', 'fireflies', 'ash', 'bubbles'] as const;
export type ParticleKind = (typeof PARTICLE_KINDS)[number];

export interface AmbienceParticles {
  kind: ParticleKind;
  /** 0..1 of the most there can be. */
  density: number;
  /** '#rrggbb', or null for the kind's own colour. */
  color: string | null;
  /** 0.1..3 times the kind's own speed. */
  speed: number;
  /** -1..1, sideways drift. */
  wind: number;
  /** An uploaded picture drawn instead of the kind's own shape (the kind still sets how it moves). */
  texture: AssetId | null;
  /** 0.2..5 times the kind's own size. */
  size: number;
}

/**
 * Effects of «Настройки графики» the room's author switches off for everyone here (pixel-art rooms
 * look wrong with them). Absent: nothing is forbidden.
 */
export interface RoomShadeBan {
  /** «Затенение углов»: the dark seams where walls and floor meet. */
  corners: boolean;
  /** «Затенение в щелях»: the dark where things stand close to walls, the floor and each other. */
  ssao: boolean;
}

/**
 * How players look at the room: «обычная» is the game's own orbit camera; the others are set by the
 * room's author (true isometry, a fixed view, a free camera, side-on like 2D, from above like a map, only out of the Матия's eyes).
 */
export const ROOM_CAMERA_MODES = ['normal', 'iso', 'fixed', 'free', 'side', 'top', 'first'] as const;
export type RoomCameraMode = (typeof ROOM_CAMERA_MODES)[number];

/** Which way an isometric view looks: towards the far (north) wall, the right (east) one and so on. */
export const CAMERA_SIDES = ['north', 'east', 'south', 'west'] as const;
export type CameraSide = (typeof CAMERA_SIDES)[number];

/**
 * The room's camera («Атмосфера → Камера»). The editor always keeps its own free camera. Fields a
 * mode doesn't use are left out; absent ones take `resolveRoomCamera`'s defaults.
 */
export interface RoomCamera {
  mode: RoomCameraMode;
  /** Isometry: which way it looks when one comes in. */
  side?: CameraSide;
  /** Isometry: degrees above the floor, 15..60 (30 is the pixel-art 2:1). */
  tilt?: number;
  /** Isometry: players may turn it by 90°. */
  turn?: boolean;
  /** How near and how far players may zoom, in times of the usual view (×1), 0.4..2. Equal: locked. */
  zoom?: { min: number; max: number };
  /** Zooming in past the nearest steps into the Матия's eyes. */
  firstPerson?: boolean;
  /** Fixed: which way it looks round, degrees (0 looks towards the far wall from the near side). */
  yaw?: number;
  /** Fixed: degrees above level it looks down from, -30..89. */
  pitch?: number;
  /** Fixed: metres from the camera to what it looks at. */
  distance?: number;
  /** Fixed: the point on the floor it looks at when it doesn't follow (x, z). */
  look?: { x: number; z: number };
  /** Fixed: it goes along after the Матия (looking at her from the same angle), or stands still. */
  follow?: boolean;
  /** Fixed: how wide the view is, degrees (the game's own is 30). */
  fov?: number;
}

/** The air of the room: fog, how light it is, what floats in it. */
export interface RoomAmbience {
  fog: AmbienceFog;
  light: AmbienceLight;
  particles: AmbienceParticles;
  /** What the player may not turn on in «Настройки графики» here. Absent in older rooms: nothing. */
  shadeBan?: RoomShadeBan;
  /** How players look at the room. Absent (older rooms, or «обычная»): the game's own camera. */
  camera?: RoomCamera;
}

export interface SubspaceData {
  id: string;
  name: string;
  createdAt: string;
  modifiedAt: string;
  room: RoomDimensions;
  objects: SubspaceObject[];
  variables: Record<string, VarValue>;
  /** The owner's list of variables (names, scopes, starting values). Absent in older worlds. */
  varDefs?: VarDef[];
  /** The subspace's achievements, given by rules ("Выдать достижение"); they go to players' profiles. */
  achievements?: Achievement[];
  /** How the rules' windows (menus, questions) look here; none: the interface's own card. */
  windowLook?: WindowLook;
  /** What the rules were waiting for when the room went to sleep (see RoomAuthority.suspend). */
  logic?: LogicSleep;
  spawn: SpawnPoint;
  music: SubspaceMusic;
  surfaces: RoomSurfaces;
  ambience: RoomAmbience;
}
