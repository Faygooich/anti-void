import { isGroup, type SubspaceObject } from '../types/subspace';
import { ancestors, byId, canNest, descendants } from './tree';

/**
 * The editor's object list as a tree (editor/object/ObjectTree.tsx): what a search and the filters
 * leave in it, and where a row dropped somewhere goes. Pure, so it is tested without a page.
 */

/** The list's filters, one at a time (the author's pick from variant 7). */
export const TREE_CHIPS = ['groups', 'npc', 'rules', 'hidden', 'locked'] as const;
export type TreeChip = (typeof TREE_CHIPS)[number];

const CHIP_PASS: Record<Exclude<TreeChip, 'groups'>, (o: SubspaceObject) => boolean> = {
  npc: (o) => o.kind === 'npc',
  rules: (o) => o.rules.length > 0,
  hidden: (o) => !o.visible,
  locked: (o) => !!o.locked,
};

/** Whether the words typed (lower case) match an object: in its name, or in one of its tags. */
export function nameHits(o: SubspaceObject, q: string): boolean {
  if (!q) return true;
  return o.name.toLowerCase().includes(q) || !!o.tags?.some((tag) => tag.toLowerCase().includes(q));
}

/**
 * What the list shows while searching or filtered (null: everything as usual). A thing shows when it
 * passes; a group when it passes itself (with everything in it, when found by its name and no chip
 * narrows it) or when something inside it shows. «Только группы» keeps the groups alone.
 */
export function treeFilter(objects: readonly SubspaceObject[], query: string, chip: TreeChip | null): Set<string> | null {
  const q = query.trim().toLowerCase();
  if (!q && !chip) return null;
  const keep = new Set<string>();
  const all = byId(objects);
  const passes = (o: SubspaceObject) => nameHits(o, q) && (!chip || (chip === 'groups' ? isGroup(o) : CHIP_PASS[chip](o)));
  for (const o of objects) {
    if (!passes(o)) continue;
    keep.add(o.id);
    for (const g of ancestors(o, all)) keep.add(g.id);
    if (isGroup(o) && q && !chip) for (const d of descendants(o.id, objects)) keep.add(d.id);
  }
  return keep;
}

export type DropAt = { kind: 'into'; id: string } | { kind: 'before' | 'after'; id: string };

/**
 * Where an object dropped at `at` goes: its new group and its place in the room's list (counted
 * without it, as the room's own move counts). Null when it can't go there (into itself, too deep).
 */
export function dropPlan(objects: readonly SubspaceObject[], moved: SubspaceObject, at: DropAt): { parent: string | undefined; index: number } | null {
  const rest = objects.filter((o) => o.id !== moved.id);
  const all = byId(objects);
  const target = all.get(at.id);
  if (!target || target.id === moved.id) return null;
  if (at.kind === 'into') {
    if (!isGroup(target) || !canNest(moved, target, objects)) return null;
    // At the end of the group: after the last thing in it in the list (or right after the group).
    const inside = descendants(target.id, rest);
    const last = inside.length ? Math.max(...inside.map((o) => rest.indexOf(o))) : rest.indexOf(target);
    return { parent: target.id, index: last + 1 };
  }
  const parentId = target.parent;
  const parent = parentId ? all.get(parentId) : undefined;
  if (parent && (!isGroup(parent) || !canNest(moved, parent, objects))) return null;
  if (isGroup(moved) && ancestors(target, all).some((g) => g.id === moved.id)) return null;
  const i = rest.indexOf(target);
  return { parent: parentId, index: at.kind === 'before' ? i : i + 1 };
}
