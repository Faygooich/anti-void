import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { autoEligible, badgeAssetIds as assetsOfBadge, badgeDataSchema, BUILTIN_BADGES, isRoleSign, type BadgeData, type BadgeDef, type BadgeView, type ProfileStats, type RoleSign } from '../src/model/badges';
import { RESERVED_NAMES } from '../src/model/handle';
import { isLoginProvider, type LoginProvider } from './externalLogin';
import { emptyProfile, profileAssetIds, readProfile, type ProfileData } from '../src/model/profile';
import { animationProfileSchema, characterSchema, describeIssue, repairSubspace, subspaceSchema } from '../src/model/schemas';
import { windowLookAssetIds, windowLookSchema } from '../src/model/look';
import type { VarValue } from '../src/types/interaction';
import { stickerPlaceSchema, STICKERS_HANGING_MAX, type Sticker, type StickerChanges, type StickerStyle } from '../src/model/stickers';
import type { SupportGrant, SupportOrderDraft, SupportOrderView, SupportWallSticker } from '../src/model/support';
import type { AccessRecord } from '../src/network/authority/access';
import type { AnimationProfile, CharacterData } from '../src/types/character';
import type { AccessMode, GuestbookEntry, RoomMember } from '../src/types/room';
import type { TopMetric } from '../src/model/sociology';
import type { Achievement, SubspaceData } from '../src/types/subspace';
import { GROUP_PHOTO_MAX, photoBackdropKey, photoBackdropSchema, photoCameraSchema, photoPoseSchema, samePlacement, type PhotoBackdrop, type PhotoCamera, type PhotoEntry, type PhotoPut, type PhotoScene } from '../src/model/groupPhoto';
import type { BadgeEvent } from '../src/model/badges';
import type { BoardEntry } from '../src/network/authority/RoomAuthority';
import type { ReportCounts, ReportGroup, ReportItem, ReportKind, ReportTarget } from '../src/model/reports';
import type { EarnedAchievement } from '../src/model/profile';
import { cleanPerms, MODERATOR_PERMS, STAFF_PERMS, type StaffPerm } from '../src/model/staffPerms';
import type { ActiveSanction, SanctionKind, StaffNotice } from '../src/model/sanctions';
import type { Notice, NoticeAdminView, NoticeAudience } from '../src/model/notices';
import { LADDER_DAYS, type PunishmentMark } from '../src/model/ladder';

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

// node:sqlite prints an ExperimentalWarning on load; it is stable enough for this and the noise
// in the server log would only confuse people.
const originalEmit = process.emitWarning;
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  if (String(warning).includes('SQLite')) return;
  (originalEmit as (...a: unknown[]) => void).call(process, warning, ...rest);
}) as typeof process.emitWarning;
// getBuiltinModule rather than import(): bundlers and vitest don't all know node:sqlite as a builtin.
const sqlite = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const Database = sqlite.DatabaseSync;

/** `admin` comes from the ADMINS list (can't be banned or demoted); moderators are appointed by an admin. */
export type UserRole = 'user' | 'moderator' | 'admin';

export interface User {
  id: string;
  username: string;
  createdAt: string;
  activeMatiaId: string | null;
  role: UserRole;
  /** When the account will be erased at its owner's wish (ms), or null. Signing in before then takes the wish back. */
  deleteAt?: number | null;
  /** What the player said about their age: 14 («мне есть 14») or 18 («мне есть 18»); null until they have said. */
  age?: 14 | 18 | null;
  /** Outside sign-ins tied to the account (Telegram, Google). */
  logins?: LoginProvider[];
  /** The edition of «Правила» + «Согласие» the account accepted (model/consent.ts); 0 = none yet. */
  consent?: number;
}

export interface AccountBan {
  reason: string;
  /** ms since epoch, or null for a permanent ban. */
  until: number | null;
}

export interface AdminUserRow {
  id: string;
  username: string;
  role: UserRole;
  createdAt: string;
  ban: AccountBan | null;
  subspaces: number;
  /** When the account was last inside a subspace (ms), or null if never since logging began. */
  lastPlayedAt: number | null;
  /** When the account last had the site open (ms), or null if never since that was recorded. */
  lastSiteAt: number | null;
  /** Time spent inside subspaces over the last 7 days, ms. */
  weekMs: number;
}

/** One stay of an account in a subspace (the admin's play history). */
export interface PlaySessionRow {
  subspaceId: string;
  /** null when the subspace has since been deleted. */
  handle: string | null;
  name: string | null;
  access: AccessMode | null;
  hasPassword: boolean;
  startedAt: number;
  /** null while the stay goes on. */
  endedAt: number | null;
}

export interface StoredMatia {
  character: CharacterData;
  createdAt: string;
  modifiedAt: string;
}

export interface SubspaceRow {
  id: string;
  handle: string;
  ownerId: string;
  ownerName: string;
  name: string;
  version: number;
  access: AccessMode;
  hasPassword: boolean;
  openWhenAway: boolean;
  objectCount: number;
  /** Different guests (not the owner) who left a drawing in the guestbook — the subspace's worth. */
  drawings: number;
  /** Different accounts (not the owner) that have ever been inside. */
  visits: number;
  createdAt: string;
  modifiedAt: string;
  /** Its cover picture (an asset), or null: a snapshot of the room or a picture of the owner's. */
  cover: string | null;
  /** 18+: shown and open only to accounts that said they are 18 or older. */
  adult: boolean;
}

export interface StoredSubspace extends SubspaceRow {
  subspace: SubspaceData;
  accessRecord: AccessRecord;
}

type MemberKind = 'editor' | 'whitelist' | 'ban' | 'mute' | 'crew';

const SCHEMA_VERSION = 2;
/** A session unused this long (since its last_seen) is signed out. */
export const SESSION_TTL_MS = 90 * 24 * 3600_000;
/** last_seen is written at most this often, so active sessions don't cost a write per request. */
const SESSION_TOUCH_MS = 3600_000;
/** An account its owner asked to delete is erased this long after (signing in before then keeps it). */
export const DELETE_AFTER_MS = 30 * 24 * 3600_000;
/** Nobody can take an erased account's name for this long: no impostor right after someone left. */
export const NAME_HELD_MS = 90 * 24 * 3600_000;
/** Who an erased account's guestbook entries and stickers belong to from then on. */
export const DELETED_AUTHOR = 'deleted';
/** An account's last address is kept this long after its last sign-in (the author's choice, 2026-11-15). */
export const IP_KEEP_MS = 90 * 24 * 3600_000;
/** Play history is kept this long. */
export const PLAY_HISTORY_MS = 30 * 24 * 3600_000;
/** Leaving and coming back to the same subspace within this long continues the same stay (a dropped connection). */
const PLAY_REJOIN_MS = 2 * 60_000;
const WEEK_MS = 7 * 24 * 3600_000;
/** The WAL file is cut back to this after a checkpoint, so one burst of writes doesn't hold disk forever. */
const WAL_LIMIT_BYTES = 16 * 1024 * 1024;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  active_matia TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  last_seen TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tempers (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  modified_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS matias (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  modified_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS subspaces (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  version INTEGER NOT NULL,
  access TEXT NOT NULL,
  password TEXT,
  object_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  modified_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS subspaces_owner ON subspaces(owner_id);
CREATE INDEX IF NOT EXISTS subspaces_access ON subspaces(access);
CREATE TABLE IF NOT EXISTS subspace_members (
  subspace_id TEXT NOT NULL REFERENCES subspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (subspace_id, user_id, kind)
);
CREATE INDEX IF NOT EXISTS members_user ON subspace_members(user_id, kind);
CREATE TABLE IF NOT EXISTS account_bans (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  until INTEGER,
  by_user TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ip_bans (
  ip TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  until INTEGER
);
CREATE TABLE IF NOT EXISTS guestbook_entries (
  id TEXT PRIMARY KEY,
  book_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  username TEXT NOT NULL,
  matia_name TEXT NOT NULL,
  text TEXT NOT NULL,
  portrait TEXT,
  drawing TEXT,
  link TEXT,
  created_at TEXT NOT NULL,
  created_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS guestbook_book ON guestbook_entries(book_id, created_ms);
CREATE INDEX IF NOT EXISTS guestbook_author ON guestbook_entries(book_id, author_id, created_ms);
CREATE TABLE IF NOT EXISTS player_vars (
  subspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (subspace_id, user_id, name)
);
CREATE TABLE IF NOT EXISTS subspace_visits (
  subspace_id TEXT NOT NULL REFERENCES subspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  first_at TEXT NOT NULL,
  PRIMARY KEY (subspace_id, user_id)
);
CREATE TABLE IF NOT EXISTS play_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  subspace_id TEXT NOT NULL,
  started_ms INTEGER NOT NULL,
  seen_ms INTEGER NOT NULL,
  ended_ms INTEGER
);
CREATE INDEX IF NOT EXISTS play_user ON play_sessions(user_id, started_ms);
CREATE INDEX IF NOT EXISTS play_room ON play_sessions(user_id, subspace_id, ended_ms);
CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS profile_stickers (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL,
  username TEXT NOT NULL,
  matia_name TEXT NOT NULL,
  drawing TEXT NOT NULL,
  caption TEXT NOT NULL,
  style TEXT NOT NULL,
  place TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  hanging INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  created_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS stickers_owner ON profile_stickers(owner_id, hanging, created_ms);
CREATE INDEX IF NOT EXISTS stickers_author ON profile_stickers(owner_id, author_id, created_ms);
CREATE TABLE IF NOT EXISTS support_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  anon INTEGER NOT NULL,
  hide_amount INTEGER NOT NULL,
  drawing TEXT,
  style TEXT,
  spot TEXT,
  status TEXT NOT NULL,
  payment_id TEXT,
  created_ms INTEGER NOT NULL,
  paid_ms INTEGER,
  sticker_removed INTEGER NOT NULL DEFAULT 0,
  badge_given_ms INTEGER
);
CREATE INDEX IF NOT EXISTS support_paid ON support_orders(status, paid_ms);
CREATE INDEX IF NOT EXISTS support_payment ON support_orders(payment_id);
CREATE TABLE IF NOT EXISTS support_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  badge INTEGER NOT NULL DEFAULT 0,
  created_ms INTEGER NOT NULL,
  used_ms INTEGER,
  order_id TEXT
);
CREATE INDEX IF NOT EXISTS support_grants_user ON support_grants(user_id, used_ms);
CREATE TABLE IF NOT EXISTS player_achievements (
  user_id TEXT NOT NULL,
  subspace_id TEXT NOT NULL,
  achievement_id TEXT NOT NULL,
  data TEXT NOT NULL,
  earned_at TEXT NOT NULL,
  earned_ms INTEGER NOT NULL,
  PRIMARY KEY (user_id, subspace_id, achievement_id)
);
CREATE TABLE IF NOT EXISTS player_names (
  subspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  matia_name TEXT NOT NULL,
  PRIMARY KEY (subspace_id, user_id)
);
CREATE TABLE IF NOT EXISTS handle_renames (
  subspace_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  old_handle TEXT NOT NULL,
  new_handle TEXT NOT NULL,
  at TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  from_id TEXT NOT NULL,
  from_name TEXT NOT NULL,
  text TEXT NOT NULL,
  target TEXT NOT NULL,
  target_key TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  done_by TEXT,
  done_ms INTEGER
);
CREATE INDEX IF NOT EXISTS reports_shelf ON reports(kind, done_ms, created_ms);
CREATE INDEX IF NOT EXISTS reports_from ON reports(from_id, created_ms);
CREATE TABLE IF NOT EXISTS staff_perms (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  perms TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at_ms INTEGER NOT NULL,
  staff_id TEXT NOT NULL,
  staff_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target_name TEXT NOT NULL,
  detail TEXT NOT NULL,
  undo TEXT,
  undone_ms INTEGER
);
CREATE INDEX IF NOT EXISTS audit_at ON audit_log(at_ms);
CREATE TABLE IF NOT EXISTS sanctions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL,
  until_ms INTEGER NOT NULL,
  by_name TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  lifted_ms INTEGER
);
CREATE INDEX IF NOT EXISTS sanctions_user ON sanctions(user_id, kind);
CREATE TABLE IF NOT EXISTS notices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  seen_ms INTEGER
);
CREATE INDEX IF NOT EXISTS notices_user ON notices(user_id, seen_ms);
CREATE TABLE IF NOT EXISTS badge_defs (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  sort INTEGER NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  created_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_badges (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_id TEXT NOT NULL,
  got_at TEXT NOT NULL,
  got_ms INTEGER NOT NULL,
  source TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, badge_id)
);
CREATE INDEX IF NOT EXISTS user_badges_badge ON user_badges(badge_id);
CREATE TABLE IF NOT EXISTS admin_posts (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  audience TEXT NOT NULL,
  min_hours REAL,
  target_id TEXT,
  dismiss_on_read INTEGER NOT NULL DEFAULT 0,
  author_id TEXT NOT NULL,
  created_ms INTEGER NOT NULL,
  expires_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_posts_live ON admin_posts(expires_ms);
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id);
CREATE TABLE IF NOT EXISTS reserved_names (
  name TEXT PRIMARY KEY,
  until_ms INTEGER NOT NULL
);
-- Telegram or Google tied to an account for signing in: only the outside id (Telegram's number, Google's sub).
CREATE TABLE IF NOT EXISTS user_logins (
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_ms INTEGER NOT NULL,
  PRIMARY KEY (provider, external_id),
  UNIQUE (user_id, provider)
);
CREATE TABLE IF NOT EXISTS tutorial_done (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  done_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stat_user_day (
  day TEXT NOT NULL,
  user_id TEXT NOT NULL,
  game_ms INTEGER NOT NULL DEFAULT 0,
  site_ms INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id)
);
CREATE INDEX IF NOT EXISTS stat_user_day_user ON stat_user_day(user_id);
CREATE TABLE IF NOT EXISTS stat_room_day (
  day TEXT NOT NULL,
  subspace_id TEXT NOT NULL,
  game_ms INTEGER NOT NULL,
  stays INTEGER NOT NULL,
  visitors INTEGER NOT NULL,
  PRIMARY KEY (day, subspace_id)
);
CREATE TABLE IF NOT EXISTS stat_room_guest_day (
  day TEXT NOT NULL,
  subspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (day, subspace_id, user_id)
);
CREATE TABLE IF NOT EXISTS stat_online (
  hour_ms INTEGER PRIMARY KEY,
  samples INTEGER NOT NULL,
  game_sum INTEGER NOT NULL,
  game_max INTEGER NOT NULL,
  all_sum INTEGER NOT NULL,
  all_max INTEGER NOT NULL,
  rebuilt INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS photo_scene (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL,
  camera TEXT,
  taken_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS photo_entries (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  character TEXT NOT NULL,
  x REAL NOT NULL,
  z REAL NOT NULL,
  facing INTEGER NOT NULL,
  pose TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_ms INTEGER NOT NULL
);
-- the New Year 2027 gift event (server/ny2027.ts): which of the three gifts each player caught on the
-- home screen and which of those again in a subspace (bitmasks); wiped after 5.01
CREATE TABLE IF NOT EXISTS event_ny2027 (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  home INTEGER NOT NULL DEFAULT 0,
  room INTEGER NOT NULL DEFAULT 0,
  updated_ms INTEGER NOT NULL
);
-- emotes a player earned (model/profiles EARNED_EMOTES): kept for good, unlike the event's own table
CREATE TABLE IF NOT EXISTS earned_emotes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emote TEXT NOT NULL,
  source TEXT NOT NULL,
  got_ms INTEGER NOT NULL,
  PRIMARY KEY (user_id, emote)
);
CREATE TABLE IF NOT EXISTS photo_final (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  scene TEXT NOT NULL,
  entries TEXT NOT NULL,
  frozen_ms INTEGER NOT NULL,
  image TEXT
);
`;

/** How long the staff's action log keeps an entry. */
export const AUDIT_KEEP_MS = 14 * 24 * 3600_000;

export interface AuditEntry {
  id: number;
  at: number;
  staffId: string;
  staffName: string;
  /** What was done: `ban`, `unban`, `kick`, `moderator`, `perms`, `guestbook`, `deleteSubspace`. */
  action: string;
  target: string;
  detail: string;
  /** Whether the action can still be taken back from the log. */
  undoable: boolean;
  undoneAt: number | null;
}

/** How to take an action back; what's stored in `audit_log.undo`. */
export type AuditUndo =
  | { kind: 'unban'; userId: string }
  | { kind: 'reban'; userId: string; reason: string; until: number | null }
  | { kind: 'moderator'; userId: string; on: boolean }
  | { kind: 'perms'; userId: string; perms: StaffPerm[] | null }
  | { kind: 'lift'; userId: string; sanction: SanctionKind }
  | { kind: 'profile'; userId: string; profile: ProfileData };

/** Columns added after the first release; added to older databases on start. */
const ADDED_COLUMNS: [table: string, column: string, definition: string][] = [
  ['subspaces', 'open_when_away', 'INTEGER NOT NULL DEFAULT 1'],
  ['subspaces', 'chat_enabled', 'INTEGER NOT NULL DEFAULT 1'],
  ['subspaces', 'guestbook_enabled', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'role', "TEXT NOT NULL DEFAULT 'user'"],
  ['users', 'last_ip', 'TEXT'],
  ['users', 'must_rename', 'INTEGER NOT NULL DEFAULT 0'],
  ['account_bans', 'appealed', 'INTEGER NOT NULL DEFAULT 0'],
  ['subspaces', 'cover', 'TEXT'],
  ['users', 'password_hint', 'TEXT'],
  // When the account last had the site open and on screen (ms), for the admin's «был(а) на сайте».
  ['users', 'seen_ms', 'INTEGER'],
  // A donation badge's own thanks to the player who has it.
  ['user_badges', 'note', "TEXT NOT NULL DEFAULT ''"],
  // When last_ip was written (ms): an address is kept IP_KEEP_MS after the account's last sign-in, then forgotten.
  ['users', 'last_ip_at', 'INTEGER'],
  // The account's owner asked to delete it: erased at this time (ms) unless they sign in before.
  ['users', 'delete_at', 'INTEGER'],
  // The group photo's backdrop for the editor (model/groupPhoto PhotoBackdrop JSON), drawn by the admin's browser.
  ['photo_scene', 'backdrop', 'TEXT'],
  // The player's own word about their age: 14 or 18 (null: not asked yet, treated as under 18).
  ['users', 'age', 'INTEGER'],
  // The edition of «Правила», «Конфиденциальность», «Оферта» and «Согласие» the account accepted (model/consent.ts), and when.
  ['users', 'consent_version', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'consent_ms', 'INTEGER'],
  // 18+ subspace: 0 no, 1 marked by its owner, 2 marked by the site's staff.
  ['subspaces', 'adult', 'INTEGER NOT NULL DEFAULT 0'],
];

/** Points every "go to a subspace" action aimed at a renamed @id to its new one. True when something changed. */
function retargetPortals(node: unknown, renamed: ReadonlyMap<string, string>): boolean {
  let changed = false;
  if (Array.isArray(node)) {
    for (const x of node) changed = retargetPortals(x, renamed) || changed;
  } else if (node && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    if (o.type === 'goToSubspace' && typeof o.handle === 'string') {
      const to = renamed.get(o.handle.trim().replace(/^@+/, '').toLowerCase());
      if (to) {
        o.handle = to;
        changed = true;
      }
    }
    for (const v of Object.values(o)) changed = retargetPortals(v, renamed) || changed;
  }
  return changed;
}

const now = () => new Date().toISOString();

interface ReportDbRow {
  id: string;
  kind: string;
  from_id: string;
  from_name: string;
  text: string;
  target: string;
  created_ms: number;
  done_by: string | null;
  done_ms: number | null;
}

/** A report row as the admin gets it; a row whose snapshot can't be read is skipped. */
function toReport(r: ReportDbRow): ReportItem | null {
  let target: ReportTarget;
  try {
    target = JSON.parse(r.target) as ReportTarget;
  } catch {
    return null;
  }
  return {
    id: r.id,
    from: { id: r.from_id, username: r.from_name },
    text: r.text,
    target,
    createdAt: r.created_ms,
    done: r.done_ms === null ? null : { by: r.done_by ?? '', at: r.done_ms },
  };
}
/** "a_b" → "%a\_b%": `_` and `%` are ordinary characters in names, not SQL wildcards. */
const likePattern = (query: string) => `%${query.trim().replace(/[\\%_]/g, (c) => '\\' + c)}%`;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const newServerId = (prefix: string) => prefix + randomBytes(9).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, 'x');

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, 32);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltHex, keyHex] = stored.split('$');
  if (algo !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const key = await scrypt(password.normalize('NFKC'), Buffer.from(saltHex, 'hex'), expected.length);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

interface SubspaceDbRow {
  id: string;
  handle: string;
  owner_id: string;
  owner_name: string;
  name: string;
  version: number;
  access: string;
  password: string | null;
  open_when_away: number;
  chat_enabled: number;
  guestbook_enabled: number;
  object_count: number;
  drawings: number;
  visits: number;
  created_at: string;
  modified_at: string;
  data?: string;
  cover?: string | null;
  adult?: number;
}

function toRow(r: SubspaceDbRow): SubspaceRow {
  return {
    id: r.id,
    handle: r.handle,
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    name: r.name,
    version: r.version,
    access: r.access as AccessMode,
    hasPassword: r.password !== null,
    openWhenAway: r.open_when_away !== 0,
    objectCount: r.object_count,
    drawings: r.drawings,
    visits: r.visits,
    createdAt: r.created_at,
    modifiedAt: r.modified_at,
    cover: r.cover ?? null,
    adult: (r.adult ?? 0) !== 0,
  };
}

const SUBSPACE_COLUMNS = `s.id, s.handle, s.owner_id, u.username AS owner_name, s.name, s.version, s.access, s.password, s.open_when_away, s.chat_enabled, s.guestbook_enabled, s.object_count, s.created_at, s.modified_at, s.cover, s.adult,
  (SELECT COUNT(DISTINCT g.author_id) FROM guestbook_entries g WHERE g.book_id = s.id AND g.drawing IS NOT NULL AND g.author_id <> s.owner_id) AS drawings,
  (SELECT COUNT(*) FROM subspace_visits v WHERE v.subspace_id = s.id AND v.user_id <> s.owner_id) AS visits`;
/** Subspaces of an account under an active ban are hidden everywhere. */
const OWNER_NOT_BANNED = `NOT EXISTS (SELECT 1 FROM account_bans ab WHERE ab.user_id = s.owner_id AND (ab.until IS NULL OR ab.until > ?))`;

interface GuestbookDbRow {
  id: string;
  author_id: string;
  username: string;
  matia_name: string;
  text: string;
  portrait: string | null;
  drawing: string | null;
  link: string | null;
  created_at: string;
}

const toEntry = (r: GuestbookDbRow): GuestbookEntry => ({
  id: r.id,
  authorId: r.author_id,
  username: r.username,
  matiaName: r.matia_name,
  text: r.text,
  portrait: r.portrait,
  drawing: r.drawing,
  link: r.link,
  createdAt: r.created_at,
});

interface StickerDbRow {
  id: string;
  author_id: string;
  username: string;
  matia_name: string;
  drawing: string;
  caption: string;
  style: string;
  place: string;
  pinned: number;
  created_at: string;
}

const toSticker = (r: StickerDbRow): Sticker => {
  const place = stickerPlaceSchema.safeParse(JSON.parse(r.place));
  return {
    id: r.id,
    authorId: r.author_id,
    username: r.username,
    matiaName: r.matia_name,
    drawing: r.drawing,
    caption: r.caption,
    style: r.style === 'paper' ? 'paper' : ('cut' satisfies StickerStyle),
    place: place.success ? place.data : { anchor: 'head', x: 0.5, y: 0.5, rot: 0, scale: 1 },
    pinned: r.pinned !== 0,
    createdAt: r.created_at,
  };
};

/**
 * The Anti-void server database (SQLite through node:sqlite — no native modules to build).
 * Accounts and sessions, each player's Матии, and every subspace with its world, @handle,
 * access rules and member lists. Subspaces live here permanently; the room process only keeps
 * the running copy of the ones someone is in.
 */
export class AppDatabase {
  private readonly db: DatabaseSync;
  /** Prepared statements by SQL text: every query here is a constant string, so each is compiled once. */
  private readonly statements = new Map<string, StatementSync>();

  constructor(
    file: string,
    /** Usernames that are always admins (ADMINS env; @faygooich by default). */
    private readonly admins: readonly string[] = [],
  ) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new Database(file);
    this.db.exec(`PRAGMA journal_mode = WAL; PRAGMA journal_size_limit = ${WAL_LIMIT_BYTES}; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;`);
    this.db.exec('PRAGMA auto_vacuum = INCREMENTAL');
    // A database made before this setting takes it only through one VACUUM, once.
    if ((this.db.prepare('PRAGMA auto_vacuum').get() as { auto_vacuum: number }).auto_vacuum !== 2) this.db.exec('VACUUM');
    this.db.exec(SCHEMA);
    for (const [table, column, definition] of ADDED_COLUMNS) {
      const cols = this.db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
      if (!cols.some((c) => c.name === column)) this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
    this.stmt('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)').run('schema', String(SCHEMA_VERSION));
    for (const r of this.separateRoomsFromLogins()) console.log(`Subspace @${r.from} is now @${r.to}: a player has that name`);
    this.seedBadges();
    this.seedLateBadges();
  }

  /**
   * Players and subspaces share one @name space. A subspace whose @id is a player's login (from
   * before that rule) moves to "<id>_space" (or _space_2…); portals, Blinkies and guestbook
   * "visit back" links follow it, and its owner is told once (takeRenameNotices).
   */
  separateRoomsFromLogins(): { id: string; from: string; to: string }[] {
    const clashes = this.db.prepare('SELECT s.id, s.handle, s.owner_id FROM subspaces s JOIN users u ON u.username = s.handle').all() as {
      id: string;
      handle: string;
      owner_id: string;
    }[];
    if (!clashes.length) return [];
    const done: { id: string; from: string; to: string }[] = [];
    this.tx(() => {
      for (const c of clashes) {
        let to = '';
        for (let i = 1; !to || this.handleTaken(to); i++) {
          const suffix = i === 1 ? '_space' : `_space_${i}`;
          to = c.handle.slice(0, 32 - suffix.length) + suffix;
        }
        this.stmt('UPDATE subspaces SET handle = ? WHERE id = ?').run(to, c.id);
        this.stmt('UPDATE guestbook_entries SET link = ? WHERE link = ?').run(to, c.handle);
        this.stmt('INSERT INTO handle_renames(subspace_id, owner_id, old_handle, new_handle, at) VALUES (?, ?, ?, ?, ?)').run(c.id, c.owner_id, c.handle, to, now());
        done.push({ id: c.id, from: c.handle, to });
      }
      const renamed = new Map(done.map((d) => [d.from, d.to]));
      for (const r of this.db.prepare('SELECT id, data FROM subspaces').all() as { id: string; data: string }[]) {
        const data: unknown = JSON.parse(r.data);
        // A new version too: a copy of the room kept in a browser (src/network/roomCache.ts) is out of date now.
        if (retargetPortals(data, renamed)) this.stmt('UPDATE subspaces SET data = ?, version = version + 1 WHERE id = ?').run(JSON.stringify(data), r.id);
      }
    });
    return done;
  }

  /** The owner's subspaces moved to a new @id and not yet told about; each is returned once. */
  takeRenameNotices(ownerId: string): { from: string; to: string; name: string }[] {
    const rows = this.stmt(
      `SELECT r.old_handle AS "from", r.new_handle AS "to", COALESCE(s.name, '') AS name FROM handle_renames r
       LEFT JOIN subspaces s ON s.id = r.subspace_id WHERE r.owner_id = ? AND r.seen = 0 ORDER BY r.at`,
    ).all(ownerId) as { from: string; to: string; name: string }[];
    if (rows.length) this.stmt('UPDATE handle_renames SET seen = 1 WHERE owner_id = ?').run(ownerId);
    return rows;
  }

  /**
   * The admin is the account that first held a name of the ADMINS list, not whoever holds the
   * name now: the first account seen under it is remembered (meta `admin:<name>`), and a later
   * holder of a name that got free is an ordinary player.
   */
  private roleFor(username: string, stored: string | null | undefined, id: string): UserRole {
    if (this.admins.includes(username)) {
      const key = `admin:${username}`;
      let bound = this.getMeta(key);
      if (!bound) this.setMeta(key, (bound = id));
      if (bound === id) return 'admin';
    }
    return stored === 'moderator' ? 'moderator' : 'user';
  }

  close(): void {
    this.statements.clear();
    this.db.close();
  }

  private stmt(sql: string): StatementSync {
    let st = this.statements.get(sql);
    if (!st) {
      st = this.db.prepare(sql);
      this.statements.set(sql, st);
    }
    return st;
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // ── accounts ────────────────────────────────────────────────
  async createUser(username: string, password: string): Promise<User | null> {
    const hash = await hashPassword(password);
    const user: User = { id: newServerId('u_'), username, createdAt: now(), activeMatiaId: null, role: 'user' };
    if (this.usernameTaken(username)) return null;
    try {
      this.stmt('INSERT INTO users(id, username, password, created_at) VALUES (?, ?, ?, ?)').run(user.id, username, hash, user.createdAt);
    } catch {
      return null; // username taken (UNIQUE)
    }
    // Only once the account exists: the first holder of an ADMINS name is remembered as the admin.
    user.role = this.roleFor(username, 'user', user.id);
    return user;
  }

  async checkLogin(username: string, password: string): Promise<User | null> {
    const row = this.stmt('SELECT id, password FROM users WHERE username = ?').get(username) as { id: string; password: string } | undefined;
    if (!row) {
      // Same work either way, so response time doesn't reveal which usernames exist.
      await verifyPassword(password, 'scrypt$00000000000000000000000000000000$' + '0'.repeat(64));
      return null;
    }
    return (await verifyPassword(password, row.password)) ? this.user(row.id) : null;
  }

  user(id: string): User | null {
    const r = this.stmt('SELECT id, username, active_matia, created_at, role, delete_at, age, consent_version FROM users WHERE id = ?').get(id) as
      | { id: string; username: string; active_matia: string | null; created_at: string; role: string; delete_at: number | null; age: number | null; consent_version: number }
      | undefined;
    return r
      ? {
          id: r.id,
          username: r.username,
          activeMatiaId: r.active_matia,
          createdAt: r.created_at,
          role: this.roleFor(r.username, r.role, r.id),
          deleteAt: r.delete_at ?? null,
          age: r.age === 18 ? 18 : r.age === 14 ? 14 : null,
          logins: this.loginsOf(r.id),
          consent: r.consent_version ?? 0,
        }
      : null;
  }

  // ── signing in with Telegram / Google ───────────────────────
  /** Which outside sign-ins the account has. */
  loginsOf(userId: string): LoginProvider[] {
    const rows = this.stmt('SELECT provider FROM user_logins WHERE user_id = ? ORDER BY provider DESC').all(userId) as { provider: string }[];
    return rows.map((r) => r.provider).filter(isLoginProvider);
  }

  /** The account this Telegram / Google account signs in to, if any. */
  userByLogin(provider: LoginProvider, externalId: string): User | null {
    const r = this.stmt('SELECT user_id FROM user_logins WHERE provider = ? AND external_id = ?').get(provider, externalId) as { user_id: string } | undefined;
    return r ? this.user(r.user_id) : null;
  }

  /** Ties it to the account (in place of one tied before). 'taken' when it already signs in to another account. */
  linkLogin(userId: string, provider: LoginProvider, externalId: string, nowMs = Date.now()): 'ok' | 'taken' {
    return this.tx(() => {
      const owner = this.stmt('SELECT user_id FROM user_logins WHERE provider = ? AND external_id = ?').get(provider, externalId) as { user_id: string } | undefined;
      if (owner && owner.user_id !== userId) return 'taken' as const;
      this.stmt('DELETE FROM user_logins WHERE user_id = ? AND provider = ?').run(userId, provider);
      this.stmt('INSERT INTO user_logins(provider, external_id, user_id, created_ms) VALUES (?, ?, ?, ?)').run(provider, externalId, userId, nowMs);
      return 'ok' as const;
    });
  }

  /** True when there was one to untie. */
  unlinkLogin(userId: string, provider: LoginProvider): boolean {
    return Number(this.stmt('DELETE FROM user_logins WHERE user_id = ? AND provider = ?').run(userId, provider).changes) > 0;
  }

  /**
   * Players and subspaces share one @name space: a login can't be another player's, a subspace's
   * @id or a reserved name (see RESERVED_NAMES).
   */
  usernameTaken(username: string, exceptUserId: string | null = null): boolean {
    const u = this.stmt('SELECT id FROM users WHERE username = ?').get(username) as { id: string } | undefined;
    if (u) return u.id !== exceptUserId;
    // An erased account's name is held for a while.
    if (this.stmt('SELECT 1 FROM reserved_names WHERE name = ? AND until_ms > ?').get(username, Date.now())) return true;
    return RESERVED_NAMES.has(username) || !!this.stmt('SELECT 1 FROM subspaces WHERE handle = ?').get(username);
  }

  /** The player's own word about their age: «мне есть 14» or «мне есть 18». */
  /** The player ticked «Правила» + «Согласие» of this edition (at registration or in the consent window). */
  acceptConsent(userId: string, version: number): void {
    this.stmt('UPDATE users SET consent_version = ?, consent_ms = ? WHERE id = ?').run(version, Date.now(), userId);
  }

  setAge(userId: string, age: 14 | 18): void {
    this.stmt('UPDATE users SET age = ? WHERE id = ?').run(age, userId);
  }

  // ── deleting an account at its owner's wish ─────────────────
  /** The account is signed out everywhere and will be erased in DELETE_AFTER_MS; returns when. */
  requestDeletion(userId: string, nowMs = Date.now()): number {
    const at = nowMs + DELETE_AFTER_MS;
    this.tx(() => {
      this.stmt('UPDATE users SET delete_at = ? WHERE id = ?').run(at, userId);
      this.stmt('DELETE FROM sessions WHERE user_id = ?').run(userId);
      this.stmt('DELETE FROM push_subs WHERE user_id = ?').run(userId);
    });
    return at;
  }

  /** The owner came back in time: the account stays. True when a deletion was waiting. */
  cancelDeletion(userId: string): boolean {
    return Number(this.stmt('UPDATE users SET delete_at = NULL WHERE id = ? AND delete_at IS NOT NULL').run(userId).changes) > 0;
  }

  /** The account every erased account's subspaces go to: the first admin of the ADMINS list that has an account. */
  heirId(): string | null {
    for (const name of this.admins) {
      const u = this.userByName(name);
      if (u?.role === 'admin') return u.id;
    }
    return null;
  }

  /**
   * Erases the accounts whose time has come. Their subspaces are not deleted: they go to the admin
   * and become private, with nobody on their lists (`onRoom` is told each one first, to shut a
   * running copy). What they left with others (guestbook entries, stickers on others' profiles,
   * leaderboard rows) stays without a name. Everything else of theirs goes, and the name is held
   * for NAME_HELD_MS. Nothing is erased while there is no admin account to take the subspaces, or
   * while the account is banned. Returns the erased names.
   */
  purgeDeleted(nowMs = Date.now(), onRoom: (subspaceId: string) => void = () => undefined): string[] {
    const due = this.stmt('SELECT id, username FROM users WHERE delete_at IS NOT NULL AND delete_at <= ?').all(nowMs) as { id: string; username: string }[];
    if (!due.length) return [];
    const heir = this.heirId();
    if (!heir) return [];
    const gone: string[] = [];
    for (const u of due) {
      if (u.id === heir || this.activeBan(u.id)) continue;
      const rooms = this.ownedIds(u.id);
      for (const id of rooms) onRoom(id);
      this.tx(() => {
        for (const id of rooms) {
          this.stmt("UPDATE subspaces SET owner_id = ?, access = 'private', password = NULL WHERE id = ?").run(heir, id);
          this.stmt("DELETE FROM subspace_members WHERE subspace_id = ? AND kind IN ('editor', 'whitelist', 'crew')").run(id);
        }
        // On other people's lists (editors, whitelists, bans) the name goes with the account.
        this.stmt('DELETE FROM subspace_members WHERE user_id = ?').run(u.id);
        this.stmt("UPDATE guestbook_entries SET author_id = ?, username = '', matia_name = '', portrait = NULL WHERE author_id = ?").run(DELETED_AUTHOR, u.id);
        this.stmt("UPDATE profile_stickers SET author_id = ?, username = '', matia_name = '' WHERE author_id = ?").run(DELETED_AUTHOR, u.id);
        this.stmt("UPDATE player_names SET matia_name = '' WHERE user_id = ?").run(u.id);
        this.stmt("UPDATE reports SET from_id = ?, from_name = '' WHERE from_id = ?").run(DELETED_AUTHOR, u.id);
        this.stmt('DELETE FROM player_achievements WHERE user_id = ?').run(u.id);
        this.stmt('DELETE FROM play_sessions WHERE user_id = ?').run(u.id);
        this.stmt('DELETE FROM handle_renames WHERE owner_id = ?').run(u.id);
        this.stmt('DELETE FROM ip_bans WHERE user_id = ?').run(u.id);
        this.stmt('INSERT OR REPLACE INTO reserved_names(name, until_ms) VALUES (?, ?)').run(u.username, nowMs + NAME_HELD_MS);
        // Sessions, Матии, the profile and its stickers, badges, notices, sanctions go with the row (ON DELETE CASCADE).
        this.stmt('DELETE FROM users WHERE id = ?').run(u.id);
      });
      gone.push(u.username);
    }
    this.stmt('DELETE FROM reserved_names WHERE until_ms <= ?').run(nowMs);
    return gone;
  }

  /** What anti-void.ru/@name opens: a player's profile, else a subspace (whose owner isn't banned). */
  resolveName(name: string): { kind: 'user'; username: string } | { kind: 'room'; id: string; handle: string } | null {
    const key = name.trim().replace(/^@+/, '').toLowerCase();
    if (this.stmt('SELECT 1 FROM users WHERE username = ?').get(key)) return { kind: 'user', username: key };
    const r = this.stmt(`SELECT s.id, s.handle FROM subspaces s JOIN users u ON u.id = s.owner_id WHERE s.handle = ? AND ${OWNER_NOT_BANNED}`).get(key, Date.now()) as
      | { id: string; handle: string }
      | undefined;
    return r ? { kind: 'room', id: r.id, handle: r.handle } : null;
  }

  userByName(username: string): User | null {
    // Exact name first; else ignoring case (the admin forms lowercase the nick, but names keep their capitals).
    const r = (this.stmt('SELECT id FROM users WHERE username = ?').get(username) ??
      this.stmt('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) as { id: string } | undefined;
    return r ? this.user(r.id) : null;
  }

  async checkPassword(userId: string, password: string): Promise<boolean> {
    const r = this.stmt('SELECT password FROM users WHERE id = ?').get(userId) as { password: string } | undefined;
    return !!r && (await verifyPassword(password, r.password));
  }

  async setPassword(userId: string, password: string): Promise<void> {
    this.stmt('UPDATE users SET password = ? WHERE id = ?').run(await hashPassword(password), userId);
  }

  /** The player's own words to remind them of the password; anyone who types their name sees it at login. */
  passwordHint(username: string): string | null {
    const r = this.stmt('SELECT password_hint FROM users WHERE username = ?').get(username) as { password_hint: string | null } | undefined;
    return r?.password_hint || null;
  }

  setPasswordHint(userId: string, hint: string | null): void {
    this.stmt('UPDATE users SET password_hint = ? WHERE id = ?').run(hint || null, userId);
  }

  /**
   * Whether the hint gives the password away: the hint itself or one of its words (split at spaces
   * and colons, quotes and end punctuation off) is the password. Only the hash is kept, so each is tried.
   */
  async hintHoldsPassword(userId: string, hint: string): Promise<boolean> {
    const r = this.stmt('SELECT password FROM users WHERE id = ?').get(userId) as { password: string } | undefined;
    if (!r) return false;
    const words = hint.split(/[\s:=]+/).flatMap((w) => [w, w.replace(/^[«"'(]+|[».,;!?"')]+$/g, '')]);
    const tries = [...new Set([hint.trim(), ...words])].filter((w) => w.length >= 4).slice(0, 40);
    for (const w of tries) if (await verifyPassword(w, r.password)) return true;
    return false;
  }

  /** False when the new name is taken. Lists that cache the name are updated too. */
  renameUser(userId: string, username: string): boolean {
    if (this.usernameTaken(username, userId)) return false;
    try {
      this.tx(() => {
        this.stmt('UPDATE users SET username = ? WHERE id = ?').run(username, userId);
        this.stmt('UPDATE subspace_members SET username = ? WHERE user_id = ?').run(username, userId);
        this.stmt('UPDATE guestbook_entries SET username = ? WHERE author_id = ?').run(username, userId);
        this.stmt('UPDATE profile_stickers SET username = ? WHERE author_id = ?').run(username, userId);
      });
      return true;
    } catch {
      return false;
    }
  }

  /** Signs the account out everywhere (or everywhere but the session `keepToken`). */
  deleteSessions(userId: string, keepToken: string | null = null): void {
    if (keepToken) this.stmt('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, sha256(keepToken));
    else this.stmt('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  recordIp(userId: string, ip: string, nowMs = Date.now()): void {
    this.stmt('UPDATE users SET last_ip = ?, last_ip_at = ? WHERE id = ?').run(ip, nowMs, userId);
  }

  /**
   * Forgets the addresses of accounts that have not signed in for IP_KEEP_MS, and the address bans
   * whose time is up. An address kept from before this was counted starts its 90 days now. Returns how many were forgotten.
   */
  pruneIps(nowMs = Date.now()): number {
    this.stmt('UPDATE users SET last_ip_at = ? WHERE last_ip IS NOT NULL AND last_ip_at IS NULL').run(nowMs);
    this.stmt('DELETE FROM ip_bans WHERE until IS NOT NULL AND until <= ?').run(nowMs);
    return Number(this.stmt('UPDATE users SET last_ip = NULL, last_ip_at = NULL WHERE last_ip_at IS NOT NULL AND last_ip_at < ?').run(nowMs - IP_KEEP_MS).changes);
  }

  /**
   * Signs every admin and moderator out, once per `key`: after a hole through which a session
   * could have been taken, the accounts that can do the most start from the password again.
   * Players are not touched. Returns how many sessions went (0 when it was done before).
   */
  resetStaffSessionsOnce(key: string): number {
    const metaKey = `once:${key}`;
    if (this.getMeta(metaKey)) return 0;
    const rows = this.stmt('SELECT id, username, role FROM users').all() as { id: string; username: string; role: string }[];
    let n = 0;
    this.tx(() => {
      for (const r of rows) {
        if (this.roleFor(r.username, r.role, r.id) === 'user') continue;
        n += Number(this.stmt('DELETE FROM sessions WHERE user_id = ?').run(r.id).changes);
      }
      this.setMeta(metaKey, String(Date.now()));
    });
    return n;
  }

  // ── bans & staff ────────────────────────────────────────────
  activeBan(userId: string): AccountBan | null {
    const r = this.stmt('SELECT reason, until FROM account_bans WHERE user_id = ?').get(userId) as { reason: string; until: number | null } | undefined;
    if (!r || (r.until !== null && r.until <= Date.now())) return null;
    return { reason: r.reason, until: r.until };
  }

  ipBan(ip: string): AccountBan | null {
    const r = this.stmt('SELECT reason, until FROM ip_bans WHERE ip = ?').get(ip) as { reason: string; until: number | null } | undefined;
    if (!r || (r.until !== null && r.until <= Date.now())) return null;
    return { reason: r.reason, until: r.until };
  }

  banUser(userId: string, by: string, reason: string, until: number | null, alsoIp: boolean): void {
    this.tx(() => {
      this.stmt('INSERT OR REPLACE INTO account_bans(user_id, reason, until, by_user, created_at) VALUES (?, ?, ?, ?, ?)').run(userId, reason, until, by, now());
      this.stmt('DELETE FROM sessions WHERE user_id = ?').run(userId);
      const ip = (this.stmt('SELECT last_ip FROM users WHERE id = ?').get(userId) as { last_ip: string | null } | undefined)?.last_ip;
      if (alsoIp && ip) this.stmt('INSERT OR REPLACE INTO ip_bans(ip, user_id, reason, until) VALUES (?, ?, ?, ?)').run(ip, userId, reason, until);
    });
  }

  unbanUser(userId: string): void {
    this.tx(() => {
      this.stmt('DELETE FROM account_bans WHERE user_id = ?').run(userId);
      this.stmt('DELETE FROM ip_bans WHERE user_id = ?').run(userId);
    });
  }

  setModerator(userId: string, on: boolean): void {
    this.tx(() => {
      this.stmt('UPDATE users SET role = ? WHERE id = ?').run(on ? 'moderator' : 'user', userId);
      // A new appointment starts from the ready set again.
      this.stmt('DELETE FROM staff_perms WHERE user_id = ?').run(userId);
    });
  }

  // ── sanctions, notices, appeals ─────────────────────────────
  /** Puts a sanction on the player; one of a kind at a time (a new one replaces the old). */
  sanctionAdd(userId: string, kind: SanctionKind, reason: string, untilMs: number, byName: string): void {
    this.tx(() => {
      this.stmt('UPDATE sanctions SET lifted_ms = ? WHERE user_id = ? AND kind = ? AND lifted_ms IS NULL').run(Date.now(), userId, kind);
      this.stmt('INSERT INTO sanctions(id, user_id, kind, reason, until_ms, by_name, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        newServerId('x_'), userId, kind, reason, untilMs, byName, Date.now(),
      );
    });
  }

  /** The running sanction of a kind, or null. */
  sanctionActive(userId: string, kind: SanctionKind, nowMs = Date.now()): ActiveSanction | null {
    const r = this.stmt('SELECT reason, until_ms FROM sanctions WHERE user_id = ? AND kind = ? AND lifted_ms IS NULL AND until_ms > ? ORDER BY created_ms DESC LIMIT 1').get(userId, kind, nowMs) as
      | { reason: string; until_ms: number }
      | undefined;
    return r ? { kind, reason: r.reason, until: r.until_ms } : null;
  }

  sanctionsOf(userId: string, nowMs = Date.now()): ActiveSanction[] {
    const rows = this.stmt('SELECT kind, reason, until_ms FROM sanctions WHERE user_id = ? AND lifted_ms IS NULL AND until_ms > ? ORDER BY created_ms').all(userId, nowMs) as {
      kind: SanctionKind;
      reason: string;
      until_ms: number;
    }[];
    return rows.map((r) => ({ kind: r.kind, reason: r.reason, until: r.until_ms }));
  }

  sanctionLift(userId: string, kind: SanctionKind): void {
    this.stmt('UPDATE sanctions SET lifted_ms = ? WHERE user_id = ? AND kind = ? AND lifted_ms IS NULL').run(Date.now(), userId, kind);
  }

  /** A note for the player to read; shown once they are in the game. */
  noticeAdd(userId: string, kind: StaffNotice['kind'], reason: string, detail = ''): void {
    this.stmt('INSERT INTO notices(id, user_id, kind, reason, detail, created_ms) VALUES (?, ?, ?, ?, ?, ?)').run(newServerId('n_'), userId, kind, reason.slice(0, 300), detail.slice(0, 300), Date.now());
  }

  noticesPending(userId: string): StaffNotice[] {
    const rows = this.stmt('SELECT id, kind, reason, detail, created_ms FROM notices WHERE user_id = ? AND seen_ms IS NULL ORDER BY created_ms LIMIT 20').all(userId) as {
      id: string;
      kind: StaffNotice['kind'];
      reason: string;
      detail: string;
      created_ms: number;
    }[];
    return rows.map((r) => ({ id: r.id, kind: r.kind, reason: r.reason, detail: r.detail, at: r.created_ms }));
  }

  noticeSeen(userId: string, id: string): void {
    this.stmt('UPDATE notices SET seen_ms = ? WHERE id = ? AND user_id = ?').run(Date.now(), id, userId);
  }

  /** Notes and sanctions older than a month are forgotten. */
  pruneSanctions(nowMs = Date.now()): void {
    const cutoff = nowMs - 30 * 24 * 3600_000;
    this.stmt('DELETE FROM sanctions WHERE until_ms < ? OR lifted_ms < ?').run(cutoff, cutoff);
    this.stmt('DELETE FROM notices WHERE seen_ms IS NOT NULL AND seen_ms < ?').run(cutoff);
  }

  /**
   * The player's marks of the last LADDER_DAYS days, newest first: warnings (told in notices), mutes
   * and shut things, bans (from the staff log, which keeps two weeks). Taken back ones don't count.
   */
  punishmentMarks(userId: string, nowMs = Date.now()): PunishmentMark[] {
    const since = nowMs - LADDER_DAYS * 24 * 3600_000;
    const marks: PunishmentMark[] = [];
    const warns = this.stmt("SELECT created_ms, reason FROM notices WHERE user_id = ? AND kind = 'warning' AND created_ms >= ?").all(userId, since) as { created_ms: number; reason: string }[];
    for (const w of warns) marks.push({ kind: 'warn', at: w.created_ms, detail: w.reason });
    const shut = this.stmt('SELECT kind, reason, created_ms FROM sanctions WHERE user_id = ? AND lifted_ms IS NULL AND created_ms >= ?').all(userId, since) as { kind: string; reason: string; created_ms: number }[];
    for (const s of shut) marks.push({ kind: s.kind === 'mute' ? 'mute' : 'restrict', at: s.created_ms, detail: s.kind === 'mute' ? s.reason : `${s.kind}: ${s.reason}` });
    const bans = this.stmt("SELECT at_ms, detail FROM audit_log WHERE action = 'ban' AND undone_ms IS NULL AND at_ms >= ? AND json_extract(undo, '$.userId') = ?").all(since, userId) as { at_ms: number; detail: string }[];
    for (const b of bans) marks.push({ kind: 'ban', at: b.at_ms, detail: b.detail });
    return marks.sort((a, b) => b.at - a.at);
  }

  mustRename(userId: string): boolean {
    return !!(this.stmt('SELECT must_rename AS m FROM users WHERE id = ?').get(userId) as { m: number } | undefined)?.m;
  }

  setMustRename(userId: string, on: boolean): void {
    this.stmt('UPDATE users SET must_rename = ? WHERE id = ?').run(on ? 1 : 0, userId);
  }

  /** Whether this ban was already appealed (once per ban). */
  banAppealed(userId: string): boolean {
    return !!(this.stmt('SELECT appealed AS a FROM account_bans WHERE user_id = ?').get(userId) as { a: number } | undefined)?.a;
  }

  markBanAppealed(userId: string): void {
    this.stmt('UPDATE account_bans SET appealed = 1 WHERE user_id = ?').run(userId);
  }

  /** The account's name given by hand, as a safe stand-in when the staff takes the name away. */
  renameToStandIn(userId: string): string {
    for (;;) {
      const name = `player${Math.random().toString(36).slice(2, 7)}`;
      if (this.renameUser(userId, name)) return name;
    }
  }

  /** Back to the default look: the pictures or the whole page; returns what it held, for taking back. */
  resetProfile(userId: string, what: 'avatar' | 'frame' | 'profile'): ProfileData {
    const before = this.profile(userId);
    const fresh = emptyProfile();
    const after = what === 'profile' ? fresh : { ...before, [what]: fresh[what] };
    this.saveProfile(userId, after);
    return before;
  }

  /** The name of the player's active Матия goes back to the plain one. */
  resetMatiaName(userId: string): boolean {
    const active = this.activeMatia(userId);
    if (!active) return false;
    const next = { ...active, name: 'Матия' };
    this.saveMatia(userId, next);
    return true;
  }

  // ── staff permissions & the action log ──────────────────────
  /** What the account may do as staff: the admin everything, a moderator what was set (or the ready set), others nothing. */
  staffPerms(user: { id: string; role: UserRole }): StaffPerm[] {
    if (user.role === 'admin') return [...STAFF_PERMS];
    if (user.role !== 'moderator') return [];
    return this.storedPerms(user.id) ?? [...MODERATOR_PERMS];
  }

  /** The switches set for a moderator by hand, or null while they have the ready set. */
  storedPerms(userId: string): StaffPerm[] | null {
    const r = this.stmt('SELECT perms FROM staff_perms WHERE user_id = ?').get(userId) as { perms: string } | undefined;
    if (!r) return null;
    try {
      return cleanPerms(JSON.parse(r.perms) as string[]);
    } catch {
      return [...MODERATOR_PERMS];
    }
  }

  setStaffPerms(userId: string, perms: readonly string[] | null): void {
    if (perms === null) this.stmt('DELETE FROM staff_perms WHERE user_id = ?').run(userId);
    else this.stmt('INSERT OR REPLACE INTO staff_perms(user_id, perms) VALUES (?, ?)').run(userId, JSON.stringify(cleanPerms(perms)));
  }

  /** Every moderator with the switches they have now (the admin is not listed: they have all). */
  listModerators(): { id: string; username: string; perms: StaffPerm[] }[] {
    const rows = this.stmt("SELECT id, username FROM users WHERE role = 'moderator' ORDER BY username").all() as { id: string; username: string }[];
    return rows.filter((r) => !this.admins.includes(r.username)).map((r) => ({ ...r, perms: this.staffPerms({ id: r.id, role: 'moderator' }) }));
  }

  auditAdd(staff: { id: string; username: string }, action: string, target: string, detail: string, undo: AuditUndo | null = null, nowMs = Date.now()): void {
    this.stmt('INSERT INTO audit_log(at_ms, staff_id, staff_name, action, target_name, detail, undo) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      nowMs, staff.id, staff.username, action, target, detail.slice(0, 300), undo ? JSON.stringify(undo) : null,
    );
  }

  auditList(limit = 200): AuditEntry[] {
    const rows = this.stmt('SELECT id, at_ms, staff_id, staff_name, action, target_name, detail, undo, undone_ms FROM audit_log ORDER BY id DESC LIMIT ?').all(limit) as {
      id: number; at_ms: number; staff_id: string; staff_name: string; action: string; target_name: string; detail: string; undo: string | null; undone_ms: number | null;
    }[];
    return rows.map((r) => ({
      id: r.id, at: r.at_ms, staffId: r.staff_id, staffName: r.staff_name, action: r.action, target: r.target_name, detail: r.detail,
      undoable: r.undo !== null && r.undone_ms === null, undoneAt: r.undone_ms,
    }));
  }

  /** The way back for an entry that can still be undone, or null. */
  auditUndoOf(id: number): { action: string; undo: AuditUndo } | null {
    const r = this.stmt('SELECT action, undo FROM audit_log WHERE id = ? AND undo IS NOT NULL AND undone_ms IS NULL').get(id) as { action: string; undo: string } | undefined;
    return r ? { action: r.action, undo: JSON.parse(r.undo) as AuditUndo } : null;
  }

  auditMarkUndone(id: number, nowMs = Date.now()): void {
    this.stmt('UPDATE audit_log SET undone_ms = ? WHERE id = ?').run(nowMs, id);
  }

  /** Forgets the entries older than the log keeps. */
  pruneAudit(nowMs = Date.now()): number {
    return Number(this.stmt('DELETE FROM audit_log WHERE at_ms < ?').run(nowMs - AUDIT_KEEP_MS).changes);
  }

  /** The account had the site open at this moment (never moves back). */
  setSeen(userId: string, ms: number): void {
    this.stmt('UPDATE users SET seen_ms = MAX(COALESCE(seen_ms, 0), ?) WHERE id = ?').run(ms, userId);
  }

  /** Accounts, the most recently seen (in a subspace or on the site) first. */
  listUsers(query: string, limit = 200, nowMs = Date.now()): AdminUserRow[] {
    const weekAgo = nowMs - WEEK_MS;
    const rows = this
      .stmt(
        `SELECT * FROM (SELECT u.id, u.username, u.role, u.created_at, u.seen_ms, (SELECT COUNT(*) FROM subspaces s WHERE s.owner_id = u.id) AS n,
           (SELECT MAX(COALESCE(p.ended_ms, p.seen_ms)) FROM play_sessions p WHERE p.user_id = u.id) AS last_ms,
           (SELECT COALESCE(SUM(MIN(COALESCE(p.ended_ms, ?), ?) - MAX(p.started_ms, ?)), 0) FROM play_sessions p
              WHERE p.user_id = u.id AND COALESCE(p.ended_ms, ?) > ?) AS week_ms
         FROM users u WHERE u.username LIKE ? ESCAPE '\\')
         ORDER BY MAX(COALESCE(last_ms, 0), COALESCE(seen_ms, 0)) = 0, MAX(COALESCE(last_ms, 0), COALESCE(seen_ms, 0)) DESC, created_at DESC LIMIT ?`,
      )
      .all(nowMs, nowMs, weekAgo, nowMs, weekAgo, likePattern(query), limit) as {
      id: string;
      username: string;
      role: string;
      created_at: string;
      seen_ms: number | null;
      n: number;
      last_ms: number | null;
      week_ms: number;
    }[];
    return rows.map((r) => ({
      id: r.id,
      username: r.username,
      role: this.roleFor(r.username, r.role, r.id),
      createdAt: r.created_at,
      ban: this.activeBan(r.id),
      subspaces: r.n,
      lastPlayedAt: r.last_ms,
      lastSiteAt: r.seen_ms,
      weekMs: Math.max(0, r.week_ms),
    }));
  }

  // ── play history (who was in which subspace, when) ──────────
  /** An account came into a subspace; returns the stay's id. A stay left moments ago is picked up again. */
  playStart(userId: string, subspaceId: string, nowMs = Date.now()): number {
    const recent = this
      .stmt('SELECT id FROM play_sessions WHERE user_id = ? AND subspace_id = ? AND ended_ms >= ? ORDER BY ended_ms DESC LIMIT 1')
      .get(userId, subspaceId, nowMs - PLAY_REJOIN_MS) as { id: number } | undefined;
    if (recent) {
      this.stmt('UPDATE play_sessions SET ended_ms = NULL, seen_ms = ? WHERE id = ?').run(nowMs, recent.id);
      return recent.id;
    }
    return Number(this.stmt('INSERT INTO play_sessions(user_id, subspace_id, started_ms, seen_ms) VALUES (?, ?, ?, ?)').run(userId, subspaceId, nowMs, nowMs).lastInsertRowid);
  }

  playEnd(id: number, nowMs = Date.now()): void {
    this.stmt('UPDATE play_sessions SET ended_ms = ?, seen_ms = ? WHERE id = ? AND ended_ms IS NULL').run(nowMs, nowMs, id);
  }

  /** Every stay still going is confirmed up to now — so after a crash it ends about when the server did. */
  playTouchOpen(nowMs = Date.now()): void {
    this.stmt('UPDATE play_sessions SET seen_ms = ? WHERE ended_ms IS NULL').run(nowMs);
  }

  /** On start: stays the previous run never closed end when they were last confirmed. */
  playCloseDangling(): number {
    return Number(this.stmt('UPDATE play_sessions SET ended_ms = seen_ms WHERE ended_ms IS NULL').run().changes);
  }

  /** Forgets finished stays older than PLAY_HISTORY_MS; returns how many. */
  prunePlays(nowMs = Date.now()): number {
    return Number(this.stmt('DELETE FROM play_sessions WHERE ended_ms IS NOT NULL AND ended_ms < ?').run(nowMs - PLAY_HISTORY_MS).changes);
  }

  /** An account's stays, the newest first. */
  playHistory(userId: string, limit = 300): PlaySessionRow[] {
    const rows = this
      .stmt(
        `SELECT p.subspace_id, s.handle, s.name, s.access, s.password IS NOT NULL AS has_password, p.started_ms, p.ended_ms
         FROM play_sessions p LEFT JOIN subspaces s ON s.id = p.subspace_id
         WHERE p.user_id = ? ORDER BY p.started_ms DESC LIMIT ?`,
      )
      .all(userId, limit) as {
      subspace_id: string;
      handle: string | null;
      name: string | null;
      access: string | null;
      has_password: number;
      started_ms: number;
      ended_ms: number | null;
    }[];
    return rows.map((r) => ({
      subspaceId: r.subspace_id,
      handle: r.handle,
      name: r.name,
      access: r.access as AccessMode | null,
      hasPassword: r.has_password === 1,
      startedAt: r.started_ms,
      endedAt: r.ended_ms,
    }));
  }

  // ── «Социология»: daily totals kept forever (server/sociology.ts) ──────────
  /** Adds time with the site open on screen to accounts' days. */
  statAddSite(rows: { day: string; userId: string; ms: number }[]): void {
    this.tx(() => {
      for (const r of rows)
        this.stmt('INSERT INTO stat_user_day(day, user_id, site_ms) VALUES (?, ?, ?) ON CONFLICT(day, user_id) DO UPDATE SET site_ms = site_ms + excluded.site_ms').run(r.day, r.userId, r.ms);
    });
  }

  /** One count of who is online into its hour: inside subspaces, and all here (playing or on the site). */
  statSample(hourMs: number, game: number, all: number): void {
    this.stmt(
      `INSERT INTO stat_online(hour_ms, samples, game_sum, game_max, all_sum, all_max) VALUES (?, 1, ?, ?, ?, ?)
       ON CONFLICT(hour_ms) DO UPDATE SET samples = samples + 1, game_sum = game_sum + excluded.game_sum, game_max = MAX(game_max, excluded.game_max),
         all_sum = all_sum + excluded.all_sum, all_max = MAX(all_max, excluded.all_max), rebuilt = 0`,
    ).run(hourMs, game, game, all, all);
  }

  /**
   * Rebuilds one day's time inside subspaces from the play history: per account, and per subspace
   * with its stays begun that day and different guests (the owner is no guest).
   */
  statRollDay(day: string, startMs: number, endMs: number, nowMs = Date.now()): void {
    const overlap = 'MIN(COALESCE(p.ended_ms, ?), ?) - MAX(p.started_ms, ?)';
    const within = 'p.started_ms < ? AND COALESCE(p.ended_ms, ?) > ?';
    this.tx(() => {
      this.stmt(
        `INSERT INTO stat_user_day(day, user_id, game_ms)
         SELECT ?, p.user_id, SUM(${overlap}) FROM play_sessions p WHERE ${within} GROUP BY p.user_id
         ON CONFLICT(day, user_id) DO UPDATE SET game_ms = excluded.game_ms`,
      ).run(day, nowMs, endMs, startMs, endMs, nowMs, startMs);
      this.stmt(
        `INSERT INTO stat_room_day(day, subspace_id, game_ms, stays, visitors)
         SELECT ?, p.subspace_id, SUM(${overlap}),
           SUM(CASE WHEN p.started_ms >= ? AND p.user_id <> s.owner_id THEN 1 ELSE 0 END),
           COUNT(DISTINCT CASE WHEN p.user_id <> s.owner_id THEN p.user_id END)
         FROM play_sessions p LEFT JOIN subspaces s ON s.id = p.subspace_id WHERE ${within} GROUP BY p.subspace_id
         ON CONFLICT(day, subspace_id) DO UPDATE SET game_ms = excluded.game_ms, stays = excluded.stays, visitors = excluded.visitors`,
      ).run(day, nowMs, endMs, startMs, startMs, endMs, nowMs, startMs);
      // Who of the guests was in which subspace that day: different guests over any period.
      this.stmt(
        `INSERT OR IGNORE INTO stat_room_guest_day(day, subspace_id, user_id)
         SELECT DISTINCT ?, p.subspace_id, p.user_id FROM play_sessions p JOIN subspaces s ON s.id = p.subspace_id
         WHERE ${within} AND p.user_id <> s.owner_id`,
      ).run(day, endMs, nowMs, startMs);
    });
  }

  /** When the oldest stay the play history still keeps began, or null when it is empty. */
  oldestPlayMs(): number | null {
    return (this.stmt('SELECT MIN(started_ms) AS m FROM play_sessions').get() as { m: number | null }).m;
  }

  /** Stays touching [fromMs, toMs), the ones still going end now. */
  playsBetween(fromMs: number, toMs: number, nowMs = Date.now()): { userId: string; startedMs: number; endedMs: number }[] {
    const rows = this
      .stmt('SELECT user_id, started_ms, COALESCE(ended_ms, ?) AS ended FROM play_sessions WHERE started_ms < ? AND COALESCE(ended_ms, ?) > ?')
      .all(nowMs, toMs, nowMs, fromMs) as { user_id: string; started_ms: number; ended: number }[];
    return rows.map((r) => ({ userId: r.user_id, startedMs: r.started_ms, endedMs: r.ended }));
  }

  /** The hours in [fromMs, toMs) that already have a count. */
  statHoursIn(fromMs: number, toMs: number): Set<number> {
    const rows = this.stmt('SELECT hour_ms FROM stat_online WHERE hour_ms >= ? AND hour_ms < ?').all(fromMs, toMs) as { hour_ms: number }[];
    return new Set(rows.map((r) => r.hour_ms));
  }

  /** Accounts' days in [fromDay, toDay] with any time. */
  statUserDays(fromDay: string, toDay: string): { day: string; userId: string; gameMs: number; siteMs: number }[] {
    const rows = this.stmt('SELECT day, user_id, game_ms, site_ms FROM stat_user_day WHERE day >= ? AND day <= ? AND (game_ms > 0 OR site_ms > 0)').all(fromDay, toDay) as { day: string; user_id: string; game_ms: number; site_ms: number }[];
    return rows.map((r) => ({ day: r.day, userId: r.user_id, gameMs: r.game_ms, siteMs: r.site_ms }));
  }

  /** The hourly counts in [fromMs, toMs). */
  statOnlineHours(fromMs: number, toMs: number): { hourMs: number; samples: number; gameSum: number; gameMax: number; allSum: number; allMax: number; rebuilt: boolean }[] {
    const rows = this.stmt('SELECT * FROM stat_online WHERE hour_ms >= ? AND hour_ms < ? ORDER BY hour_ms').all(fromMs, toMs) as {
      hour_ms: number;
      samples: number;
      game_sum: number;
      game_max: number;
      all_sum: number;
      all_max: number;
      rebuilt: number;
    }[];
    return rows.map((r) => ({ hourMs: r.hour_ms, samples: r.samples, gameSum: r.game_sum, gameMax: r.game_max, allSum: r.all_sum, allMax: r.all_max, rebuilt: r.rebuilt === 1 }));
  }

  /**
   * Every account with when it was made, whether it finished the tutorial, and whether it has
   * ever been inside a subspace (by the daily totals or a first visit somewhere).
   */
  statAccounts(): { id: string; createdMs: number; tutorial: boolean; entered: boolean }[] {
    const rows = this
      .stmt(
        `SELECT u.id, u.created_at, EXISTS(SELECT 1 FROM tutorial_done t WHERE t.user_id = u.id) AS tut,
           (EXISTS(SELECT 1 FROM stat_user_day d WHERE d.user_id = u.id AND d.game_ms > 0) OR EXISTS(SELECT 1 FROM subspace_visits v WHERE v.user_id = u.id)) AS entered
         FROM users u`,
      )
      .all() as { id: string; created_at: string; tut: number; entered: number }[];
    return rows.map((r) => ({ id: r.id, createdMs: Date.parse(r.created_at), tutorial: r.tut === 1, entered: r.entered === 1 }));
  }

  /** Subspaces' days in [fromDay, toDay]: time inside and stays begun. */
  statRoomDays(fromDay: string, toDay: string): { day: string; subspaceId: string; gameMs: number; stays: number }[] {
    const rows = this.stmt('SELECT day, subspace_id, game_ms, stays FROM stat_room_day WHERE day >= ? AND day <= ?').all(fromDay, toDay) as { day: string; subspace_id: string; game_ms: number; stays: number }[];
    return rows.map((r) => ({ day: r.day, subspaceId: r.subspace_id, gameMs: r.game_ms, stays: r.stays }));
  }

  /** Which guest was in which subspace on which day, in [fromDay, toDay]. */
  statRoomGuests(fromDay: string, toDay: string): { day: string; subspaceId: string; userId: string }[] {
    const rows = this.stmt('SELECT day, subspace_id, user_id FROM stat_room_guest_day WHERE day >= ? AND day <= ?').all(fromDay, toDay) as { day: string; subspace_id: string; user_id: string }[];
    return rows.map((r) => ({ day: r.day, subspaceId: r.subspace_id, userId: r.user_id }));
  }

  /** Every subspace there is now: names, owner, access and when it was made. */
  statSubspaces(): { id: string; handle: string; name: string; owner: string; access: AccessMode; hasPassword: boolean; createdMs: number }[] {
    const rows = this
      .stmt('SELECT s.id, s.handle, s.name, u.username AS owner, s.access, s.password IS NOT NULL AS pw, s.created_at FROM subspaces s JOIN users u ON u.id = s.owner_id')
      .all() as { id: string; handle: string; name: string; owner: string; access: string; pw: number; created_at: string }[];
    return rows.map((r) => ({ id: r.id, handle: r.handle, name: r.name, owner: r.owner, access: r.access as AccessMode, hasPassword: r.pw === 1, createdMs: Date.parse(r.created_at) }));
  }

  /**
   * What players made and got in [fromMs, toMs): guestbook entries (with a drawing or not),
   * stickers, achievements, badges (with the badge's names) and Матии (their temperament; any
   * temperament of the player's own counts as one, "_custom").
   */
  statSocial(fromMs: number, toMs: number): {
    entries: { ms: number; drawn: boolean }[];
    stickers: number[];
    achievements: number[];
    badges: { ms: number; id: string }[];
    badgeNames: Record<string, { ru: string; en: string }>;
    matias: { ms: number; profile: string }[];
  } {
    const entries = (this.stmt('SELECT created_ms, drawing IS NOT NULL AS drawn FROM guestbook_entries WHERE created_ms >= ? AND created_ms < ?').all(fromMs, toMs) as { created_ms: number; drawn: number }[]).map((r) => ({ ms: r.created_ms, drawn: r.drawn === 1 }));
    const stickers = (this.stmt('SELECT created_ms FROM profile_stickers WHERE created_ms >= ? AND created_ms < ?').all(fromMs, toMs) as { created_ms: number }[]).map((r) => r.created_ms);
    const achievements = (this.stmt('SELECT earned_ms FROM player_achievements WHERE earned_ms >= ? AND earned_ms < ?').all(fromMs, toMs) as { earned_ms: number }[]).map((r) => r.earned_ms);
    const badges = (this.stmt('SELECT got_ms, badge_id FROM user_badges WHERE got_ms >= ? AND got_ms < ?').all(fromMs, toMs) as { got_ms: number; badge_id: string }[]).map((r) => ({ ms: r.got_ms, id: r.badge_id }));
    const badgeNames: Record<string, { ru: string; en: string }> = {};
    for (const r of this.stmt('SELECT id, data FROM badge_defs').all() as { id: string; data: string }[]) {
      try {
        const name = (JSON.parse(r.data) as { name?: { ru?: string; en?: string } }).name;
        badgeNames[r.id] = { ru: name?.ru || r.id, en: name?.en || name?.ru || r.id };
      } catch {
        badgeNames[r.id] = { ru: r.id, en: r.id };
      }
    }
    const matias: { ms: number; profile: string }[] = [];
    for (const r of this.stmt('SELECT created_at, data FROM matias').all() as { created_at: string; data: string }[]) {
      const ms = Date.parse(r.created_at);
      if (!(ms >= fromMs && ms < toMs)) continue;
      try {
        const c = JSON.parse(r.data) as { profileId?: string; customProfile?: { id?: string } | null };
        matias.push({ ms, profile: c.customProfile && c.customProfile.id === c.profileId ? '_custom' : (c.profileId ?? 'calm') });
      } catch {
        // A Матия that does not read is left out.
      }
    }
    return { entries, stickers, achievements, badges, badgeNames, matias };
  }

  /**
   * The players' numbers for the tops of «Социология» over [fromDay, toDay] (fromMs..toMs the same
   * days): time in game and on the site; subspaces made, objects now in them, different guests to
   * them; entries in others' guestbooks, stickers on others' profiles, others' subspaces visited;
   * achievements and badges got. Each is a list of (account, number), unsorted.
   */
  statTopCounts(fromDay: string, toDay: string, fromMs: number, toMs: number): Record<TopMetric, { userId: string; n: number }[]> {
    const q = (sql: string, ...args: (string | number)[]) => (this.stmt(sql).all(...args) as { user_id: string; n: number }[]).map((r) => ({ userId: r.user_id, n: r.n }));
    const fromIso = new Date(fromMs).toISOString();
    const toIso = new Date(toMs).toISOString();
    return {
      game: q('SELECT user_id, SUM(game_ms) AS n FROM stat_user_day WHERE day >= ? AND day <= ? GROUP BY user_id', fromDay, toDay),
      site: q('SELECT user_id, SUM(site_ms) AS n FROM stat_user_day WHERE day >= ? AND day <= ? GROUP BY user_id', fromDay, toDay),
      subspaces: q('SELECT owner_id AS user_id, COUNT(*) AS n FROM subspaces WHERE created_at >= ? AND created_at < ? GROUP BY owner_id', fromIso, toIso),
      objects: q('SELECT owner_id AS user_id, SUM(object_count) AS n FROM subspaces WHERE created_at >= ? AND created_at < ? GROUP BY owner_id', fromIso, toIso),
      guests: q(
        `SELECT s.owner_id AS user_id, COUNT(DISTINCT g.user_id) AS n FROM stat_room_guest_day g JOIN subspaces s ON s.id = g.subspace_id
         WHERE g.day >= ? AND g.day <= ? GROUP BY s.owner_id`,
        fromDay,
        toDay,
      ),
      entries: q(
        `SELECT g.author_id AS user_id, COUNT(*) AS n FROM guestbook_entries g LEFT JOIN subspaces s ON s.id = g.book_id
         WHERE g.created_ms >= ? AND g.created_ms < ? AND (s.owner_id IS NULL OR s.owner_id <> g.author_id) GROUP BY g.author_id`,
        fromMs,
        toMs,
      ),
      stickers: q('SELECT author_id AS user_id, COUNT(*) AS n FROM profile_stickers WHERE created_ms >= ? AND created_ms < ? AND author_id <> owner_id GROUP BY author_id', fromMs, toMs),
      visited: q('SELECT user_id, COUNT(DISTINCT subspace_id) AS n FROM stat_room_guest_day WHERE day >= ? AND day <= ? GROUP BY user_id', fromDay, toDay),
      achievements: q('SELECT user_id, COUNT(*) AS n FROM player_achievements WHERE earned_ms >= ? AND earned_ms < ? GROUP BY user_id', fromMs, toMs),
      badges: q('SELECT user_id, COUNT(*) AS n FROM user_badges WHERE got_ms >= ? AND got_ms < ? GROUP BY user_id', fromMs, toMs),
    };
  }

  /** Account ids with names, and whether each is an admin (the stored role or ADMINS). */
  statPeople(): Map<string, { username: string; admin: boolean }> {
    const rows = this.stmt('SELECT id, username, role FROM users').all() as { id: string; username: string; role: string }[];
    return new Map(rows.map((r) => [r.id, { username: r.username, admin: this.roleFor(r.username, r.role, r.id) === 'admin' }]));
  }

  /** The earliest day the daily totals have. */
  statFirstDay(): string | null {
    return (this.stmt('SELECT MIN(day) AS d FROM stat_user_day').get() as { d: string | null }).d;
  }

  /** Hours never sampled, counted from the play history (inside subspaces only: who was on the site is unknown). */
  statPutRebuilt(rows: { hourMs: number; max: number; avg: number }[], samples: number): void {
    this.tx(() => {
      for (const r of rows) {
        const sum = Math.round(r.avg * samples);
        this.stmt('INSERT OR IGNORE INTO stat_online(hour_ms, samples, game_sum, game_max, all_sum, all_max, rebuilt) VALUES (?, ?, ?, ?, ?, ?, 1)').run(r.hourMs, samples, sum, r.max, sum, r.max);
      }
    });
  }

  listAllSubspaces(query: string, limit = 300): SubspaceRow[] {
    const q = likePattern(query);
    return (
      this
        .stmt(
          `SELECT ${SUBSPACE_COLUMNS} FROM subspaces s JOIN users u ON u.id = s.owner_id
           WHERE s.name LIKE ? ESCAPE '\\' OR s.handle LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' ORDER BY s.modified_at DESC LIMIT ?`,
        )
        .all(q, q, q, limit) as unknown as SubspaceDbRow[]
    ).map(toRow);
  }

  ownedIds(userId: string): string[] {
    return (this.stmt('SELECT id FROM subspaces WHERE owner_id = ?').all(userId) as { id: string }[]).map((r) => r.id);
  }

  // ── guestbooks (a subspace id, or "home" for the main page) ─
  guestbookList(bookId: string, limit: number): GuestbookEntry[] {
    return (this.stmt('SELECT * FROM guestbook_entries WHERE book_id = ? ORDER BY created_ms DESC LIMIT ?').all(bookId, limit) as unknown as GuestbookDbRow[]).map(toEntry);
  }

  guestbookGet(bookId: string, id: string): GuestbookEntry | null {
    const r = this.stmt('SELECT * FROM guestbook_entries WHERE book_id = ? AND id = ?').get(bookId, id) as unknown as GuestbookDbRow | undefined;
    return r ? toEntry(r) : null;
  }

  guestbookAdd(bookId: string, e: GuestbookEntry): void {
    this
      .stmt(
        `INSERT INTO guestbook_entries(id, book_id, author_id, username, matia_name, text, portrait, drawing, link, created_at, created_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(e.id, bookId, e.authorId, e.username, e.matiaName, e.text, e.portrait, e.drawing, e.link, e.createdAt, Date.parse(e.createdAt));
  }

  guestbookRemove(bookId: string, id: string): void {
    this.stmt('DELETE FROM guestbook_entries WHERE book_id = ? AND id = ?').run(bookId, id);
  }

  // ── reports: notes to the support and complaints about content ─
  /** Files a report; false when this account has already complained about the same thing and it still waits. */
  reportAdd(from: User, kind: ReportKind, text: string, target: ReportTarget, targetKey: string): boolean {
    if (kind !== 'support') {
      const dup = this.stmt('SELECT 1 AS x FROM reports WHERE from_id = ? AND target_key = ? AND done_ms IS NULL').get(from.id, targetKey);
      if (dup) return false;
    }
    this.stmt('INSERT INTO reports(id, kind, from_id, from_name, text, target, target_key, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      newServerId('r_'),
      kind,
      from.id,
      from.username,
      text,
      JSON.stringify(target),
      targetKey,
      Date.now(),
    );
    return true;
  }

  /** How many reports of the same shelf this account sent since `sinceMs`. */
  reportsSentSince(fromId: string, group: ReportGroup, sinceMs: number): number {
    const where = group === 'support' ? "kind = 'support'" : "kind <> 'support'";
    const r = this.stmt(`SELECT COUNT(*) AS n FROM reports WHERE from_id = ? AND created_ms >= ? AND ${where}`).get(fromId, sinceMs) as { n: number };
    return r.n;
  }

  reportList(group: ReportGroup, done: boolean, limit: number): ReportItem[] {
    const where = group === 'support' ? "kind = 'support'" : "kind <> 'support'";
    const rows = this.stmt(`SELECT * FROM reports WHERE ${where} AND done_ms IS ${done ? 'NOT ' : ''}NULL ORDER BY created_ms ${done ? 'DESC' : 'ASC'} LIMIT ?`).all(limit) as unknown as ReportDbRow[];
    return rows.flatMap((r) => toReport(r) ?? []);
  }

  reportGet(id: string): ReportItem | null {
    const r = this.stmt('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportDbRow | undefined;
    return (r && toReport(r)) || null;
  }

  reportCounts(): ReportCounts {
    const n = (where: string) => (this.stmt(`SELECT COUNT(*) AS n FROM reports WHERE done_ms IS NULL AND ${where}`).get() as { n: number }).n;
    return { support: n("kind = 'support'"), complaints: n("kind <> 'support'") };
  }

  /** Marks a report dealt with (or puts it back to the waiting ones). */
  reportSetDone(id: string, staff: string | null): void {
    this.stmt('UPDATE reports SET done_by = ?, done_ms = ? WHERE id = ?').run(staff, staff === null ? null : Date.now(), id);
  }

  /** A player's remembered variables in a subspace ("помнить между визитами"). */
  playerVarsLoad(subspaceId: string, userId: string): Record<string, VarValue> {
    const rows = this.stmt('SELECT name, value FROM player_vars WHERE subspace_id = ? AND user_id = ?').all(subspaceId, userId) as { name: string; value: string }[];
    const out: Record<string, VarValue> = {};
    for (const r of rows) {
      try {
        const v = JSON.parse(r.value) as unknown;
        if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[r.name] = v;
      } catch {
        // A row this build can't read is skipped, not fatal.
      }
    }
    return out;
  }

  playerVarSave(subspaceId: string, userId: string, name: string, value: VarValue | null): void {
    if (value === null) this.stmt('DELETE FROM player_vars WHERE subspace_id = ? AND user_id = ? AND name = ?').run(subspaceId, userId, name);
    else this.stmt('INSERT INTO player_vars(subspace_id, user_id, name, value) VALUES (?, ?, ?, ?) ON CONFLICT(subspace_id, user_id, name) DO UPDATE SET value = excluded.value').run(subspaceId, userId, name, JSON.stringify(value));
  }

  playerVarReset(subspaceId: string, name: string): void {
    this.stmt('DELETE FROM player_vars WHERE subspace_id = ? AND name = ?').run(subspaceId, name);
  }

  /** Everyone's kept value of a variable under its new name (one kept under that name before gives way). */
  playerVarRename(subspaceId: string, from: string, to: string): void {
    this.stmt('UPDATE OR REPLACE player_vars SET name = ? WHERE subspace_id = ? AND name = ?').run(to, subspaceId, from);
  }

  /** The best stored numbers of a player variable in a subspace (a leaderboard), best first. */
  playerVarTop(subspaceId: string, name: string, limit: number, order: 'desc' | 'asc'): BoardEntry[] {
    const rows = this.stmt(
      `SELECT pv.user_id AS userId, COALESCE(u.username, '') AS username, COALESCE(pn.matia_name, u.username, '') AS matia, pv.value AS value
       FROM player_vars pv LEFT JOIN users u ON u.id = pv.user_id
       LEFT JOIN player_names pn ON pn.subspace_id = pv.subspace_id AND pn.user_id = pv.user_id
       WHERE pv.subspace_id = ? AND pv.name = ? AND json_type(pv.value) IN ('integer', 'real')
       ORDER BY CAST(pv.value AS REAL) ${order === 'asc' ? 'ASC' : 'DESC'} LIMIT ?`,
    ).all(subspaceId, name, limit) as { userId: string; username: string; matia: string; value: string }[];
    return rows.map((r) => ({ playerId: r.userId, username: r.username, name: r.matia, value: Number(JSON.parse(r.value)) }));
  }

  /** The Матия a player last came into a subspace as (a leaderboard shows it). */
  playerNameSeen(subspaceId: string, userId: string, matiaName: string): void {
    this.stmt('INSERT INTO player_names(subspace_id, user_id, matia_name) VALUES (?, ?, ?) ON CONFLICT(subspace_id, user_id) DO UPDATE SET matia_name = excluded.matia_name').run(subspaceId, userId, matiaName.slice(0, 80));
  }

  /** The ids of a subspace's achievements a player has. */
  achievementsLoad(subspaceId: string, userId: string): string[] {
    return (this.stmt('SELECT achievement_id AS id FROM player_achievements WHERE subspace_id = ? AND user_id = ?').all(subspaceId, userId) as { id: string }[]).map((r) => r.id);
  }

  /** Keeps an achievement a player earned (once), as it was then, with the room it came from. */
  achievementGrant(subspaceId: string, userId: string, a: Achievement, room: { handle: string; name: string }, at = new Date()): void {
    const data = JSON.stringify({ name: a.name, description: a.description, image: a.image, pixelated: !!a.pixelated, handle: room.handle, roomName: room.name, ...(a.look ? { look: a.look } : {}) });
    this.stmt('INSERT OR IGNORE INTO player_achievements(user_id, subspace_id, achievement_id, data, earned_at, earned_ms) VALUES (?, ?, ?, ?, ?, ?)').run(userId, subspaceId, a.id, data, at.toISOString(), at.getTime());
  }

  /** Every achievement a player has, newest first; a room that still exists shows its current @id and name. */
  playerAchievements(userId: string): EarnedAchievement[] {
    const rows = this.stmt(
      `SELECT pa.subspace_id AS roomId, pa.achievement_id AS id, pa.data AS data, pa.earned_at AS earnedAt, s.handle AS handle, s.name AS roomName
       FROM player_achievements pa LEFT JOIN subspaces s ON s.id = pa.subspace_id
       WHERE pa.user_id = ? ORDER BY pa.earned_ms DESC`,
    ).all(userId) as { roomId: string; id: string; data: string; earnedAt: string; handle: string | null; roomName: string | null }[];
    const out: EarnedAchievement[] = [];
    for (const r of rows) {
      try {
        const d = JSON.parse(r.data) as { name: string; description: string; image: string | null; pixelated: boolean; handle: string; roomName: string; look?: unknown };
        const look = d.look ? windowLookSchema.safeParse(d.look) : null;
        out.push({ roomId: r.roomId, handle: r.handle ?? d.handle, roomName: r.roomName ?? d.roomName, id: r.id, name: d.name, description: d.description, image: d.image, pixelated: d.pixelated, earnedAt: r.earnedAt, ...(look?.success ? { look: look.data } : {}) });
      } catch {
        // A row this build can't read is left out.
      }
    }
    return out;
  }

  /** Badges of earned achievements and the pictures and fonts of their looks (kept by the asset clean-up). */
  achievementAssetIds(): string[] {
    const rows = this.stmt("SELECT DISTINCT json_extract(data, '$.image') AS image FROM player_achievements").all() as { image: string | null }[];
    const looks = this.stmt("SELECT json_extract(data, '$.look') AS look FROM player_achievements WHERE json_extract(data, '$.look') IS NOT NULL").all() as { look: string }[];
    const fromLooks = looks.flatMap((r) => {
      const look = windowLookSchema.safeParse(JSON.parse(r.look));
      return look.success ? windowLookAssetIds(look.data) : [];
    });
    return [...new Set([...rows.flatMap((r) => (r.image ? [r.image] : [])), ...fromLooks])];
  }

  /** Someone entered: counted once per account, ever. The owner's own visits don't count. */
  recordVisit(subspaceId: string, userId: string): void {
    this
      .stmt(`INSERT OR IGNORE INTO subspace_visits(subspace_id, user_id, first_at) SELECT id, ?, ? FROM subspaces WHERE id = ? AND owner_id <> ?`)
      .run(userId, now(), subspaceId, userId);
  }

  guestbookLastPost(bookId: string, authorId: string): number | null {
    const r = this.stmt('SELECT MAX(created_ms) AS t FROM guestbook_entries WHERE book_id = ? AND author_id = ?').get(bookId, authorId) as { t: number | null };
    return r.t ?? null;
  }

  usersByName(names: string[]): RoomMember[] {
    const out: RoomMember[] = [];
    const q = this.stmt('SELECT id, username FROM users WHERE username = ? OR id = ?');
    for (const raw of new Set(names.map((n) => n.trim().replace(/^@+/, '').toLowerCase()).filter(Boolean))) {
      const r = q.get(raw, raw) as { id: string; username: string } | undefined;
      if (r && !out.some((m) => m.id === r.id)) out.push({ id: r.id, username: r.username });
    }
    return out;
  }

  setActiveMatia(userId: string, matiaId: string | null): void {
    this.stmt('UPDATE users SET active_matia = ? WHERE id = ?').run(matiaId, userId);
  }

  createSession(userId: string): string {
    const token = randomBytes(32).toString('hex');
    const t = now();
    this.stmt('INSERT INTO sessions(token_hash, user_id, created_at, last_seen) VALUES (?, ?, ?, ?)').run(sha256(token), userId, t, t);
    return token;
  }

  /** The account behind a session token — null if unknown, expired or banned. */
  sessionUser(token: string): User | null {
    const hash = sha256(token);
    const r = this.stmt('SELECT user_id, last_seen FROM sessions WHERE token_hash = ?').get(hash) as { user_id: string; last_seen: string } | undefined;
    if (!r) return null;
    const idle = Date.now() - Date.parse(r.last_seen);
    if (!(idle < SESSION_TTL_MS)) {
      this.stmt('DELETE FROM sessions WHERE token_hash = ?').run(hash);
      return null;
    }
    // Touch at most hourly: sessions list who is active without a write per request.
    if (idle > SESSION_TOUCH_MS) this.stmt('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').run(now(), hash);
    if (this.activeBan(r.user_id)) return null;
    return this.user(r.user_id);
  }

  /** Deletes every session unused for SESSION_TTL_MS; returns how many. */
  /** Gives the pages freed by deletes back to the disk; the daily cleanups end with it. */
  compact(): void {
    this.db.exec('PRAGMA incremental_vacuum');
  }

  pruneSessions(nowMs = Date.now()): number {
    // last_seen is an ISO string in UTC, so string order is time order.
    const cutoff = new Date(nowMs - SESSION_TTL_MS).toISOString();
    return Number(this.stmt('DELETE FROM sessions WHERE last_seen < ?').run(cutoff).changes);
  }

  deleteSession(token: string): void {
    this.stmt('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  /**
   * All the time the account spent inside subspaces, up to this moment. The play history keeps only
   * PLAY_HISTORY_MS, so the days it no longer covers whole come from the «Социология» day totals
   * (kept forever); the rest from the history itself, the stays still going counted up to now
   * (their seen_ms is confirmed only once a minute).
   */
  playedMs(userId: string, nowMs = Date.now()): number {
    // The first Moscow day the history still covers whole (the pruning may have cut into the one before).
    const msk = 3 * 3600_000;
    const day = 24 * 3600_000;
    const fromMs = Math.floor((nowMs - PLAY_HISTORY_MS + msk) / day) * day - msk + day;
    const fromDay = new Date(fromMs + msk).toISOString().slice(0, 10);
    const old = (this.stmt('SELECT SUM(game_ms) AS n FROM stat_user_day WHERE user_id = ? AND day < ?').get(userId, fromDay) as { n: number | null }).n ?? 0;
    const kept = (this
      .stmt('SELECT SUM(MIN(COALESCE(ended_ms, ?), ?) - MAX(started_ms, ?)) AS n FROM play_sessions WHERE user_id = ? AND COALESCE(ended_ms, ?) > ?')
      .get(nowMs, nowMs, fromMs, userId, nowMs, fromMs) as { n: number | null }).n ?? 0;
    return Math.max(0, Number(old) + Number(kept));
  }

  /** What a profile counts about its player. */
  profileStats(userId: string): ProfileStats {
    const n = (sql: string, ...args: (string | number)[]) => Number((this.stmt(sql).get(...args) as { n: number | null }).n ?? 0);
    return {
      rooms: n('SELECT COUNT(*) AS n FROM subspaces WHERE owner_id = ?', userId),
      guests: n('SELECT COUNT(DISTINCT v.user_id) AS n FROM subspace_visits v JOIN subspaces s ON s.id = v.subspace_id WHERE s.owner_id = ?', userId),
      drawings: n('SELECT COUNT(*) AS n FROM guestbook_entries g JOIN subspaces s ON s.id = g.book_id WHERE s.owner_id = ? AND g.drawing IS NOT NULL AND g.author_id <> ?', userId, userId),
      stickers: n('SELECT COUNT(*) AS n FROM profile_stickers WHERE owner_id = ? AND author_id <> ?', userId, userId),
      playedSeconds: Math.round(this.playedMs(userId) / 1000),
      matias: n('SELECT COUNT(*) AS n FROM matias WHERE user_id = ?', userId),
      badges: n('SELECT COUNT(*) AS n FROM user_badges b JOIN badge_defs d ON d.id = b.badge_id WHERE b.user_id = ? AND d.archived = 0', userId),
    };
  }

  // ── badges ──────────────────────────────────────────────────
  private badgeFromRow(r: { id: string; data: string; sort: number; archived: number }): BadgeDef | null {
    try {
      const data = badgeDataSchema.safeParse(JSON.parse(r.data));
      return data.success ? { id: r.id, sort: r.sort, archived: !!r.archived, data: data.data } : null;
    } catch {
      return null;
    }
  }

  /** Every badge and role sign, in the admin's order (archived ones too). */
  badgeDefs(): BadgeDef[] {
    const rows = this.stmt('SELECT id, data, sort, archived FROM badge_defs ORDER BY sort, created_ms').all() as { id: string; data: string; sort: number; archived: number }[];
    return rows.flatMap((r) => {
      const d = this.badgeFromRow(r);
      return d ? [d] : [];
    });
  }

  badgeDef(id: string): BadgeDef | null {
    const r = this.stmt('SELECT id, data, sort, archived FROM badge_defs WHERE id = ?').get(id) as { id: string; data: string; sort: number; archived: number } | undefined;
    return r ? this.badgeFromRow(r) : null;
  }

  /** Makes or changes a badge; a new one goes to the end of the list. A new «first N» badge is handed out at once. */
  saveBadgeDef(id: string, data: BadgeData, archived = false, nowMs = Date.now()): BadgeDef {
    const had = this.badgeDef(id);
    if (had) this.stmt('UPDATE badge_defs SET data = ?, archived = ? WHERE id = ?').run(JSON.stringify(data), archived ? 1 : 0, id);
    else {
      const last = (this.stmt('SELECT MAX(sort) AS n FROM badge_defs').get() as { n: number | null }).n ?? -1;
      this.stmt('INSERT INTO badge_defs(id, data, sort, archived, created_ms) VALUES (?, ?, ?, ?, ?)').run(id, JSON.stringify(data), last + 1, archived ? 1 : 0, nowMs);
    }
    if (data.rule.kind === 'firstCreators' && !this.badgeOwnerCount(id)) this.fillFirstCreators(id, data.rule.n, false);
    return this.badgeDef(id)!;
  }

  /** The admin's order: these ids first, in this order. */
  reorderBadges(ids: string[]): void {
    this.tx(() => ids.forEach((id, i) => this.stmt('UPDATE badge_defs SET sort = ? WHERE id = ?').run(i, id)));
  }

  /** Gives a badge once; true when the player did not have it. `seen` = no award scene for it. */
  grantBadge(userId: string, badgeId: string, source: 'auto' | 'admin' | 'event' | 'first', seen: boolean, at = new Date(), note = ''): boolean {
    const r = this.stmt('INSERT OR IGNORE INTO user_badges(user_id, badge_id, got_at, got_ms, source, seen, note) VALUES (?, ?, ?, ?, ?, ?, ?)').run(userId, badgeId, at.toISOString(), at.getTime(), source, seen ? 1 : 0, note);
    return Number(r.changes) > 0;
  }

  /** Changes the thanks on a badge the player has; false when they do not have it. */
  setBadgeNote(userId: string, badgeId: string, note: string): boolean {
    return Number(this.stmt('UPDATE user_badges SET note = ? WHERE user_id = ? AND badge_id = ?').run(note, userId, badgeId).changes) > 0;
  }

  revokeBadge(userId: string, badgeId: string): boolean {
    return Number(this.stmt('DELETE FROM user_badges WHERE user_id = ? AND badge_id = ?').run(userId, badgeId).changes) > 0;
  }

  markBadgeSeen(userId: string, badgeId: string): void {
    this.stmt('UPDATE user_badges SET seen = 1 WHERE user_id = ? AND badge_id = ?').run(userId, badgeId);
  }

  private badgeOwnerCount(badgeId: string): number {
    return (this.stmt('SELECT COUNT(*) AS n FROM user_badges WHERE badge_id = ?').get(badgeId) as { n: number }).n;
  }

  /** How many players have each badge. */
  badgeOwnerCounts(): Map<string, number> {
    const rows = this.stmt('SELECT badge_id AS id, COUNT(*) AS n FROM user_badges GROUP BY badge_id').all() as { id: string; n: number }[];
    return new Map(rows.map((r) => [r.id, r.n]));
  }

  /** Who has a badge, newest first. */
  badgeOwners(badgeId: string): { username: string; gotAt: string; note: string }[] {
    return this.stmt('SELECT u.username AS username, b.got_at AS gotAt, b.note AS note FROM user_badges b JOIN users u ON u.id = b.user_id WHERE b.badge_id = ? ORDER BY b.got_ms DESC').all(badgeId) as { username: string; gotAt: string; note: string }[];
  }

  /** A player's badges (not archived ones), newest first; `unseen`: only those still waiting for their award scene. */
  badgeViews(userId: string, unseen = false): BadgeView[] {
    const defs = new Map(this.badgeDefs().filter((d) => !d.archived && !isRoleSign(d.data)).map((d) => [d.id, d]));
    const counts = this.badgeOwnerCounts();
    const rows = this.stmt(`SELECT badge_id AS id, got_at AS gotAt, note FROM user_badges WHERE user_id = ? ${unseen ? 'AND seen = 0' : ''} ORDER BY got_ms DESC`).all(userId) as { id: string; gotAt: string; note: string }[];
    return rows.flatMap((r) => {
      const d = defs.get(r.id);
      return d ? [{ id: d.id, data: d.data, gotAt: r.gotAt, owners: counts.get(d.id) ?? 0, ...(r.note ? { note: r.note } : {}) }] : [];
    });
  }

  /**
   * The Tab list's status signs, by rank or room role: the admin's and the moderator's own badges
   * (the ones their role gives), the room's owner and co-editor their signs.
   */
  roleSigns(): Partial<Record<RoleSign, BadgeView>> {
    const out: Partial<Record<RoleSign, BadgeView>> = {};
    const live = this.badgeDefs().filter((d) => !d.archived);
    for (const d of live) if (d.data.rule.kind === 'roleSign' && !out[d.data.rule.sign]) out[d.data.rule.sign] = { id: d.id, data: d.data, gotAt: '', owners: 0 };
    for (const d of live) if (d.data.rule.kind === 'role') out[d.data.rule.role] = { id: d.id, data: d.data, gotAt: '', owners: 0 };
    return out;
  }

  /** The 1-3 badges each of these players chose for the Tab list (of the ones they still have), by username. */
  tabBadges(usernames: readonly string[]): Record<string, BadgeView[]> {
    const out: Record<string, BadgeView[]> = {};
    for (const name of usernames) {
      const user = this.userByName(name);
      const tab = user ? this.profile(user.id).badgeBoard.tab : [];
      if (!user || !tab.length) continue;
      const have = this.badgeViews(user.id);
      // The admin's and the moderator's badges stand in the list by the role itself, never chosen.
      out[user.username] = tab.flatMap((id) => have.filter((b) => b.id === id && b.data.rule.kind !== 'role'));
    }
    return out;
  }

  /** Pictures of badges (kept by the asset clean-up). */
  badgeAssetIds(): string[] {
    return [...new Set(this.badgeDefs().flatMap((d) => assetsOfBadge(d.data)))];
  }

  /**
   * Hands out the badges that come by themselves (role, numbers, account age) and takes a role's
   * badge back when the role is gone. `seen`: given without an award scene.
   */
  syncBadges(user: User, seen = false, nowMs = Date.now()): void {
    const defs = this.badgeDefs().filter((d) => !d.archived);
    if (!defs.some((d) => ['role', 'stat', 'age'].includes(d.data.rule.kind))) return;
    const stats = this.profileStats(user.id);
    const have = new Set((this.stmt('SELECT badge_id AS id FROM user_badges WHERE user_id = ?').all(user.id) as { id: string }[]).map((r) => r.id));
    // A badge given here counts for the «how many badges» ones: go round again while any came.
    for (let more = true; more; ) {
      more = false;
      for (const d of defs) {
        const ok = autoEligible(d.data.rule, stats, user.role, user.createdAt, nowMs);
        if (ok === true && !have.has(d.id) && this.grantBadge(user.id, d.id, 'auto', seen, new Date(nowMs))) {
          have.add(d.id);
          stats.badges++;
          more = true;
        }
        if (ok === false && have.has(d.id) && d.data.rule.kind === 'role' && this.revokeBadge(user.id, d.id)) {
          have.delete(d.id);
          stats.badges--;
        }
      }
    }
  }

  /** The first creators' badges, for a player who has just made a subspace (while places are left). */
  grantFirstCreators(userId: string): void {
    for (const d of this.badgeDefs()) {
      if (d.archived || d.data.rule.kind !== 'firstCreators') continue;
      if (this.badgeOwnerCount(d.id) < d.data.rule.n) this.grantBadge(userId, d.id, 'first', false);
    }
  }

  /** Gives a «first N» badge to the first N players, counted by the first subspace each still has. */
  private fillFirstCreators(badgeId: string, n: number, seen: boolean): void {
    const first = this.stmt('SELECT owner_id AS id, MIN(created_at) AS at FROM subspaces GROUP BY owner_id ORDER BY at LIMIT ?').all(n) as { id: string; at: string }[];
    this.tx(() => {
      for (const f of first) this.grantBadge(f.id, badgeId, 'first', seen);
    });
  }

  /** A click on a visiting Церетэл: his badges for the player, the first one newly given (or null). */
  catchCereteel(userId: string): BadgeView | null {
    let given: string | null = null;
    for (const d of this.badgeDefs()) {
      if (d.archived || d.data.rule.kind !== 'event' || d.data.rule.event !== 'cereteelCatch') continue;
      if (this.grantBadge(userId, d.id, 'event', true)) given ??= d.id;
    }
    return given ? (this.badgeViews(userId).find((b) => b.id === given) ?? null) : null;
  }

  /**
   * Staying in Lowerspace to the end: «Тьма» (it plays its award scene in the main menu, where the player
   * is thrown). Returns whether it was newly given.
   */
  darknessBadge(userId: string): boolean {
    let given = false;
    for (const d of this.badgeDefs()) {
      if (d.archived || d.data.rule.kind !== 'event' || d.data.rule.event !== 'darkness') continue;
      if (this.grantBadge(userId, d.id, 'event', false)) given = true;
    }
    return given;
  }

  /** The «alone» badges for a player who has been the only one in a subspace for `hours` on end; true when one was newly given. */
  aloneBadges(userId: string, hours: number, defs = this.badgeDefs()): boolean {
    let given = false;
    for (const d of defs) {
      if (d.archived || d.data.rule.kind !== 'alone' || hours < d.data.rule.hours) continue;
      if (this.grantBadge(userId, d.id, 'event', false)) given = true;
    }
    return given;
  }

  /** The fewest hours an «alone» badge waits for, or null when there is none. */
  aloneBadgeHours(defs = this.badgeDefs()): number | null {
    const hours = defs.flatMap((d) => (!d.archived && d.data.rule.kind === 'alone' ? [d.data.rule.hours] : []));
    return hours.length ? Math.min(...hours) : null;
  }

  /** Going through the tutorial: its badges, with their award scenes (they come with the next notices). */
  tutorialBadge(userId: string): void {
    this.stmt('INSERT OR IGNORE INTO tutorial_done(user_id, done_ms) VALUES (?, ?)').run(userId, Date.now());
    for (const d of this.badgeDefs()) {
      if (d.archived || d.data.rule.kind !== 'event' || d.data.rule.event !== 'tutorial') continue;
      this.grantBadge(userId, d.id, 'event', false);
    }
  }

  // ── the admin's timed notifications on the home screen (src/model/notices.ts) ──
  postNotice(authorId: string, p: { text: string; audience: NoticeAudience; minHours: number | null; targetId: string | null; hours: number; dismissOnRead: boolean }): string {
    const id = newServerId('np_');
    const at = Date.now();
    this.stmt('INSERT INTO admin_posts(id, text, audience, min_hours, target_id, dismiss_on_read, author_id, created_ms, expires_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id,
      p.text,
      p.audience,
      p.minHours,
      p.targetId,
      p.dismissOnRead ? 1 : 0,
      authorId,
      at,
      at + Math.round(p.hours * 3_600_000),
    );
    return id;
  }

  /** Taken down before its time: it simply ends now. */
  endNotice(id: string): boolean {
    return Number(this.stmt('UPDATE admin_posts SET expires_ms = ? WHERE id = ? AND expires_ms > ?').run(Date.now(), id, Date.now()).changes) > 0;
  }

  private liveNoticeRows() {
    return this.stmt('SELECT * FROM admin_posts WHERE expires_ms > ? ORDER BY created_ms DESC').all(Date.now()) as {
      id: string;
      text: string;
      audience: NoticeAudience;
      min_hours: number | null;
      target_id: string | null;
      dismiss_on_read: number;
      author_id: string;
      created_ms: number;
      expires_ms: number;
    }[];
  }

  /** The live ones, for the admin's tab. */
  liveNotices(): NoticeAdminView[] {
    return this.liveNoticeRows().map((r) => ({
      id: r.id,
      text: r.text,
      createdAt: r.created_ms,
      expiresAt: r.expires_ms,
      dismissOnRead: !!r.dismiss_on_read,
      audience: r.audience,
      minHours: r.min_hours,
      target: r.target_id ? (this.user(r.target_id)?.username ?? null) : null,
      author: this.user(r.author_id)?.username ?? '',
    }));
  }

  /** The live ones this player is among. */
  // ── the same notifications as web pushes (server/push.ts) ──
  /** The VAPID key pair, made by `make` the first time and kept from then on. */
  vapidKeys(make: () => { publicKey: string; privateKey: string }): { publicKey: string; privateKey: string } {
    const row = this.stmt("SELECT value FROM meta WHERE key = 'vapid'").get() as { value: string } | undefined;
    if (row) return JSON.parse(row.value) as { publicKey: string; privateKey: string };
    const keys = make();
    this.stmt("INSERT INTO meta(key, value) VALUES ('vapid', ?)").run(JSON.stringify(keys));
    return keys;
  }

  /** This device now gets this account's pushes (a device another account had moves over); the oldest past `max` leave. */
  addPushSub(userId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }, max: number): void {
    this.tx(() => {
      this.stmt('INSERT OR REPLACE INTO push_subs(endpoint, user_id, p256dh, auth, created_ms) VALUES (?, ?, ?, ?, ?)').run(sub.endpoint, userId, sub.keys.p256dh, sub.keys.auth, Date.now());
      this.stmt('DELETE FROM push_subs WHERE user_id = ? AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE user_id = ? ORDER BY created_ms DESC LIMIT ?)').run(userId, userId, max);
    });
  }

  /** Gone: by the player (only their own) or by the push service (`userId` left out). */
  dropPushSub(endpoint: string, userId?: string): void {
    if (userId) this.stmt('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').run(endpoint, userId);
    else this.stmt('DELETE FROM push_subs WHERE endpoint = ?').run(endpoint);
  }

  pushSubs(): { endpoint: string; userId: string; p256dh: string; auth: string }[] {
    return this.stmt('SELECT endpoint, user_id AS userId, p256dh, auth FROM push_subs').all() as { endpoint: string; userId: string; p256dh: string; auth: string }[];
  }

  noticesFor(userId: string): Notice[] {
    const rows = this.liveNoticeRows();
    if (!rows.length) return [];
    let played: number | null = null;
    let tutorial: boolean | null = null;
    const playedHours = () =>
      (played ??= this.playedMs(userId) / 3_600_000);
    // Gone through: since this was kept, or earlier, by the tutorial's badge.
    const passed = () =>
      (tutorial ??=
        !!this.stmt('SELECT 1 FROM tutorial_done WHERE user_id = ?').get(userId) ||
        this.badgeDefs().some((d) => d.data.rule.kind === 'event' && d.data.rule.event === 'tutorial' && !!this.stmt('SELECT 1 FROM user_badges WHERE user_id = ? AND badge_id = ?').get(userId, d.id)));
    return rows
      .filter((r) => (r.audience === 'all' ? true : r.audience === 'user' ? r.target_id === userId : r.audience === 'played' ? playedHours() >= (r.min_hours ?? 0) : passed()))
      .map((r) => ({ id: r.id, text: r.text, createdAt: r.created_ms, expiresAt: r.expires_ms, dismissOnRead: !!r.dismiss_on_read }));
  }

  /** Built-in badges added after a database got its first ones: each written once, so one the admin deleted stays deleted. */
  private seedLateBadges(): void {
    for (const id of ['darkness', 'ny2027']) {
      const key = `badge:${id}`;
      const b = BUILTIN_BADGES.find((x) => x.id === id);
      if (!b || this.stmt('SELECT 1 FROM meta WHERE key = ?').get(key)) continue;
      const sort = (this.stmt('SELECT COALESCE(MAX(sort), -1) + 1 AS n FROM badge_defs').get() as { n: number }).n;
      this.stmt('INSERT OR IGNORE INTO badge_defs(id, data, sort, archived, created_ms) VALUES (?, ?, ?, 0, ?)').run(b.id, JSON.stringify(badgeDataSchema.parse(b.data)), sort, Date.now());
      this.stmt('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)').run(key, '1');
    }
    // «2027» was written with the holo film; once, it takes the glitter made for it (unless an admin chose another finish).
    if (!this.stmt("SELECT 1 FROM meta WHERE key = 'badge:ny2027:glitter'").get()) {
      const r = this.stmt("SELECT data FROM badge_defs WHERE id = 'ny2027'").get() as { data: string } | undefined;
      const d = r ? (JSON.parse(r.data) as { finish?: string }) : null;
      if (d && d.finish === 'holo') this.stmt("UPDATE badge_defs SET data = ? WHERE id = 'ny2027'").run(JSON.stringify({ ...d, finish: 'glitter' }));
      this.stmt("INSERT OR REPLACE INTO meta(key, value) VALUES ('badge:ny2027:glitter', '1')").run();
    }
  }

  /**
   * Once, into a database without badges: the built-in badges and role signs, every player's badges
   * for what they had already done (quietly), and the first creators' badge (with its award scene).
   */
  private seedBadges(): void {
    if (this.stmt("SELECT 1 FROM meta WHERE key = 'badges'").get()) return;
    const at = Date.now();
    this.tx(() => {
      BUILTIN_BADGES.forEach((b, i) => {
        this.stmt('INSERT OR IGNORE INTO badge_defs(id, data, sort, archived, created_ms) VALUES (?, ?, ?, 0, ?)').run(b.id, JSON.stringify(badgeDataSchema.parse(b.data)), i, at);
      });
    });
    const ids = (this.stmt('SELECT id FROM users').all() as { id: string }[]).map((r) => r.id);
    this.tx(() => {
      for (const id of ids) {
        const u = this.user(id);
        if (u) this.syncBadges(u, true, at);
      }
    });
    for (const d of this.badgeDefs()) if (d.data.rule.kind === 'firstCreators') this.fillFirstCreators(d.id, d.data.rule.n, false);
    this.stmt("INSERT OR REPLACE INTO meta(key, value) VALUES ('badges', '1')").run();
  }

  // ── stickers on profiles ────────────────────────────────────
  /** The stickers on a profile now, oldest first. */
  stickers(ownerId: string): Sticker[] {
    return (this.stmt('SELECT * FROM profile_stickers WHERE owner_id = ? AND hanging = 1 ORDER BY created_ms').all(ownerId) as unknown as StickerDbRow[]).map(toSticker);
  }

  sticker(ownerId: string, id: string): Sticker | null {
    const r = this.stmt('SELECT * FROM profile_stickers WHERE owner_id = ? AND id = ?').get(ownerId, id) as unknown as StickerDbRow | undefined;
    return r ? toSticker(r) : null;
  }

  /**
   * Sticks a sticker on. Past STICKERS_HANGING_MAX the oldest ones not pinned go to the archive;
   * returns their ids.
   */
  addSticker(ownerId: string, s: Sticker): string[] {
    return this.tx(() => {
      this
        .stmt(
          `INSERT INTO profile_stickers(id, owner_id, author_id, username, matia_name, drawing, caption, style, place, pinned, hanging, created_at, created_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(s.id, ownerId, s.authorId, s.username, s.matiaName, s.drawing, s.caption, s.style, JSON.stringify(s.place), s.pinned ? 1 : 0, s.createdAt, Date.parse(s.createdAt));
      const hanging = this.stmt('SELECT id, pinned FROM profile_stickers WHERE owner_id = ? AND hanging = 1 ORDER BY created_ms').all(ownerId) as { id: string; pinned: number }[];
      const archived: string[] = [];
      for (const h of hanging) {
        if (hanging.length - archived.length <= STICKERS_HANGING_MAX) break;
        if (h.pinned || h.id === s.id) continue;
        archived.push(h.id);
      }
      for (const id of archived) this.stmt('UPDATE profile_stickers SET hanging = 0 WHERE id = ?').run(id);
      return archived;
    });
  }

  /** Stickers taken off the profile, newest first. */
  stickerArchive(ownerId: string): Sticker[] {
    return (this.stmt('SELECT * FROM profile_stickers WHERE owner_id = ? AND hanging = 0 ORDER BY created_ms DESC').all(ownerId) as unknown as StickerDbRow[]).map(toSticker);
  }

  /**
   * The owner's changes: moved, pinned, hung back or taken off, removed. False (nothing changed)
   * when more than STICKERS_HANGING_MAX would hang.
   */
  applyStickerChanges(ownerId: string, changes: StickerChanges): boolean {
    const tooMany = new Error('tooManyStickers');
    try {
      return this.tx(() => {
        for (const id of changes.removed) this.stmt('DELETE FROM profile_stickers WHERE owner_id = ? AND id = ?').run(ownerId, id);
        for (const c of changes.changed) {
          this.stmt('UPDATE profile_stickers SET place = ?, pinned = ?, hanging = ? WHERE owner_id = ? AND id = ?').run(JSON.stringify(c.place), c.pinned ? 1 : 0, c.hanging ? 1 : 0, ownerId, c.id);
        }
        const n = (this.stmt('SELECT COUNT(*) AS n FROM profile_stickers WHERE owner_id = ? AND hanging = 1').get(ownerId) as { n: number }).n;
        if (n > STICKERS_HANGING_MAX) throw tooMany;
        return true;
      });
    } catch (err) {
      if (err === tooMany) return false;
      throw err;
    }
  }

  removeSticker(ownerId: string, id: string): void {
    this.stmt('DELETE FROM profile_stickers WHERE owner_id = ? AND id = ?').run(ownerId, id);
  }

  /** When this author last stuck a sticker on this profile (ms), or null. */
  stickerLastPost(ownerId: string, authorId: string): number | null {
    const r = this.stmt('SELECT MAX(created_ms) AS t FROM profile_stickers WHERE owner_id = ? AND author_id = ?').get(ownerId, authorId) as { t: number | null };
    return r.t ?? null;
  }

  stickerAssetIds(): string[] {
    // The support wall's stickers too, also those of orders not paid yet (their picture is uploaded first).
    return (this.stmt('SELECT DISTINCT drawing FROM profile_stickers UNION SELECT DISTINCT drawing FROM support_orders WHERE drawing IS NOT NULL').all() as { drawing: string }[]).map((r) => r.drawing);
  }

  // ── «Поддержать игру» ───────────────────────────────────────
  /** A new order, waiting for its payment. */
  supportOrderAdd(userId: string, d: SupportOrderDraft): string {
    const id = newServerId('so_');
    this.stmt('INSERT INTO support_orders(id, user_id, amount, anon, hide_amount, drawing, style, spot, status, created_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      id,
      userId,
      d.amount,
      d.anon ? 1 : 0,
      d.hideAmount ? 1 : 0,
      d.sticker?.drawing ?? null,
      d.sticker?.style ?? null,
      // The phone's spot rides in the same JSON as «phone», the drawn shape as «mask».
      d.sticker ? JSON.stringify({ ...d.sticker.spot, phone: d.sticker.phone, mask: d.sticker.mask ?? null }) : null,
      'pending',
      Date.now(),
    );
    return id;
  }

  supportOrderSetPayment(id: string, paymentId: string): void {
    this.stmt('UPDATE support_orders SET payment_id = ? WHERE id = ?').run(paymentId, id);
  }

  supportOrderByPayment(paymentId: string): { id: string; status: string; amount: number } | null {
    return (this.stmt('SELECT id, status, amount FROM support_orders WHERE payment_id = ?').get(paymentId) as { id: string; status: string; amount: number } | undefined) ?? null;
  }

  /** The payment went through: the sticker goes on the wall. Once only; true when it was this call. */
  supportOrderPaid(id: string): boolean {
    return Number(this.stmt("UPDATE support_orders SET status = 'paid', paid_ms = ? WHERE id = ? AND status = 'pending'").run(Date.now(), id).changes) > 0;
  }

  supportOrderCancel(id: string): void {
    this.stmt("UPDATE support_orders SET status = 'canceled' WHERE id = ? AND status = 'pending'").run(id);
  }

  /** The wall: paid stickers not taken off, oldest first, with the nick and amount only where the payer let them show. */
  supportWall(): SupportWallSticker[] {
    const rows = this.stmt(
      `SELECT o.id, o.drawing, o.style, o.spot, o.amount, o.anon, o.hide_amount, u.username FROM support_orders o JOIN users u ON u.id = o.user_id
       WHERE o.status = 'paid' AND o.drawing IS NOT NULL AND o.sticker_removed = 0 ORDER BY o.paid_ms`,
    ).all() as { id: string; drawing: string; style: StickerStyle; spot: string; amount: number; anon: number; hide_amount: number; username: string }[];
    return rows.map((r) => ({ id: r.id, drawing: r.drawing, style: r.style, ...(JSON.parse(r.spot) as Pick<SupportWallSticker, 'x' | 'y' | 'rot' | 'scale' | 'phone' | 'mask'>), amount: r.hide_amount ? null : r.amount, nick: r.anon ? null : r.username }));
  }

  /** The author's list: every paid order, those still waiting for the badge first, then the newest. */
  supportOrders(): SupportOrderView[] {
    const rows = this.stmt(
      `SELECT o.*, u.username FROM support_orders o JOIN users u ON u.id = o.user_id WHERE o.status = 'paid'
       ORDER BY (o.badge_given_ms IS NOT NULL), o.paid_ms DESC LIMIT 500`,
    ).all() as { id: string; username: string; amount: number; anon: number; hide_amount: number; drawing: string | null; sticker_removed: number; paid_ms: number; badge_given_ms: number | null }[];
    return rows.map((r) => ({
      id: r.id,
      username: r.username,
      amount: r.amount,
      anon: !!r.anon,
      hideAmount: !!r.hide_amount,
      drawing: r.drawing,
      stickerRemoved: !!r.sticker_removed,
      paidAt: new Date(r.paid_ms).toISOString(),
      badgeGivenAt: r.badge_given_ms ? new Date(r.badge_given_ms).toISOString() : null,
    }));
  }

  /** How many paid orders still wait for the author's badge. */
  supportWaiting(): number {
    return (this.stmt("SELECT COUNT(*) AS n FROM support_orders WHERE status = 'paid' AND badge_given_ms IS NULL").get() as { n: number }).n;
  }

  /** The author gave the badge for these orders (all of one player's at once). */
  supportBadgeGiven(userId: string): void {
    this.stmt("UPDATE support_orders SET badge_given_ms = ? WHERE user_id = ? AND status = 'paid' AND badge_given_ms IS NULL").run(Date.now(), userId);
  }

  supportOrderUser(id: string): string | null {
    return (this.stmt('SELECT user_id FROM support_orders WHERE id = ?').get(id) as { user_id: string } | undefined)?.user_id ?? null;
  }

  /** The author gives a player a sticker to put on without paying (the money came, the sticker did not). */
  supportGrantAdd(userId: string, amount: number, badge: boolean): string {
    const id = newServerId('sg_');
    this.stmt('INSERT INTO support_grants(id, user_id, amount, badge, created_ms) VALUES (?, ?, ?, ?, ?)').run(id, userId, amount, badge ? 1 : 0, Date.now());
    return id;
  }

  /** Grants not used yet: all of them (the author's list), or one player's oldest. */
  supportGrants(userId?: string): SupportGrant[] {
    const rows = this.stmt(
      `SELECT g.id, g.amount, g.badge, g.created_ms, u.username FROM support_grants g JOIN users u ON u.id = g.user_id
       WHERE g.used_ms IS NULL ${userId ? 'AND g.user_id = ?' : ''} ORDER BY g.created_ms`,
    ).all(...(userId ? [userId] : [])) as { id: string; amount: number; badge: number; created_ms: number; username: string }[];
    return rows.map((r) => ({ id: r.id, username: r.username, amount: r.amount, badge: !!r.badge, createdAt: new Date(r.created_ms).toISOString() }));
  }

  /** Taken back before it was used; true when it was there. */
  supportGrantRevoke(id: string): boolean {
    return Number(this.stmt('DELETE FROM support_grants WHERE id = ? AND used_ms IS NULL').run(id).changes) > 0;
  }

  /**
   * The grant used: the order made and paid at once, its sticker on the wall. Null when the grant is
   * not the player's or used already. Without the grant's «badge» the order does not wait for «Благодарность».
   */
  supportGrantUse(grantId: string, userId: string, d: SupportOrderDraft): string | null {
    const g = this.stmt('SELECT amount, badge FROM support_grants WHERE id = ? AND user_id = ? AND used_ms IS NULL').get(grantId, userId) as { amount: number; badge: number } | undefined;
    if (!g || !d.sticker) return null;
    const now = Date.now();
    if (!Number(this.stmt('UPDATE support_grants SET used_ms = ? WHERE id = ? AND used_ms IS NULL').run(now, grantId).changes)) return null;
    const id = this.supportOrderAdd(userId, { ...d, amount: g.amount, grant: undefined });
    this.supportOrderPaid(id);
    if (!g.badge) this.stmt('UPDATE support_orders SET badge_given_ms = ? WHERE id = ?').run(now, id);
    this.stmt('UPDATE support_grants SET order_id = ? WHERE id = ?').run(id, grantId);
    return id;
  }

  /** A sticker taken off the wall by staff (the money and the badge stay, as the offer says). */
  supportStickerRemove(id: string): boolean {
    return Number(this.stmt('UPDATE support_orders SET sticker_removed = 1 WHERE id = ? AND drawing IS NOT NULL AND sticker_removed = 0').run(id).changes) > 0;
  }

  // ── profiles ────────────────────────────────────────────────
  profile(userId: string): ProfileData {
    const r = this.stmt('SELECT data FROM profiles WHERE user_id = ?').get(userId) as { data: string } | undefined;
    return readProfile(r ? JSON.parse(r.data) : null);
  }

  saveProfile(userId: string, profile: ProfileData): void {
    this
      .stmt('INSERT INTO profiles(user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
      .run(userId, JSON.stringify(profile), now());
  }

  /** The Матия the player plays as now (else their latest one). */
  activeMatia(userId: string): CharacterData | null {
    const r = this
      .stmt(
        `SELECT m.data FROM matias m JOIN users u ON u.id = m.user_id WHERE m.user_id = ?
         ORDER BY (m.id = u.active_matia) DESC, m.modified_at DESC LIMIT 1`,
      )
      .get(userId) as { data: string } | undefined;
    if (!r) return null;
    const parsed = characterSchema.safeParse(JSON.parse(r.data));
    return parsed.success ? parsed.data : null;
  }

  // ── Матии ───────────────────────────────────────────────────
  listMatias(userId: string): StoredMatia[] {
    const rows = this.stmt('SELECT data, created_at, modified_at FROM matias WHERE user_id = ? ORDER BY modified_at DESC').all(userId) as {
      data: string;
      created_at: string;
      modified_at: string;
    }[];
    const out: StoredMatia[] = [];
    for (const r of rows) {
      const parsed = characterSchema.safeParse(JSON.parse(r.data));
      if (parsed.success) out.push({ character: parsed.data, createdAt: r.created_at, modifiedAt: r.modified_at });
    }
    return out;
  }

  /**
   * A few Матии of other players picked at random, only those `fit` lets through (the figures far off
   * in Lowerspace). Looks through a random few hundred at most.
   */
  randomMatias(excludeUserId: string, n: number, fit: (c: CharacterData) => boolean = () => true): CharacterData[] {
    const rows = this.stmt('SELECT data FROM matias WHERE user_id != ? ORDER BY RANDOM() LIMIT 300').all(excludeUserId) as { data: string }[];
    const out: CharacterData[] = [];
    for (const r of rows) {
      const parsed = characterSchema.safeParse(JSON.parse(r.data));
      if (parsed.success && fit(parsed.data)) out.push(parsed.data);
      if (out.length >= n) break;
    }
    return out;
  }

  countMatias(userId: string): number {
    return (this.stmt('SELECT COUNT(*) AS n FROM matias WHERE user_id = ?').get(userId) as { n: number }).n;
  }

  saveMatia(userId: string, character: CharacterData): void {
    const t = now();
    this
      .stmt(
        `INSERT INTO matias(user_id, id, name, data, created_at, modified_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, id) DO UPDATE SET name = excluded.name, data = excluded.data, modified_at = excluded.modified_at`,
      )
      .run(userId, character.id, character.name, JSON.stringify(character), t, t);
  }

  deleteMatia(userId: string, id: string): boolean {
    return Number(this.stmt('DELETE FROM matias WHERE user_id = ? AND id = ?').run(userId, id).changes) > 0;
  }

  // ── own temperaments («Мои темпераменты») ───────────────────
  /** The account's own temperaments, the last changed first; a row that no longer reads is skipped. */
  listTempers(userId: string): AnimationProfile[] {
    const rows = this.stmt('SELECT data FROM tempers WHERE user_id = ? ORDER BY modified_at DESC').all(userId) as { data: string }[];
    const out: AnimationProfile[] = [];
    for (const r of rows) {
      const parsed = animationProfileSchema.safeParse(JSON.parse(r.data));
      if (parsed.success) out.push(parsed.data);
    }
    return out;
  }

  hasTemper(userId: string, id: string): boolean {
    return !!this.stmt('SELECT 1 FROM tempers WHERE user_id = ? AND id = ?').get(userId, id);
  }

  countTempers(userId: string): number {
    return (this.stmt('SELECT COUNT(*) AS n FROM tempers WHERE user_id = ?').get(userId) as { n: number }).n;
  }

  saveTemper(userId: string, temper: AnimationProfile): void {
    this
      .stmt(
        `INSERT INTO tempers(user_id, id, data, modified_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data, modified_at = excluded.modified_at`,
      )
      .run(userId, temper.id, JSON.stringify(temper), now());
  }

  deleteTemper(userId: string, id: string): boolean {
    return Number(this.stmt('DELETE FROM tempers WHERE user_id = ? AND id = ?').run(userId, id).changes) > 0;
  }

  // ── subspaces ───────────────────────────────────────────────
  /** Taken by another subspace, by a player's login (one @name space) or reserved. */
  handleTaken(handle: string, exceptId: string | null = null): boolean {
    const r = this.stmt('SELECT id FROM subspaces WHERE handle = ?').get(handle) as { id: string } | undefined;
    if (r) return r.id !== exceptId;
    return RESERVED_NAMES.has(handle) || !!this.stmt('SELECT 1 FROM users WHERE username = ?').get(handle);
  }

  countOwned(userId: string): number {
    return (this.stmt('SELECT COUNT(*) AS n FROM subspaces WHERE owner_id = ?').get(userId) as { n: number }).n;
  }

  createSubspace(ownerId: string, handle: string, subspace: SubspaceData): SubspaceRow | null {
    const t = now();
    if (this.handleTaken(handle)) return null;
    try {
      this
        .stmt(
          `INSERT INTO subspaces(id, handle, owner_id, name, data, version, access, password, guestbook_enabled, object_count, created_at, modified_at)
           VALUES (?, ?, ?, ?, ?, 0, 'link', NULL, 1, ?, ?, ?)`,
        )
        .run(subspace.id, handle, ownerId, subspace.name, JSON.stringify(subspace), subspace.objects.length, t, t);
    } catch {
      return null;
    }
    return this.subspaceRow(subspace.id);
  }

  subspaceRow(id: string): SubspaceRow | null {
    const r = this.stmt(`SELECT ${SUBSPACE_COLUMNS} FROM subspaces s JOIN users u ON u.id = s.owner_id WHERE s.id = ?`).get(id) as SubspaceDbRow | undefined;
    return r ? toRow(r) : null;
  }

  /** By stable id or by @handle. */
  loadSubspace(idOrHandle: string): StoredSubspace | null {
    const key = idOrHandle.replace(/^@+/, '');
    const r = this
      .stmt(`SELECT ${SUBSPACE_COLUMNS}, s.data FROM subspaces s JOIN users u ON u.id = s.owner_id WHERE (s.id = ? OR s.handle = ?) AND ${OWNER_NOT_BANNED}`)
      .get(key, key.toLowerCase(), Date.now()) as SubspaceDbRow | undefined;
    if (!r?.data) return null;
    const raw: unknown = JSON.parse(r.data);
    const parsed = subspaceSchema.safeParse(raw);
    let subspace = parsed.success ? parsed.data : null;
    if (!parsed.success) {
      // A room is never lost to one bad number: it opens repaired, and its next save keeps the repair.
      const repaired = repairSubspace(raw);
      if (!repaired) {
        console.warn(`Subspace @${r.handle} (${r.id}) does not load: ${describeIssue(parsed.error)}`);
        return null;
      }
      console.warn(`Subspace @${r.handle} (${r.id}) repaired on load: ${repaired.fixes.join('; ')}`);
      subspace = repaired.subspace;
    }
    const members = this.stmt('SELECT user_id, username, kind FROM subspace_members WHERE subspace_id = ?').all(r.id) as {
      user_id: string;
      username: string;
      kind: MemberKind;
    }[];
    const list = (kind: MemberKind) => members.filter((m) => m.kind === kind).map((m) => ({ id: m.user_id, username: m.username }));
    return {
      ...toRow(r),
      subspace: subspace!,
      accessRecord: {
        ownerId: r.owner_id,
        access: r.access as AccessMode,
        passwordHash: r.password,
        openWhenAway: r.open_when_away !== 0,
        chatEnabled: r.chat_enabled !== 0,
        guestbookEnabled: r.guestbook_enabled !== 0,
        whitelist: list('whitelist'),
        editors: list('editor'),
        bans: list('ban'),
        crew: list('crew'),
        mutes: list('mute'),
        adult: (r.adult ?? 0) !== 0,
        adultByStaff: r.adult === 2,
      },
    };
  }

  saveWorld(id: string, subspace: Readonly<SubspaceData>, version: number): void {
    this
      .stmt('UPDATE subspaces SET data = ?, version = ?, object_count = ?, modified_at = ? WHERE id = ?')
      .run(JSON.stringify(subspace), version, subspace.objects.length, now(), id);
  }

  saveAccess(id: string, name: string, access: AccessRecord): void {
    this.tx(() => {
      this
        .stmt('UPDATE subspaces SET name = ?, access = ?, password = ?, open_when_away = ?, chat_enabled = ?, guestbook_enabled = ?, adult = ? WHERE id = ?')
        .run(name, access.access, access.passwordHash, access.openWhenAway ? 1 : 0, access.chatEnabled ? 1 : 0, access.guestbookEnabled ? 1 : 0, access.adult ? (access.adultByStaff ? 2 : 1) : 0, id);
      this.stmt('DELETE FROM subspace_members WHERE subspace_id = ?').run(id);
      const ins = this.stmt('INSERT OR REPLACE INTO subspace_members(subspace_id, user_id, username, kind) VALUES (?, ?, ?, ?)');
      for (const m of access.editors) ins.run(id, m.id, m.username, 'editor');
      for (const m of access.whitelist) ins.run(id, m.id, m.username, 'whitelist');
      for (const m of access.bans) ins.run(id, m.id, m.username, 'ban');
      for (const m of access.mutes) ins.run(id, m.id, m.username, 'mute');
      for (const m of access.crew) ins.run(id, m.id, m.username, 'crew');
    });
  }

  /** Atomically moves a subspace to a new @handle. False when another subspace has it. */
  renameHandle(id: string, handle: string): boolean {
    if (this.handleTaken(handle, id)) return false;
    try {
      return Number(this.stmt('UPDATE subspaces SET handle = ? WHERE id = ?').run(handle, id).changes) > 0;
    } catch {
      return false;
    }
  }

  deleteSubspace(id: string): void {
    this.tx(() => {
      this.stmt('DELETE FROM subspaces WHERE id = ?').run(id);
      this.stmt('DELETE FROM guestbook_entries WHERE book_id = ?').run(id);
      this.stmt('DELETE FROM player_vars WHERE subspace_id = ?').run(id);
      this.stmt('DELETE FROM player_names WHERE subspace_id = ?').run(id);
      // Achievements earned there stay with their players.
    });
  }

  listOwned(userId: string): SubspaceRow[] {
    return (
      this.stmt(`SELECT ${SUBSPACE_COLUMNS} FROM subspaces s JOIN users u ON u.id = s.owner_id WHERE s.owner_id = ? ORDER BY s.modified_at DESC`).all(userId) as unknown as SubspaceDbRow[]
    ).map(toRow);
  }

  /** Subspaces where the user is an editor or on the whitelist (and not banned). */
  listShared(userId: string): (SubspaceRow & { role: 'editor' | 'guest' })[] {
    const rows = this
      .stmt(
        `SELECT ${SUBSPACE_COLUMNS}, MAX(m.kind = 'editor') AS is_editor FROM subspaces s
         JOIN users u ON u.id = s.owner_id
         JOIN subspace_members m ON m.subspace_id = s.id AND m.user_id = ? AND m.kind IN ('editor', 'whitelist')
         WHERE NOT EXISTS (SELECT 1 FROM subspace_members b WHERE b.subspace_id = s.id AND b.user_id = ? AND b.kind = 'ban') AND ${OWNER_NOT_BANNED}
         GROUP BY s.id ORDER BY s.modified_at DESC`,
      )
      .all(userId, userId, Date.now()) as unknown as (SubspaceDbRow & { is_editor: number })[];
    return rows.map((r) => ({ ...toRow(r), role: r.is_editor ? 'editor' : 'guest' }));
  }

  /** Every public subspace; the caller orders them (who is online is only known in memory). */
  listPublic(): SubspaceRow[] {
    return (
      this
        .stmt(`SELECT ${SUBSPACE_COLUMNS} FROM subspaces s JOIN users u ON u.id = s.owner_id WHERE s.access = 'public' AND ${OWNER_NOT_BANNED}`)
        .all(Date.now()) as unknown as SubspaceDbRow[]
    ).map(toRow);
  }

  memberKinds(subspaceId: string, userId: string): MemberKind[] {
    return (this.stmt('SELECT kind FROM subspace_members WHERE subspace_id = ? AND user_id = ?').all(subspaceId, userId) as { kind: MemberKind }[]).map((r) => r.kind);
  }

  /** New accounts and accounts that played, over the last 7 days. */
  weekStats(nowMs = Date.now()): { newUsers: number; activeUsers: number } {
    const weekAgo = nowMs - WEEK_MS;
    return {
      newUsers: (this.stmt('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?').get(new Date(weekAgo).toISOString()) as { n: number }).n,
      activeUsers: (this.stmt('SELECT COUNT(DISTINCT user_id) AS n FROM play_sessions WHERE COALESCE(ended_ms, ?) > ?').get(nowMs, weekAgo) as { n: number }).n,
    };
  }

  stats(): { users: number; subspaces: number; matias: number; guestbook: number } {
    const n = (sql: string) => (this.stmt(sql).get() as { n: number }).n;
    return {
      users: n('SELECT COUNT(*) AS n FROM users'),
      subspaces: n('SELECT COUNT(*) AS n FROM subspaces'),
      matias: n('SELECT COUNT(*) AS n FROM matias'),
      guestbook: n('SELECT COUNT(*) AS n FROM guestbook_entries'),
    };
  }

  /**
   * A consistent copy of the whole database in one file (WAL included), taken while the server runs.
   * SQLite's online backup goes a few pages per step and yields to the event loop between steps, so
   * rooms keep running; VACUUM INTO (one blocking statement) only where node:sqlite lacks backup().
   */
  async snapshotTo(file: string): Promise<void> {
    if (typeof sqlite.backup === 'function') {
      await sqlite.backup(this.db, file, { rate: 128 });
      return;
    }
    this.db.prepare('VACUUM INTO ?').run(file);
  }

  // ── asset references (for the orphan asset GC) ──────────────
  /** Every subspace's stored world JSON, banned owners' included. */
  /** Every asset id in this account's rooms, Матии and profile: what its storage limit counts. */
  userAssetIds(userId: string): Set<string> {
    const rows = [
      ...(this.stmt("SELECT data || coalesce(cover, '') AS t FROM subspaces WHERE owner_id = ?").all(userId) as { t: string }[]),
      ...(this.stmt('SELECT data AS t FROM matias WHERE user_id = ?').all(userId) as { t: string }[]),
      ...(this.stmt('SELECT data AS t FROM profiles WHERE user_id = ?').all(userId) as { t: string }[]),
    ];
    return new Set(rows.flatMap((r) => r.t.match(/[0-9a-f]{64}/g) ?? []));
  }

  /** Every text cell that holds something like an asset id, in every table but logins and `meta` (for the migrations). */
  assetTextCells(): { table: string; column: string; rowid: number; text: string; subspaceId: string | null }[] {
    const out: { table: string; column: string; rowid: number; text: string; subspaceId: string | null }[] = [];
    const tables = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('meta', 'users', 'sessions')").all() as { name: string }[];
    for (const { name } of tables) {
      for (const row of this.db.prepare(`SELECT rowid AS _rowid, * FROM "${name}"`).all() as Record<string, unknown>[]) {
        for (const [column, text] of Object.entries(row)) {
          if (typeof text !== 'string' || !/[0-9a-f]{64}/.test(text)) continue;
          out.push({ table: name, column, rowid: Number(row._rowid), text, subspaceId: name === 'subspaces' ? String(row.id) : null });
        }
      }
    }
    return out;
  }

  /** The other half of assetTextCells: names come from sqlite_master, never from outside. */
  setTextCell(table: string, column: string, rowid: number, text: string): void {
    // A room's data changed under its version: a new one, so a copy kept in a browser is not taken for it.
    const bump = table === 'subspaces' && column === 'data' ? ', version = version + 1' : '';
    this.db.prepare(`UPDATE "${table}" SET "${column}" = ?${bump} WHERE rowid = ?`).run(text, rowid);
  }

  /** Replaces a room's stored JSON and nothing else: for the migrations, the room is not edited by anybody. */
  setSubspaceJson(id: string, data: string): void {
    // A new version: a copy of the room kept in a browser (src/network/roomCache.ts) is out of date now.
    this.stmt('UPDATE subspaces SET data = ?, version = version + 1 WHERE id = ?').run(data, id);
  }

  // ── the New Year 2027 gift event (server/ny2027.ts has the rules) ──
  ny2027Progress(userId: string): { home: number; room: number } {
    const r = this.stmt('SELECT home, room FROM event_ny2027 WHERE user_id = ?').get(userId) as { home: number; room: number } | undefined;
    return r ?? { home: 0, room: 0 };
  }

  setNy2027Progress(userId: string, p: { home: number; room: number }, nowMs: number): void {
    this.stmt('INSERT INTO event_ny2027(user_id, home, room, updated_ms) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET home = excluded.home, room = excluded.room, updated_ms = excluded.updated_ms').run(userId, p.home, p.room, nowMs);
  }

  // ── earned emotes (model/profiles EARNED_EMOTES) ──
  /** Asked by a room on every move that carries one: kept in memory, the table is the truth. */
  private readonly emoteCache = new Map<string, readonly string[]>();

  /** `fresh`: read the table again (sign-in, /api/me), so an emote given by hand in the database is seen. */
  earnedEmotes(userId: string, fresh = false): readonly string[] {
    let got = fresh ? undefined : this.emoteCache.get(userId);
    if (!got) {
      got = (this.stmt('SELECT emote FROM earned_emotes WHERE user_id = ? ORDER BY got_ms').all(userId) as { emote: string }[]).map((r) => r.emote);
      if (this.emoteCache.size > 5000) this.emoteCache.clear();
      this.emoteCache.set(userId, got);
    }
    return got;
  }

  /** Gives an emote for good; true when it is new. */
  grantEmote(userId: string, emote: string, source: string, nowMs = Date.now()): boolean {
    const r = this.stmt('INSERT OR IGNORE INTO earned_emotes(user_id, emote, source, got_ms) VALUES (?, ?, ?, ?)').run(userId, emote, source, nowMs);
    this.emoteCache.delete(userId);
    return Number(r.changes) > 0;
  }

  /** Wipes the event's progress (after it ends); the number of rows removed. */
  ny2027Clear(): number {
    return Number(this.stmt('DELETE FROM event_ny2027').run().changes);
  }

  /** The badge «2027» for the third gift caught in a subspace, when it was newly given (else null). */
  ny2027Badge(userId: string): BadgeView | null {
    let given: string | null = null;
    for (const d of this.badgeDefs()) {
      if (d.archived || d.data.rule.kind !== 'event' || d.data.rule.event !== 'ny2027') continue;
      if (this.grantBadge(userId, d.id, 'event', false)) given ??= d.id;
    }
    return given ? (this.badgeViews(userId).find((b) => b.id === given) ?? null) : null;
  }

  // ── the New Year 2027 group photo (server/groupPhoto.ts has the rules) ──
  /** Whether a player has a (not archived) badge of an event. */
  hasEventBadge(userId: string, event: BadgeEvent): boolean {
    return this.badgeDefs().some((d) => !d.archived && d.data.rule.kind === 'event' && d.data.rule.event === event && !!this.stmt('SELECT 1 FROM user_badges WHERE user_id = ? AND badge_id = ?').get(userId, d.id));
  }

  photoScene(): PhotoScene | null {
    const r = this.stmt('SELECT data, camera, taken_ms, backdrop FROM photo_scene WHERE id = 1').get() as { data: string; camera: string | null; taken_ms: number; backdrop: string | null } | undefined;
    if (!r) return null;
    const cam = r.camera ? photoCameraSchema.safeParse(JSON.parse(r.camera)) : null;
    const back = r.backdrop ? photoBackdropSchema.safeParse(JSON.parse(r.backdrop)) : null;
    return { subspace: JSON.parse(r.data) as SubspaceData, camera: cam?.success ? cam.data : null, takenMs: r.taken_ms, backdrop: back?.success ? back.data : null };
  }

  /** The editor's backdrop; false when it was drawn for another copy or camera than the one kept now. */
  setPhotoBackdrop(backdrop: PhotoBackdrop): boolean {
    const scene = this.photoScene();
    if (!scene?.camera || photoBackdropKey(scene) !== backdrop.key) return false;
    this.stmt('UPDATE photo_scene SET backdrop = ? WHERE id = 1').run(JSON.stringify(backdrop));
    this.bumpPhotoRev();
    return true;
  }

  /** Takes (or takes again) the copy of the room; the camera stays. */
  setPhotoScene(subspace: SubspaceData, takenMs: number): void {
    this.stmt('INSERT INTO photo_scene(id, data, camera, taken_ms) VALUES (1, ?, NULL, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, taken_ms = excluded.taken_ms').run(JSON.stringify(subspace), takenMs);
    this.bumpPhotoRev();
  }

  /** False when there is no copy of the room yet. */
  setPhotoCamera(camera: PhotoCamera): boolean {
    const ok = Number(this.stmt('UPDATE photo_scene SET camera = ? WHERE id = 1').run(JSON.stringify(camera)).changes) > 0;
    if (ok) this.bumpPhotoRev();
    return ok;
  }

  photoRev(): number {
    const r = this.stmt("SELECT value FROM meta WHERE key = 'photo_rev'").get() as { value: string } | undefined;
    return r ? Number(r.value) || 0 : 0;
  }

  private bumpPhotoRev(): void {
    this.stmt("INSERT INTO meta(key, value) VALUES ('photo_rev', '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)").run();
  }

  photoEntries(): PhotoEntry[] {
    const rows = this.stmt('SELECT u.username AS username, p.character AS character, p.x AS x, p.z AS z, p.facing AS facing, p.pose AS pose, p.version AS version, p.updated_ms AS updated_ms FROM photo_entries p JOIN users u ON u.id = p.user_id ORDER BY p.updated_ms').all() as {
      username: string;
      character: string;
      x: number;
      z: number;
      facing: number;
      pose: string;
      version: number;
      updated_ms: number;
    }[];
    const out: PhotoEntry[] = [];
    for (const r of rows) {
      const ch = characterSchema.safeParse(JSON.parse(r.character));
      if (!ch.success) continue;
      out.push({ username: r.username, character: ch.data as CharacterData, x: r.x, z: r.z, facing: r.facing < 0 ? -1 : 1, pose: photoPoseSchema.parse(JSON.parse(r.pose)), version: r.version, updatedMs: r.updated_ms });
    }
    return out;
  }

  /**
   * Puts or moves the player's one Матия on the photo, in one transaction: their row only (the
   * primary key is the player, so a second Матия cannot exist), at most GROUP_PHOTO_MAX rows, and
   * `baseVersion` must be the version they last saw (another tab of theirs may have saved since).
   * The same placement sent again answers with the same version, nothing written.
   */
  putPhotoEntry(userId: string, character: CharacterData, put: PhotoPut, nowMs: number): { kind: 'ok'; version: number } | { kind: 'conflict'; version: number } | { kind: 'full' } {
    return this.tx(() => {
      const had = this.stmt('SELECT character, x, z, facing, pose, version FROM photo_entries WHERE user_id = ?').get(userId) as
        | { character: string; x: number; z: number; facing: number; pose: string; version: number }
        | undefined;
      const json = JSON.stringify(character);
      if (had) {
        const prev = { characterId: (JSON.parse(had.character) as { id: string }).id, x: had.x, z: had.z, facing: (had.facing < 0 ? -1 : 1) as 1 | -1, pose: photoPoseSchema.parse(JSON.parse(had.pose)) };
        if (samePlacement(prev, { characterId: put.characterId, x: put.x, z: put.z, facing: put.facing, pose: put.pose }) && json === had.character) return { kind: 'ok' as const, version: had.version };
        if (put.baseVersion !== had.version) return { kind: 'conflict' as const, version: had.version };
        const version = had.version + 1;
        this.stmt('UPDATE photo_entries SET character = ?, x = ?, z = ?, facing = ?, pose = ?, version = ?, updated_ms = ? WHERE user_id = ?').run(json, put.x, put.z, put.facing, JSON.stringify(put.pose), version, nowMs, userId);
        this.bumpPhotoRev();
        return { kind: 'ok' as const, version };
      }
      if (put.baseVersion !== null && put.baseVersion !== 0) return { kind: 'conflict' as const, version: 0 };
      const n = (this.stmt('SELECT COUNT(*) AS n FROM photo_entries').get() as { n: number }).n;
      if (n >= GROUP_PHOTO_MAX) return { kind: 'full' as const };
      this.stmt('INSERT INTO photo_entries(user_id, character, x, z, facing, pose, version, updated_ms) VALUES (?, ?, ?, ?, ?, ?, 1, ?)').run(userId, json, put.x, put.z, put.facing, JSON.stringify(put.pose), nowMs);
      this.bumpPhotoRev();
      return { kind: 'ok' as const, version: 1 };
    });
  }

  /** Takes the player's Матия off the photo; false when she was not on it. */
  deletePhotoEntry(userId: string): boolean {
    const gone = Number(this.stmt('DELETE FROM photo_entries WHERE user_id = ?').run(userId).changes) > 0;
    if (gone) this.bumpPhotoRev();
    return gone;
  }

  photoFinal(): { scene: PhotoScene | null; entries: PhotoEntry[]; frozenMs: number; image: string | null } | null {
    const r = this.stmt('SELECT scene, entries, frozen_ms, image FROM photo_final WHERE id = 1').get() as { scene: string; entries: string; frozen_ms: number; image: string | null } | undefined;
    return r ? { scene: JSON.parse(r.scene) as PhotoScene | null, entries: JSON.parse(r.entries) as PhotoEntry[], frozenMs: r.frozen_ms, image: r.image } : null;
  }

  /** Freezes the photo once: the scene and every entry as they are now. True when this call froze it. */
  freezePhoto(nowMs: number): boolean {
    return this.tx(() => {
      if (this.stmt('SELECT 1 FROM photo_final WHERE id = 1').get()) return false;
      this.stmt('INSERT INTO photo_final(id, scene, entries, frozen_ms, image) VALUES (1, ?, ?, ?, NULL)').run(JSON.stringify(this.photoScene()), JSON.stringify(this.photoEntries()), nowMs);
      this.bumpPhotoRev();
      return true;
    });
  }

  /** The final picture drawn by the admin's browser; false before the freeze. */
  setPhotoFinalImage(assetId: string): boolean {
    const ok = Number(this.stmt('UPDATE photo_final SET image = ? WHERE id = 1').run(assetId).changes) > 0;
    if (ok) this.bumpPhotoRev();
    return ok;
  }

  /** Raw JSON of everything the photo keeps (the room copies, the Матии) and its picture, for the asset GC. */
  groupPhotoRows(): { subspaces: string[]; characters: string[]; images: string[] } {
    const subspaces: string[] = [];
    const characters: string[] = [];
    const images: string[] = [];
    const scene = this.stmt('SELECT data, backdrop FROM photo_scene WHERE id = 1').get() as { data: string; backdrop: string | null } | undefined;
    if (scene) subspaces.push(scene.data);
    if (scene?.backdrop) images.push((JSON.parse(scene.backdrop) as PhotoBackdrop).image);
    for (const r of this.stmt('SELECT character FROM photo_entries').all() as { character: string }[]) characters.push(r.character);
    const fin = this.stmt('SELECT scene, entries, image FROM photo_final WHERE id = 1').get() as { scene: string; entries: string; image: string | null } | undefined;
    if (fin) {
      const sc = JSON.parse(fin.scene) as PhotoScene | null;
      if (sc) subspaces.push(JSON.stringify(sc.subspace));
      if (sc?.backdrop) images.push(sc.backdrop.image);
      for (const e of JSON.parse(fin.entries) as PhotoEntry[]) characters.push(JSON.stringify(e.character));
      if (fin.image) images.push(fin.image);
    }
    return { subspaces, characters, images };
  }

  subspaceDataRows(): { id: string; data: string }[] {
    return this.stmt('SELECT id, data FROM subspaces').all() as { id: string; data: string }[];
  }

  /** Every Матия's stored JSON. */
  matiaDataRows(): { userId: string; id: string; data: string }[] {
    return (this.stmt('SELECT user_id, id, data FROM matias').all() as { user_id: string; id: string; data: string }[]).map((r) => ({ userId: r.user_id, id: r.id, data: r.data }));
  }

  /** Sets or removes a subspace's cover picture. */
  setCover(id: string, asset: string | null): void {
    this.stmt('UPDATE subspaces SET cover = ? WHERE id = ?').run(asset, id);
  }

  coverAssetIds(): string[] {
    return (this.stmt('SELECT cover FROM subspaces WHERE cover IS NOT NULL').all() as { cover: string }[]).map((r) => r.cover);
  }

  /** Whether a user may change a subspace's cover or show it off: its owner or a co-editor. */
  canShowcase(userId: string, subspaceId: string): boolean {
    return !!this.stmt(
      `SELECT 1 FROM subspaces s WHERE s.id = ? AND (s.owner_id = ? OR EXISTS (SELECT 1 FROM subspace_members m WHERE m.subspace_id = s.id AND m.user_id = ? AND m.kind = 'editor'))`,
    ).get(subspaceId, userId, userId);
  }

  /**
   * The showcased subspaces a viewer may see: gone ones, those of a banned owner and closed ones
   * (private, or a whitelist the viewer isn't on) are left out — unless the viewer owns, co-edits
   * or is on the list of it.
   */
  showcaseRows(ids: readonly string[], viewerId: string, viewerAdult = false): SubspaceRow[] {
    const out: SubspaceRow[] = [];
    for (const id of ids) {
      const r = this.stmt(`SELECT ${SUBSPACE_COLUMNS} FROM subspaces s JOIN users u ON u.id = s.owner_id WHERE s.id = ? AND ${OWNER_NOT_BANNED}`).get(id, Date.now()) as SubspaceDbRow | undefined;
      if (!r) continue;
      const row = toRow(r);
      // An 18+ subspace is shown only to those who are (and to its owner).
      if (row.adult && !viewerAdult && row.ownerId !== viewerId) continue;
      if (row.access === 'private' || row.access === 'whitelist') {
        const member = this.stmt(`SELECT 1 FROM subspace_members WHERE subspace_id = ? AND user_id = ? AND kind IN ('editor', 'whitelist')`).get(id, viewerId);
        if (row.ownerId !== viewerId && !member) continue;
      }
      out.push(row);
    }
    return out;
  }

  /** Pictures that profiles show (avatar, frame, background…). */
  profileAssetIds(): string[] {
    const rows = this.stmt('SELECT data FROM profiles').all() as { data: string }[];
    return rows.flatMap((r) => profileAssetIds(readProfile(JSON.parse(r.data))));
  }

  /** Portraits and drawings in every guestbook (the main page's and every subspace's). */
  guestbookAssetIds(): string[] {
    const rows = this.stmt('SELECT portrait, drawing FROM guestbook_entries WHERE portrait IS NOT NULL OR drawing IS NOT NULL').all() as {
      portrait: string | null;
      drawing: string | null;
    }[];
    return rows.flatMap((r) => [r.portrait, r.drawing].filter((a): a is string => !!a));
  }

  getMeta(key: string): string | null {
    return (this.stmt('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
  }

  setMeta(key: string, value: string): void {
    this.stmt('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)').run(key, value);
  }
}
