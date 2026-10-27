import type { Vec3 } from '../types/character';
import type { RoomDimensions, SubspaceObject } from '../types/subspace';
import { groupAnchor, shiftMembers } from './groups';

/**
 * The «Трансформация» tool's arithmetic: an object (or a group's members) moved, turned or resized
 * by a drag, with the same bounds as the editor's fields and, with Ctrl, onto round steps.
 */

export type TransformMode = 'move' | 'rotate' | 'scale';
export type MoveAxis = 'x' | 'y' | 'z';
/**
 * What a ring turns: the turn around y, a tip forwards/back (`tiltX`) or sideways (`tiltZ`, a poster's
 * `tiltY`: a side leaning out), or the turn in the picture's own plane.
 */
export type TurnAxis = 'yaw' | 'tiltX' | 'tiltZ' | 'tiltY' | 'roll';
/** The whole size, or the width or height on their own. */
export type SizeAxis = 'all' | 'w' | 'h';

/** Ctrl's steps: 0.1 m, 15°, a tenth of the size. */
export const SNAP = { move: 0.1, turn: 15, scale: 0.1 } as const;

/** The ranges of the editor's own fields (ObjectTabs): the tool never goes past what they allow. */
const SCALE = { min: 0.1, max: 4 } as const;
/** An NPC's size next to its Матия's own height. */
export const NPC_SCALE = { min: 0.25, max: 4 } as const;
const SIZE = { min: 0.05, max: 30 } as const;

const tidy = (v: number) => Number(v.toFixed(4));
const within = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const snapTo = (v: number, step: number) => Math.round(v / step) * step;

/** An angle brought into -180..180, the slider's range. */
export function wrapDegrees(a: number): number {
  const r = ((((a + 180) % 360) + 360) % 360) - 180;
  return r === -180 && a > 0 ? 180 : r;
}

/**
 * The members moved by a world shift, kept in their bounds the way the group's fields keep them.
 * With `snap` the spot the fields show (the group's anchor, an object's own spot) lands on the
 * 0.1 m grid along `axes`, the ones the drag moves; the others stay exactly as they were.
 */
export function moveMembers(members: readonly SubspaceObject[], shift: Vec3, room: RoomDimensions, snap: boolean, axes: readonly MoveAxis[]): SubspaceObject[] {
  if (!members.length) return [];
  let d = shift;
  if (snap) {
    const at = groupAnchor(members, room);
    d = { ...shift };
    for (const a of axes) d[a] = snapTo(at[a] + shift[a], SNAP.move) - at[a];
  }
  return shiftMembers(members, d, room);
}

/**
 * The rings an object has, three for all but an NPC. A sprite standing as placed turns around y and
 * tips forwards/back and sideways; one that faces the camera turns in its picture's plane and tips
 * after facing; a poster turns in its plane and leans out of its surface. An NPC's Матия faces the
 * camera and walks where she goes, so she only tips over (lies down, falls).
 */
export function turnAxes(o: SubspaceObject): TurnAxis[] {
  if (o.kind === 'npc') return ['tiltX', 'tiltZ'];
  if (o.kind === 'wall') return ['roll', 'tiltX', 'tiltY'];
  return o.billboard === 'none' ? ['yaw', 'tiltX', 'tiltZ'] : ['roll', 'tiltX', 'tiltZ'];
}

/** The angle a ring stands for. */
export function turnOf(o: SubspaceObject, axis: TurnAxis): number {
  if (o.kind === 'wall') return axis === 'tiltX' ? (o.tilt?.x ?? 0) : axis === 'tiltY' ? (o.tilt?.y ?? 0) : o.rotation;
  if (axis === 'tiltX') return o.tilt.x;
  if (axis === 'tiltZ') return o.tilt.z;
  return o.rotation;
}

/** `start` turned by `delta` degrees around one of its rings; with `snap` onto whole 15° steps. */
export function turned(start: SubspaceObject, axis: TurnAxis, delta: number, snap: boolean): SubspaceObject {
  let a = turnOf(start, axis) + delta;
  if (snap) a = snapTo(a, SNAP.turn);
  a = tidy(wrapDegrees(a));
  if (start.kind === 'wall') {
    if (axis === 'tiltX' || axis === 'tiltY') return { ...start, tilt: { x: start.tilt?.x ?? 0, y: start.tilt?.y ?? 0, [axis === 'tiltX' ? 'x' : 'y']: a } };
    return { ...start, rotation: a };
  }
  if (axis === 'tiltX') return { ...start, tilt: { ...start.tilt, x: a } };
  if (axis === 'tiltZ') return { ...start, tilt: { ...start.tilt, z: a } };
  return { ...start, rotation: a };
}

/** The handles of the size tool: the whole size always, width and height apart in the full editor (never an NPC's). */
export function sizeAxes(full: boolean): SizeAxis[] {
  return full ? ['all', 'w', 'h'] : ['all'];
}

/** `start` made `factor` times bigger (the whole of it, or only wide or tall); with `snap` onto tenths. */
export function sized(start: SubspaceObject, axis: SizeAxis, factor: number, snap: boolean): SubspaceObject {
  const f = Number.isFinite(factor) ? Math.max(0, factor) : 1;
  const step = (v: number, min: number) => (snap ? Math.max(min, snapTo(v, SNAP.scale)) : v);
  const range = start.kind === 'npc' ? NPC_SCALE : SCALE;
  if (axis === 'all') return { ...start, scale: tidy(within(step(start.scale * f, range.min), range.min, range.max)) };
  const key = axis === 'w' ? 'w' : 'h';
  const v = tidy(within(step(start.size[key] * f, SNAP.scale), SIZE.min, SIZE.max));
  return { ...start, size: { ...start.size, [key]: v } };
}

/** The members a drag may touch: a locked one keeps its place, turn and size. */
export function movable<T extends SubspaceObject>(members: readonly T[]): T[] {
  return members.filter((o) => !o.locked);
}
