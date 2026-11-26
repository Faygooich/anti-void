import type { SubspaceObject, ThingObject } from '../types/subspace';
import { newId } from '../utils/random';

/**
 * What a linked copy keeps of its own: where it stands, its variables, and what only it is in the
 * room (the group it is in, its lock, a rule's walk or glide under way, a copy's lifetime). Everything
 * else — the picture, the size, the rules, the light — is the same in every copy.
 */
const OWN = ['id', 'position', 'local', 'wallId', 'localVars', 'link', 'parent', 'temp', 'unbounded', 'locked', 'path', 'glide'] as const;

/** The objects linked with `obj` (itself left out; a group is never linked). */
export function linkedWith(objects: readonly SubspaceObject[], obj: SubspaceObject): ThingObject[] {
  if (obj.kind === 'group' || !obj.link) return [];
  return objects.filter((o): o is ThingObject => o.kind !== 'group' && o.link === obj.link && o.id !== obj.id);
}

/** `copy` made the same as `source`, keeping its own place and variables (null: they differ in kind). */
export function followLinked(copy: ThingObject, source: ThingObject): ThingObject | null {
  if (copy.kind !== source.kind) return null;
  const next = structuredClone(source) as unknown as Record<string, unknown>;
  const own = copy as unknown as Record<string, unknown>;
  for (const key of OWN) {
    if (key in own && own[key] !== undefined) next[key] = structuredClone(own[key]);
    else delete next[key];
  }
  return next as unknown as ThingObject;
}

/** Whether `a` and `b` already look and behave the same (nothing to send). */
export function sameLinked(a: ThingObject, b: ThingObject): boolean {
  const next = followLinked(a, b);
  return !!next && JSON.stringify(next) === JSON.stringify(a);
}

/** "Сделать шаблоном": the object becomes the first of a set of linked copies. */
export function makeLinked(obj: ThingObject): ThingObject {
  return obj.link ? obj : { ...obj, link: newId('l_') };
}

/** "Отвязать": an ordinary object again, no longer following the others. */
export function unlinked(obj: ThingObject): ThingObject {
  const next = { ...obj };
  delete next.link;
  return next;
}

/** "Поставить ещё": one more copy, a step aside, in the same group, with the same rules (the same ids: they are one set of rules). */
export function anotherLinked(obj: ThingObject): ThingObject {
  const copy = structuredClone(obj);
  copy.id = newId('o_');
  copy.localVars = structuredClone(obj.localVars);
  delete copy.path;
  delete copy.glide;
  if (copy.kind === 'wall') copy.local = { x: copy.local.x + 0.6, y: copy.local.y };
  else copy.position = { ...copy.position, x: copy.position.x + 0.8 };
  return copy;
}
