import type { PlayerRole } from '../../types/player';
import type { AccessMode, RoomMember, RoomSettings } from '../../types/room';
import type { ErrorCode } from '../protocol';

/**
 * Who owns a subspace and who may enter, edit or chat in it. Persisted by whoever hosts the room
 * (the server's database, or IndexedDB in the host's tab) — the authority only reads and edits it.
 */
export interface AccessRecord {
  ownerId: string;
  access: AccessMode;
  /** Opaque hash produced by the host's `hashPassword`, or null for no password. */
  passwordHash: string | null;
  /** Guests may come in while the owner is not inside. */
  openWhenAway: boolean;
  chatEnabled: boolean;
  guestbookEnabled: boolean;
  whitelist: RoomMember[];
  editors: RoomMember[];
  bans: RoomMember[];
  mutes: RoomMember[];
  /** The subspace's staff (a barista): rules can tell them apart ("игрок - сотрудник"). No editing rights. */
  crew: RoomMember[];
  /** 18+: only those who said they are 18 or older come in (the owner and the site's staff always do). */
  adult: boolean;
  /** The site's staff put the 18+ mark: only they take it off. */
  adultByStaff: boolean;
}

export type Admission = { ok: true; role: PlayerRole } | { ok: false; code: ErrorCode };

export function defaultAccess(ownerId: string): AccessRecord {
  return { ownerId, access: 'link', passwordHash: null, openWhenAway: true, chatEnabled: true, guestbookEnabled: true, whitelist: [], editors: [], bans: [], mutes: [], crew: [], adult: false, adultByStaff: false };
}

/** Rows saved before a field existed get its default. */
export function normalizeAccess(rec: Partial<AccessRecord> & { ownerId: string }): AccessRecord {
  return { ...defaultAccess(rec.ownerId), ...rec };
}

const has = (list: readonly RoomMember[], id: string) => list.some((m) => m.id === id);

export function roleOf(rec: AccessRecord, member: RoomMember): PlayerRole {
  if (member.id === rec.ownerId) return 'owner';
  if (member.staff) return 'admin';
  return has(rec.editors, member.id) ? 'editor' : 'guest';
}

/**
 * The entry rules, in order: staff and the owner always pass; then bans (even editors); editors;
 * the owner's presence (unless the subspace is open while they're away); the access mode; the
 * password. `passwordOk` is only called when a password is set.
 */
export async function admit(
  rec: AccessRecord,
  member: RoomMember,
  password: string | null,
  passwordOk: (password: string, hash: string) => Promise<boolean>,
  ownerPresent = true,
): Promise<Admission> {
  const role = roleOf(rec, member);
  if (role === 'owner' || role === 'admin') return { ok: true, role };
  if (has(rec.bans, member.id)) return { ok: false, code: 'banned' };
  // 18+ comes before everything else that lets someone in: an editor under 18 stays out too.
  if (rec.adult && !member.adult) return { ok: false, code: 'adultOnly' };
  if (role === 'editor') return { ok: true, role };
  if (!rec.openWhenAway && !ownerPresent) return { ok: false, code: 'ownerAway' };
  if (rec.access === 'private') return { ok: false, code: 'notAllowed' };
  if (rec.access === 'whitelist' && !has(rec.whitelist, member.id)) return { ok: false, code: 'notAllowed' };
  if (rec.passwordHash) {
    if (!password) return { ok: false, code: 'passwordRequired' };
    if (!(await passwordOk(password, rec.passwordHash))) return { ok: false, code: 'wrongPassword' };
  }
  return { ok: true, role };
}

/** Whether someone already inside may stay after the rules changed (password changes don't evict). */
export function mayStay(rec: AccessRecord, member: RoomMember): boolean {
  if (member.id === rec.ownerId || member.staff) return true;
  if (has(rec.bans, member.id)) return false;
  if (rec.adult && !member.adult) return false;
  if (has(rec.editors, member.id)) return true;
  if (rec.access === 'private') return false;
  if (rec.access === 'whitelist') return has(rec.whitelist, member.id);
  return true;
}

export function isMuted(rec: AccessRecord, id: string): boolean {
  return has(rec.mutes, id);
}

export function toSettings(rec: AccessRecord, handle: string, name: string): RoomSettings {
  return {
    handle,
    name,
    access: rec.access,
    hasPassword: rec.passwordHash !== null,
    openWhenAway: rec.openWhenAway,
    chatEnabled: rec.chatEnabled,
    guestbookEnabled: rec.guestbookEnabled,
    whitelist: rec.whitelist,
    editors: rec.editors,
    bans: rec.bans,
    mutes: rec.mutes,
    crew: rec.crew,
    adult: rec.adult,
    adultByStaff: rec.adultByStaff,
  };
}

export function addMember(list: RoomMember[], m: RoomMember): RoomMember[] {
  const clean = { id: m.id, username: m.username };
  return has(list, m.id) ? list.map((x) => (x.id === m.id ? clean : x)) : [...list, clean];
}

export function removeMember(list: RoomMember[], id: string): RoomMember[] {
  return list.filter((m) => m.id !== id);
}
