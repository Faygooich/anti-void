/**
 * How subspace lists are ordered. There are no likes: a subspace's worth is how many different
 * guests left a drawing in its guestbook. There is deliberately no order by name or by date.
 */
export type SubspaceSort = 'value' | 'visits' | 'online';

export const SUBSPACE_SORTS: readonly SubspaceSort[] = ['value', 'visits', 'online'];
export const DEFAULT_SUBSPACE_SORT: SubspaceSort = 'value';

export const isSubspaceSort = (v: unknown): v is SubspaceSort => typeof v === 'string' && (SUBSPACE_SORTS as readonly string[]).includes(v);

export interface Ranked {
  /** Different guests (not the owner) who left a drawing in the guestbook. */
  drawings: number;
  /** Different accounts (not the owner) that have ever been inside. */
  visits: number;
  /** People inside right now. */
  online: number;
  modifiedAt: string;
}

const KEYS: Record<SubspaceSort, readonly ('drawings' | 'visits' | 'online')[]> = {
  value: ['drawings', 'visits', 'online'],
  visits: ['visits', 'drawings', 'online'],
  online: ['online', 'drawings', 'visits'],
};

/** Highest first; ties go to the other two measures, then to the one changed most recently. */
export function compareSubspaces(sort: SubspaceSort): (a: Ranked, b: Ranked) => number {
  const keys = KEYS[sort];
  return (a, b) => {
    for (const k of keys) if (a[k] !== b[k]) return b[k] - a[k];
    return b.modifiedAt.localeCompare(a.modifiedAt);
  };
}

export const sortSubspaces = <T extends Ranked>(list: readonly T[], sort: SubspaceSort): T[] => [...list].sort(compareSubspaces(sort));

/** Guestbook worth: one per guest who drew something, however many drawings they left. */
export function drawingAuthors(entries: readonly { authorId: string; drawing: string | null }[], ownerId: string): number {
  return new Set(entries.filter((e) => e.drawing && e.authorId !== ownerId).map((e) => e.authorId)).size;
}
