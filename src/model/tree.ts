import type { Vec3 } from '../types/character';
import { GROUP_DEPTH, isGroup, isThing, type GroupObject, type SubspaceObject, type ThingObject } from '../types/subspace';

/**
 * The room's objects as a tree: groups (folders) hold objects and other groups through each one's
 * `parent`. The room keeps one flat list; these helpers read the tree out of it.
 */

export type ById = ReadonlyMap<string, SubspaceObject>;

export function byId(objects: readonly SubspaceObject[]): Map<string, SubspaceObject> {
  return new Map(objects.map((o) => [o.id, o]));
}

/** The group an object is in, if that group is really there. */
export function parentOf(o: SubspaceObject, all: ById): GroupObject | null {
  const p = o.parent ? all.get(o.parent) : undefined;
  return p && isGroup(p) ? p : null;
}

/** The groups around an object, the nearest first. */
export function ancestors(o: SubspaceObject, all: ById): GroupObject[] {
  const out: GroupObject[] = [];
  const seen = new Set<string>([o.id]);
  for (let p = parentOf(o, all); p && !seen.has(p.id); p = parentOf(p, all)) {
    out.push(p);
    seen.add(p.id);
  }
  return out;
}

/** The objects and groups right inside a group, in the room's order. */
export function childrenOf(groupId: string | null, objects: readonly SubspaceObject[]): SubspaceObject[] {
  return objects.filter((o) => (o.parent ?? null) === groupId);
}

/** Everything inside a group, at any depth (groups too), in the room's order. */
export function descendants(groupId: string, objects: readonly SubspaceObject[]): SubspaceObject[] {
  const inside = new Set<string>([groupId]);
  // The list is not in tree order: keep sweeping until nothing new joins.
  for (let grew = true; grew; ) {
    grew = false;
    for (const o of objects) {
      if (o.parent && inside.has(o.parent) && !inside.has(o.id)) {
        inside.add(o.id);
        grew = true;
      }
    }
  }
  inside.delete(groupId);
  return objects.filter((o) => inside.has(o.id));
}

/** The objects with a picture inside a group, at any depth. */
export function thingsIn(groupId: string, objects: readonly SubspaceObject[]): ThingObject[] {
  return descendants(groupId, objects).filter(isThing);
}

/** The object itself if it has a picture, or what a group holds. */
export function thingsOf(o: SubspaceObject, objects: readonly SubspaceObject[]): ThingObject[] {
  return isThing(o) ? [o] : thingsIn(o.id, objects);
}

/** How deep an object sits: 0 on its own, 1 in a group, 2 in a group in a group... */
export function depthOf(o: SubspaceObject, all: ById): number {
  return ancestors(o, all).length;
}

/** How many levels of groups a group holds below itself (0: no group inside it). */
export function heightOf(g: GroupObject, objects: readonly SubspaceObject[]): number {
  let h = 0;
  for (const c of childrenOf(g.id, objects)) if (isGroup(c)) h = Math.max(h, 1 + heightOf(c, objects));
  return h;
}

/** Shown in the room: it and every group around it are visible. */
export function shownIn(o: SubspaceObject, all: ById): boolean {
  return o.visible && ancestors(o, all).every((g) => g.visible);
}

/** Locked in the editor: it or any group around it is locked. */
export function lockedIn(o: SubspaceObject, all: ById): boolean {
  return !!o.locked || ancestors(o, all).some((g) => !!g.locked);
}

/**
 * The objects with a picture as the room shows them: hidden or locked when a group around them is
 * (each keeps its own flag in the room; this is only how it looks and acts). Unchanged objects are
 * the same objects, so views can tell what really changed.
 */
export function thingsAsShown(objects: readonly SubspaceObject[]): ThingObject[] {
  if (!objects.some(isGroup)) return objects as ThingObject[];
  const all = byId(objects);
  const out: ThingObject[] = [];
  for (const o of objects) {
    if (!isThing(o)) continue;
    if (!o.parent) {
      out.push(o);
      continue;
    }
    const visible = shownIn(o, all);
    const locked = lockedIn(o, all);
    out.push(visible === o.visible && locked === !!o.locked ? o : { ...o, visible, ...(locked ? { locked } : {}) });
  }
  return out;
}

/**
 * Whether `child` may go into the group `into`: not into itself or anything inside it, and the
 * tree stays within GROUP_DEPTH levels of groups.
 */
export function canNest(child: SubspaceObject, into: GroupObject | null, objects: readonly SubspaceObject[]): boolean {
  if (!into) return true;
  if (into.id === child.id) return false;
  const all = byId(objects);
  if (ancestors(into, all).some((g) => g.id === child.id)) return false;
  // Levels of groups once it is in: those around `into`, `into` itself, the child if a group, and what it holds.
  const levels = depthOf(into, all) + 1 + (isGroup(child) ? 1 + heightOf(child, objects) : 0);
  return levels <= GROUP_DEPTH;
}

/**
 * A room's tree made sound with the least change: a `parent` that names no group, closes a loop or
 * goes past GROUP_DEPTH is dropped (the object stands on its own then).
 */
export function tidyParents<T extends SubspaceObject>(objects: readonly T[]): T[] {
  const groups = new Map<string, SubspaceObject>(objects.filter(isGroup).map((g) => [g.id, g]));
  const ok = new Map<string, boolean>();
  const sound = (o: SubspaceObject): boolean => {
    const known = ok.get(o.id);
    if (known !== undefined) return known;
    ok.set(o.id, false); // a loop comes back here and finds false
    let levels = isGroup(o) ? 1 : 0;
    let good = true;
    const seen = new Set<string>([o.id]);
    for (let p = o.parent ? groups.get(o.parent) : undefined; p; p = p.parent ? groups.get(p.parent) : undefined) {
      if (seen.has(p.id)) {
        good = false;
        break;
      }
      seen.add(p.id);
      levels++;
    }
    if (o.parent && !groups.has(o.parent)) good = false;
    if (levels > GROUP_DEPTH) good = false;
    ok.set(o.id, good);
    return good;
  };
  let changed = false;
  const out = objects.map((o) => {
    if (!o.parent || sound(o)) return o;
    changed = true;
    const copy = { ...o };
    delete copy.parent;
    return copy;
  });
  // Dropping one parent may have made another sound or not: once more until it settles.
  return changed ? tidyParents(out) : (objects as T[]);
}

/** A new group with nothing in it yet, standing at `at`. */
export function newGroupObject(id: string, name: string, at: Vec3, parent?: string): GroupObject {
  return { kind: 'group', id, name, ...(parent ? { parent } : {}), position: { ...at }, rotation: 0, scale: 1, visible: true, enabled: true, rules: [], localVars: {} };
}

/** «Группа 3»: the first number no group in the room is called by yet. */
export function nextGroupName(objects: readonly SubspaceObject[], base: string): string {
  const taken = new Set(objects.filter(isGroup).map((g) => g.name));
  for (let n = 1; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}
