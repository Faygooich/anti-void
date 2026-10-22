/**
 * What a staff member may do, as separate switches. The admin has all of them always; a moderator
 * has the "Модератор" set until the admin changes it for that person.
 * In-game chat commands are not here: they stay with the admin.
 */
export const STAFF_PERMS = ['ban', 'kick', 'deleteSubspace', 'guestbook', 'reportsView', 'reportsHandle', 'supportView', 'usersView', 'punish'] as const;
export type StaffPerm = (typeof STAFF_PERMS)[number];

/** The ready set a freshly appointed moderator gets: everything except deleting whole subspaces. */
export const MODERATOR_PERMS: readonly StaffPerm[] = STAFF_PERMS.filter((p) => p !== 'deleteSubspace');

export const isStaffPerm = (s: string): s is StaffPerm => (STAFF_PERMS as readonly string[]).includes(s);

/** Keeps known switches only, in the canonical order. */
export function cleanPerms(list: readonly string[]): StaffPerm[] {
  return STAFF_PERMS.filter((p) => list.includes(p));
}
