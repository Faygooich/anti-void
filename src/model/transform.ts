import type { Vec3 } from '../types/character';
import type { RoomDimensions, SubspaceObject } from '../types/subspace';
import * as THREE from 'three';
import type { InteractionRule } from '../types/interaction';
import { groupAnchor, shiftMembers, worldPointOf } from './groups';
import { objectFrame, surfaceLocal } from './walls';
import { nearestInside } from './roomShape';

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
 * `step` grid (0.1 m, or the editor's grid) along `axes`, the ones the drag moves; the others stay exactly as they were.
 */
export function moveMembers(members: readonly SubspaceObject[], shift: Vec3, room: RoomDimensions, snap: boolean, axes: readonly MoveAxis[], step: number = SNAP.move): SubspaceObject[] {
  if (!members.length) return [];
  let d = shift;
  if (snap) {
    const at = groupAnchor(members, room);
    d = { ...shift };
    for (const a of axes) d[a] = snapTo(at[a] + shift[a], step) - at[a];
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

// ── many at once: a picked set or a group turned and resized as one ──

/** What a ring turns for many objects: the world's Y, X or Z through the selection's centre. */
export type ManyTurn = 'yaw' | 'tiltX' | 'tiltZ';
const MANY_AXIS: Record<ManyTurn, THREE.Vector3> = { yaw: new THREE.Vector3(0, 1, 0), tiltX: new THREE.Vector3(1, 0, 0), tiltZ: new THREE.Vector3(0, 0, 1) };
/** The axis of a ring over many objects, in the world. */
export const manyAxis = (turn: ManyTurn): THREE.Vector3 => MANY_AXIS[turn].clone();

/** The one pivot of a selection: the middle of the box round where all its members stand (locked ones too). */
export function selectionCenter(members: readonly SubspaceObject[], room: RoomDimensions): Vec3 {
  const pts = members.map((o) => worldPointOf(o, room));
  const mid = (k: 'x' | 'y' | 'z') => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2;
  return { x: mid('x'), y: mid('y'), z: mid('z') };
}

const RAD = Math.PI / 180;

/** A spot kept inside the room, as the object's form keeps it (an object let out of the room goes anywhere). */
function keptIn(o: SubspaceObject, p: Vec3, room: RoomDimensions): Vec3 {
  if (o.unbounded) return p;
  // On the floor plan: a room drawn from cells keeps it off its cut-out corners too.
  const q = nearestInside(room, p.x, p.z);
  return { x: tidy(q.x), y: tidy(within(p.y, 0, room.height)), z: tidy(q.z) };
}

/** A wall object stays on its surface: only the part of the new spot along the surface counts. */
function slid(o: SubspaceObject, p: Vec3, room: RoomDimensions): SubspaceObject {
  if (o.kind !== 'wall') return { ...o, position: keptIn(o, p, room) };
  const l = surfaceLocal(objectFrame(o, room), p);
  return { ...o, local: { x: tidy(l.x), y: tidy(l.y) } };
}

/** The zones of an object's rules turned about the vertical by `deg` and made `f` times bigger (their spot included). */
function zonesBy(rules: InteractionRule[], deg: number, f: number): InteractionRule[] {
  if (!rules.some((r) => r.trigger.type === 'zone')) return rules;
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return rules.map((r) => {
    const z = r.trigger;
    if (z.type !== 'zone') return r;
    const o = z.offset ?? { x: 0, y: 0, z: 0 };
    const offset = { x: tidy(within((o.x * c + o.z * s) * f, -100, 100)), y: tidy(within(o.y * f, -50, 100)), z: tidy(within((-o.x * s + o.z * c) * f, -100, 100)) };
    const next = { ...z, radius: tidy(within(z.radius * f, 0.3, 50)), w: tidy(within(z.w * f, 0.3, 100)), d: tidy(within(z.d * f, 0.3, 100)) };
    if (z.height !== undefined) next.height = tidy(within(z.height * f, 0.1, 100));
    if (offset.x || offset.y || offset.z) next.offset = offset;
    else delete next.offset;
    if (z.shape === 'rect' && z.yaw !== undefined && deg) next.yaw = tidy(wrapDegrees(z.yaw + deg));
    else if (z.shape === 'rect' && deg && z.yaw === undefined) next.yaw = tidy(wrapDegrees(deg));
    return { ...r, trigger: next };
  });
}

/**
 * The members turned by `deg` about one world axis through `center`, the way one rigid thing turns:
 * each moves round the pivot, a sprite standing as placed also turns itself (its y turn and tips
 * are worked out again from the whole turn), a picture facing the camera and an NPC only move round,
 * a poster stays on its surface and out of a turn. Colliders turn with their object; zones are
 * turned about y (the tips don't reach them). Locked members are the caller's to leave out.
 */
export function turnMembers(members: readonly SubspaceObject[], turn: ManyTurn, deg: number, center: Vec3, room: RoomDimensions): SubspaceObject[] {
  const R = new THREE.Quaternion().setFromAxisAngle(MANY_AXIS[turn], deg * RAD);
  const c = new THREE.Vector3(center.x, center.y, center.z);
  return members.map((o) => {
    if (o.kind === 'wall') return o;
    const v = new THREE.Vector3(o.position.x, o.position.y, o.position.z).sub(c).applyQuaternion(R).add(c);
    let next: SubspaceObject = { ...o, position: keptIn(o, { x: v.x, y: v.y, z: v.z }, room) };
    if (o.kind === 'spatial' && o.billboard === 'none') {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.tilt.x * RAD, o.rotation * RAD, o.tilt.z * RAD, 'YXZ'));
      const e = new THREE.Euler().setFromQuaternion(R.clone().multiply(q), 'YXZ');
      next = { ...next, rotation: tidy(wrapDegrees(e.y / RAD)), tilt: { x: tidy(wrapDegrees(e.x / RAD)), z: tidy(wrapDegrees(e.z / RAD)) } } as SubspaceObject;
    }
    if (turn === 'yaw') next = { ...next, rules: zonesBy(next.rules, deg, 1) };
    return next;
  });
}

/**
 * The members made `factor` times bigger about `center`: each size and each distance from the pivot
 * grows by the same number, so the shape holds. The factor is brought into what every member's own
 * size allows (and onto tenths with `snap`); the one used is returned. Colliders ride with their
 * object's size, zones are scaled here (their size and spot).
 */
export function scaleMembers(members: readonly SubspaceObject[], factor: number, center: Vec3, room: RoomDimensions, snap: boolean): { list: SubspaceObject[]; factor: number } {
  let f = Number.isFinite(factor) ? Math.max(0, factor) : 1;
  if (snap) f = Math.max(SNAP.scale, snapTo(f, SNAP.scale));
  let lo = 0;
  let hi = Infinity;
  for (const o of members) {
    const range = o.kind === 'npc' ? NPC_SCALE : SCALE;
    lo = Math.max(lo, range.min / o.scale);
    hi = Math.min(hi, range.max / o.scale);
  }
  f = lo <= hi ? within(f, lo, hi) : 1;
  const list = members.map((o) => {
    const p = worldPointOf(o, room);
    const at = { x: center.x + (p.x - center.x) * f, y: center.y + (p.y - center.y) * f, z: center.z + (p.z - center.z) * f };
    const moved = slid(o, at, room);
    return { ...moved, scale: tidy(o.scale * f), rules: zonesBy(o.rules, 0, f) } as SubspaceObject;
  });
  return { list, factor: f };
}
