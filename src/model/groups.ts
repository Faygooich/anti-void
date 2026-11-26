import type { Vec3 } from '../types/character';
import { GROUP_DEPTH, isGroup, isThing, type GroupObject, type RoomDimensions, type SubspaceObject, type ThingObject, type WallId } from '../types/subspace';
import { newId } from '../utils/random';
import { LIMITS } from './schemas';
import { HALF, partCount, shapeOf } from './roomShape';
import { isFlatSurface, objectFrame, surfaceLocal, surfacePoint } from './walls';
import { ancestors, byId, childrenOf, depthOf, descendants, heightOf, newGroupObject, thingsIn, thingsOf } from './tree';
import { scaleMembers, turnMembers } from './transform';

export { nextGroupName } from './tree';

/** Where an object stands in the world: a standing one's foot, a poster's middle. */
export function worldPointOf(o: ThingObject, room: RoomDimensions): Vec3 {
  if (o.kind !== 'wall') return { ...o.position };
  return surfacePoint(objectFrame(o, room), o.local.x, o.local.y);
}

/** The middle of what the objects spread over, at their lowest point (the spot of a new group). */
export function groupAnchor(members: readonly ThingObject[], room: RoomDimensions): Vec3 {
  if (!members.length) return { x: 0, y: 0, z: 0 };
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
function coordLimits(o: ThingObject, room: RoomDimensions): { coef: Record<Axis, number>; cur: number; min: number; max: number }[] {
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
export function clampShift(members: readonly ThingObject[], shift: Vec3, room: RoomDimensions): Vec3 {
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
export function shiftMembers(members: readonly ThingObject[], shift: Vec3, room: RoomDimensions): ThingObject[] {
  const d = clampShift(members, shift, room);
  return members.map((o) => shiftThing(o, d, room));
}

function shiftThing(o: ThingObject, d: Vec3, room: RoomDimensions): ThingObject {
  if (o.kind !== 'wall') return { ...o, position: { x: tidy(o.position.x + d.x), y: tidy(o.position.y + d.y), z: tidy(o.position.z + d.z) } };
  const f = objectFrame(o, room);
  const p = surfacePoint(f, o.local.x, o.local.y);
  const l = surfaceLocal(f, { x: p.x + d.x, y: p.y + d.y, z: p.z + d.z });
  return { ...o, local: { x: tidy(l.x), y: tidy(l.y) } };
}

const shiftPoint = (p: Vec3, d: Vec3): Vec3 => ({ x: tidy(p.x + d.x), y: tidy(p.y + d.y), z: tidy(p.z + d.z) });

/**
 * A group and everything in it moved by one world shift, stopping where the first object in it
 * would leave its bounds (see `clampShift`); the points of the group and the groups inside it go
 * along. Only what moved is returned.
 */
export function shiftGroup(group: GroupObject, objects: readonly SubspaceObject[], shift: Vec3, room: RoomDimensions): SubspaceObject[] {
  const inside = descendants(group.id, objects);
  const things = inside.filter(isThing);
  const d = things.length ? clampShift(things, shift, room) : shift;
  if (Math.abs(d.x) + Math.abs(d.y) + Math.abs(d.z) < 1e-9) return [];
  return [group, ...inside].map((o) => (isGroup(o) ? { ...o, position: shiftPoint(o.position, d) } : shiftThing(o, d, room)));
}

const wrap = (a: number) => {
  const r = ((((a + 180) % 360) + 360) % 360) - 180;
  return r === -180 && a > 0 ? 180 : r;
};

/**
 * A group and everything in it turned by `deg` round its point, about the vertical: objects go round
 * the point and turn themselves as one rigid thing does (see `turnMembers`), the points of the groups
 * inside go round too, and every group keeps how far it has been turned.
 */
export function turnGroup(group: GroupObject, objects: readonly SubspaceObject[], deg: number, room: RoomDimensions): SubspaceObject[] {
  if (!deg) return [];
  const inside = descendants(group.id, objects);
  const c = group.position;
  const things = turnMembers(inside.filter(isThing), 'yaw', deg, c, room);
  const r = (deg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const groups = [group, ...inside.filter(isGroup)].map((g) => {
    const dx = g.position.x - c.x;
    const dz = g.position.z - c.z;
    const at = g === group ? g.position : { x: tidy(c.x + dx * cos + dz * sin), y: g.position.y, z: tidy(c.z - dx * sin + dz * cos) };
    return { ...g, position: at, rotation: tidy(wrap(g.rotation + deg)) };
  });
  return [...groups, ...things];
}

/**
 * A group and everything in it made `factor` times bigger round its point (sizes and distances
 * alike, so the shape holds); the factor is kept within what every object's own size allows. Returns
 * what changed and the factor used.
 */
export function scaleGroup(group: GroupObject, objects: readonly SubspaceObject[], factor: number, room: RoomDimensions): { list: SubspaceObject[]; factor: number } {
  const inside = descendants(group.id, objects);
  const c = group.position;
  const things = inside.filter(isThing);
  const scaled = things.length ? scaleMembers(things, factor, c, room, false) : { list: [], factor };
  const f = scaled.factor;
  if (Math.abs(f - 1) < 1e-6) return { list: [], factor: 1 };
  const grow = (p: Vec3): Vec3 => ({ x: tidy(c.x + (p.x - c.x) * f), y: tidy(c.y + (p.y - c.y) * f), z: tidy(c.z + (p.z - c.z) * f) });
  const groups = [group, ...inside.filter(isGroup)].map((g) => ({ ...g, position: g === group ? g.position : grow(g.position), scale: tidy(Math.min(20, Math.max(0.05, g.scale * f))) }));
  return { list: [...groups, ...scaled.list], factor: f };
}

/** The group's point moved alone, its objects staying where they are. */
export function moveGroupPoint(group: GroupObject, to: Vec3): GroupObject {
  return { ...group, position: { x: tidy(to.x), y: tidy(to.y), z: tidy(to.z) } };
}

/** The middle of everything in a group (where «В середину» puts its point); its own point if it is empty. */
export function groupMiddle(group: GroupObject, objects: readonly SubspaceObject[], room: RoomDimensions): Vec3 {
  const things = thingsIn(group.id, objects);
  return things.length ? groupAnchor(things, room) : { ...group.position };
}

/**
 * A new group around the picked objects. Only the outermost of them go in (an object inside a
 * picked group stays in that group). The new group stands where they all were: in their common
 * group, or on its own if they came from different places. Null when nothing is picked or the
 * tree would grow past GROUP_DEPTH levels.
 */
export function makeGroup(picked: readonly SubspaceObject[], objects: readonly SubspaceObject[], name: string, room: RoomDimensions): { group: GroupObject; members: SubspaceObject[] } | null {
  const all = byId(objects);
  const ids = new Set(picked.map((o) => o.id));
  const top = picked.filter((o) => !ancestors(o, all).some((a) => ids.has(a.id)));
  if (!top.length) return null;
  const parents = new Set(top.map((o) => o.parent ?? ''));
  const parentId = parents.size === 1 ? top[0]!.parent : undefined;
  const group = newGroupObject(
    newId('g_'),
    name,
    groupAnchor(
      top.flatMap((o) => thingsOf(o, objects)),
      room,
    ),
    parentId,
  );
  // Levels of groups once it is made: those around it, itself, and the deepest picked group with what it holds.
  const parent = parentId ? all.get(parentId) : undefined;
  const around = parent ? depthOf(parent, all) + 1 : 0;
  const below = Math.max(0, ...top.map((o) => (isGroup(o) ? 1 + heightOf(o, objects) : 0)));
  if (around + 1 + below > GROUP_DEPTH) return null;
  return { group, members: top.map((o) => ({ ...o, parent: group.id })) };
}

/** A group taken apart: what was right inside it goes up to the group around it (or stands alone). */
export function ungroupMembers(group: GroupObject, objects: readonly SubspaceObject[]): SubspaceObject[] {
  return childrenOf(group.id, objects).map((o) => {
    const out = { ...o };
    if (group.parent) out.parent = group.parent;
    else delete out.parent;
    return out;
  });
}

/** The object out of its group, one level up (or on its own). */
export function leaveGroupOf(o: SubspaceObject, objects: readonly SubspaceObject[]): SubspaceObject {
  const out = { ...o };
  const p = o.parent ? objects.find((x) => x.id === o.parent) : undefined;
  if (p?.parent) out.parent = p.parent;
  else delete out.parent;
  return out;
}

/** Each object id inside a rule's targets swapped for its copy's, where the copy has one. */
function remapTargets<T>(v: T, ids: ReadonlyMap<string, string>): T {
  if (Array.isArray(v)) return v.map((x) => remapTargets(x, ids)) as T;
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(o)) out[k] = remapTargets(x, ids);
  if (o.kind === 'object' && typeof o.id === 'string' && ids.has(o.id)) out.id = ids.get(o.id);
  return out as T;
}

/**
 * A copy of a group with everything in it, a little to the side (like a copy of one object), so
 * it doesn't hide the original. Every copy gets new ids; a rule inside it that names something
 * inside the group names that thing's copy.
 */
export function duplicateGroup(group: GroupObject, objects: readonly SubspaceObject[], room: RoomDimensions): SubspaceObject[] {
  const sub = [group, ...descendants(group.id, objects)];
  const ids = new Map(sub.map((o) => [o.id, newId(isGroup(o) ? 'g_' : 'o_')]));
  const copies = sub.map((o) => {
    const c = structuredClone(o) as SubspaceObject;
    c.id = ids.get(o.id)!;
    if (o !== group && o.parent) c.parent = ids.get(o.parent) ?? o.parent;
    c.rules = remapTargets(c.rules, ids).map((r) => ({ ...r, id: newId('r_') }));
    // A copy is an object of its own; "Поставить ещё" makes a linked one.
    if (c.kind !== 'group') delete c.link;
    return c;
  });
  const top = copies[0] as GroupObject;
  const moved = new Map(shiftGroup(top, copies, { x: 0.6, y: 0, z: 0 }, room).map((o) => [o.id, o]));
  return copies.map((c) => moved.get(c.id) ?? c);
}
