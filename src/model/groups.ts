import type { Vec3 } from '../types/character';
import type { ObjectGroup, RoomDimensions, SubspaceObject, WallId } from '../types/subspace';
import { newId } from '../utils/random';
import { LIMITS } from './schemas';
import { duplicateObject } from './subspace';
import { HALF, partCount, shapeOf } from './roomShape';
import { isFlatSurface, objectFrame, surfaceLocal, surfacePoint } from './walls';

/** A group as the editor shows it: its mark and its members, in the room's object order. */
export interface GroupInfo extends ObjectGroup {
  members: SubspaceObject[];
}

/**
 * The room's groups, in the order their first member stands in the list. A mark carried by a
 * single object is no group (the rest of it was deleted or taken out), so it is left out.
 */
export function groupsOf(objects: readonly SubspaceObject[]): Map<string, GroupInfo> {
  const all = new Map<string, GroupInfo>();
  for (const o of objects) {
    if (!o.group) continue;
    const g = all.get(o.group.id);
    if (g) g.members.push(o);
    else all.set(o.group.id, { ...o.group, members: [o] });
  }
  for (const [id, g] of all) if (g.members.length < 2) all.delete(id);
  return all;
}

/** The group an object really is in (none for a lone leftover mark). */
export function groupOf(objects: readonly SubspaceObject[], obj: SubspaceObject): GroupInfo | null {
  if (!obj.group) return null;
  const id = obj.group.id;
  const members = objects.filter((o) => o.group?.id === id);
  return members.length > 1 ? { ...obj.group, members } : null;
}

/** «Группа 3»: the first number no group in the room is called by yet. */
export function nextGroupName(objects: readonly SubspaceObject[], base: string): string {
  const taken = new Set(objects.flatMap((o) => (o.group ? [o.group.name] : [])));
  for (let n = 1; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** The objects with a fresh group mark, each keeping everything else. */
export function grouped(members: readonly SubspaceObject[], name: string): SubspaceObject[] {
  const group = { id: newId('g_'), name };
  return members.map((o) => ({ ...o, group }));
}

/** The object without its group mark. */
export function ungrouped(o: SubspaceObject): SubspaceObject {
  const out = { ...o };
  delete out.group;
  return out;
}

/** Where an object stands in the world: a standing one's foot, a poster's middle. */
export function worldPointOf(o: SubspaceObject, room: RoomDimensions): Vec3 {
  if (o.kind !== 'wall') return { ...o.position };
  return surfacePoint(objectFrame(o, room), o.local.x, o.local.y);
}

/** The group's spot for the X/Y/Z fields: the middle of its members' spread, at its lowest point. */
export function groupAnchor(members: readonly SubspaceObject[], room: RoomDimensions): Vec3 {
  const pts = members.map((o) => worldPointOf(o, room));
  const mid = (k: 'x' | 'z') => (Math.min(...pts.map((p) => p[k])) + Math.max(...pts.map((p) => p[k]))) / 2;
  return { x: mid('x'), y: Math.min(...pts.map((p) => p.y)), z: mid('z') };
}

const AXES = ['x', 'y', 'z'] as const;
type Axis = (typeof AXES)[number];

/**
 * How far each coordinate of an object may go, as in its form: inside the room (a wall's length
 * is not checked there either), or anywhere in the world for an object let out of it.
 */
function coordLimits(o: SubspaceObject, room: RoomDimensions): { coef: Record<Axis, number>; cur: number; min: number; max: number }[] {
  const W = LIMITS.worldCoord;
  const free = !!o.unbounded;
  const lim = (min: number, max: number) => (free ? { min: -W, max: W } : { min, max });
  const b = shapeOf(room).box;
  if (o.kind !== 'wall') {
    return [
      { coef: { x: 1, y: 0, z: 0 }, cur: o.position.x, ...lim(b.minX, b.maxX) },
      { coef: { x: 0, y: 1, z: 0 }, cur: o.position.y, ...lim(0, room.height) },
      { coef: { x: 0, y: 0, z: 1 }, cur: o.position.z, ...lim(b.minZ, b.maxZ) },
    ];
  }
  const f = objectFrame(o, room);
  const flat = isFlatSurface(o.wallId);
  // Floor: local y runs north (-z); ceiling: south (+z) — see `surfaceFrame`.
  const flatY = o.wallId === 'floor' ? lim(-b.maxZ, -b.minZ) : lim(b.minZ, b.maxZ);
  // Along a wall the length is not checked, as before — except on a side with several parts, where
  // past its own part a poster would hang in the air.
  const along = flat ? lim(b.minX, b.maxX) : partCount(room, o.wallId as WallId) > 1 ? lim(-f.length / 2, f.length / 2) : lim(-HALF, HALF);
  return [
    { coef: f.right, cur: o.local.x, ...along },
    { coef: f.up, cur: o.local.y, ...(flat ? flatY : lim(0, room.height)) },
  ];
}

/**
 * The shift the whole group can actually make: along each axis it stops where the first member
 * would leave its bounds, so the group keeps its shape against a wall instead of squashing. An
 * object already outside its bounds never forces the others to move.
 */
export function clampShift(members: readonly SubspaceObject[], shift: Vec3, room: RoomDimensions): Vec3 {
  const out = { ...shift };
  for (const axis of AXES) {
    let lo = -Infinity;
    let hi = Infinity;
    for (const o of members) {
      for (const c of coordLimits(o, room)) {
        const k = c.coef[axis];
        if (Math.abs(k) < 1e-9) continue;
        const a = (c.min - c.cur) / k;
        const b = (c.max - c.cur) / k;
        lo = Math.max(lo, Math.min(Math.min(a, b), 0));
        hi = Math.min(hi, Math.max(Math.max(a, b), 0));
      }
    }
    out[axis] = Math.min(hi, Math.max(lo, out[axis]));
  }
  return out;
}

const tidy = (v: number) => Number(v.toFixed(4));

/**
 * Every member moved by the same world shift (clamped, see `clampShift`). A poster slides only
 * within its own surface: the part of the shift that would lift it off is dropped.
 */
export function shiftMembers(members: readonly SubspaceObject[], shift: Vec3, room: RoomDimensions): SubspaceObject[] {
  const d = clampShift(members, shift, room);
  return members.map((o) => {
    if (o.kind !== 'wall') return { ...o, position: { x: tidy(o.position.x + d.x), y: tidy(o.position.y + d.y), z: tidy(o.position.z + d.z) } };
    const f = objectFrame(o, room);
    const p = surfacePoint(f, o.local.x, o.local.y);
    const l = surfaceLocal(f, { x: p.x + d.x, y: p.y + d.y, z: p.z + d.z });
    return { ...o, local: { x: tidy(l.x), y: tidy(l.y) } };
  });
}

/**
 * Copies of the members as a new group of the same name, a little to the side (like a copy of
 * one object), so the copy doesn't hide the original.
 */
export function duplicateGroup(members: readonly SubspaceObject[], room: RoomDimensions): SubspaceObject[] {
  const name = members[0]?.group?.name ?? '';
  const copies = grouped(members.map(duplicateObject), name);
  // `duplicateObject` has already nudged each copy; undo that and move them as one instead.
  const back = copies.map((c, i) => {
    const o = members[i]!;
    return c.kind === 'spatial' && o.kind === 'spatial' ? { ...c, position: { ...o.position } } : c.kind === 'wall' && o.kind === 'wall' ? { ...c, local: { ...o.local } } : c;
  });
  return shiftMembers(back, { x: 0.6, y: 0, z: 0 }, room);
}
