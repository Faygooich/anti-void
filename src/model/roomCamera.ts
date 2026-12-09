import type { CameraSide, RoomAmbience, RoomCamera, RoomCameraMode } from '../types/subspace';
import { CAMERA_SIDES } from '../types/subspace';

/** What an author may set in «Атмосфера → Камера». */
export const CAMERA_LIMITS = {
  /** The flat views' angle above the floor, degrees: any of them (each mode has its own range, `tiltLimits`). */
  tilt: { min: 0, max: 85, default: 30 },
  /** Zoom in times of the usual view (×1 = the game's own start distance). */
  zoom: { min: 0.4, max: 2, step: 0.1 },
  /** Fixed camera. */
  pitch: { min: -30, max: 89 },
  distance: { min: 1, max: 80 },
  fov: { min: 10, max: 90 },
} as const;

/** The flat views, a long lens from far off: isometry, «сбоку», «сверху». */
export const FLAT_MODES: readonly RoomCameraMode[] = ['iso', 'side', 'top'];

export function isFlatMode(mode: RoomCameraMode): boolean {
  return FLAT_MODES.includes(mode);
}

/**
 * «Наклон» of each flat view, degrees: isometry looks down at a corner; «сбоку» nearly level at a wall;
 * «сверху» nearly straight down (not quite: a Матия is a flat picture turned only sideways to the
 * camera, so from right above she would be a thin line).
 */
export function tiltLimits(mode: RoomCameraMode): { min: number; max: number; default: number } {
  if (mode === 'side') return { min: 0, max: 30, default: 10 };
  if (mode === 'top') return { min: 60, max: 85, default: 75 };
  return { min: 15, max: 60, default: 30 };
}

/** The fixed camera's start: the game's own view of the room's middle. */
export const FIXED_DEFAULT = { yaw: 45, pitch: 41, distance: 15, fov: 30 } as const;

/** The game's own zoom range in the same units (its 6..28 m over its 15 m start). */
export const DEFAULT_ZOOM = { min: 0.4, max: 1.9 } as const;

/** A room camera with every field filled in. */
export interface ResolvedCamera {
  mode: RoomCameraMode;
  side: CameraSide;
  tilt: number;
  turn: boolean;
  zoom: { min: number; max: number };
  firstPerson: boolean;
  /** Fixed, in radians / metres. */
  yaw: number;
  pitch: number;
  distance: number;
  look: { x: number; z: number };
  follow: boolean;
  fov: number;
}

export function resolveRoomCamera(c: RoomCamera | undefined): ResolvedCamera {
  const mode = c?.mode ?? 'normal';
  const t = tiltLimits(mode);
  return {
    yaw: (c?.yaw ?? FIXED_DEFAULT.yaw) * (Math.PI / 180),
    pitch: (c?.pitch ?? FIXED_DEFAULT.pitch) * (Math.PI / 180),
    distance: c?.distance ?? FIXED_DEFAULT.distance,
    look: c?.look ?? { x: 0, z: 0 },
    follow: c?.follow ?? false,
    fov: c?.fov ?? FIXED_DEFAULT.fov,
    mode,
    side: c?.side ?? 'north',
    tilt: Math.min(t.max, Math.max(t.min, c?.tilt ?? t.default)),
    turn: c?.turn ?? true,
    zoom: c?.zoom ?? { ...DEFAULT_ZOOM },
    firstPerson: mode === 'first' || (c?.firstPerson ?? true),
  };
}

/** The room as it always was: the field is left out rather than kept as defaults. */
export function isPlainCamera(c: RoomCamera): boolean {
  const r = resolveRoomCamera(c);
  return r.mode === 'normal' && r.zoom.min === DEFAULT_ZOOM.min && r.zoom.max === DEFAULT_ZOOM.max && r.firstPerson;
}

export function withCamera(a: RoomAmbience, camera: RoomCamera): RoomAmbience {
  const rest = { ...a };
  delete rest.camera;
  return isPlainCamera(camera) ? rest : { ...rest, camera };
}

/**
 * The orbit yaw an isometric view takes for a side: it looks along a diagonal, with that side's wall
 * on the far left. «north» is the game's own starting view (towards the far and left walls); each next
 * side is a quarter turn clockwise.
 */
export function sideYaw(side: CameraSide): number {
  return Math.PI / 4 - CAMERA_SIDES.indexOf(side) * (Math.PI / 2);
}

/**
 * The orbit yaw a flat view takes for a side. Isometry looks along a diagonal (`sideYaw`); «сбоку» and
 * «сверху» look square at that side's wall («north»: at the north wall, which is then at the top of a
 * plan).
 */
export function viewYawFor(mode: RoomCameraMode, side: CameraSide): number {
  return mode === 'iso' ? sideYaw(side) : sideYaw(side) - Math.PI / 4;
}

/** Where a flat view's quarter turns sit: isometry's on the diagonals, the square views' on the walls. */
export function quarterOffset(mode: RoomCameraMode): number {
  return mode === 'iso' ? Math.PI / 4 : 0;
}

/** The nearest of the four yaws (`offset` + quarters) to `yaw`, kept on the same lap (no spin round). */
export function nearestQuarter(yaw: number, offset = Math.PI / 4): number {
  const q = Math.PI / 2;
  return Math.round((yaw - offset) / q) * q + offset;
}
