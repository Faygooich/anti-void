import type { UploadRefusal } from '../network/protocol';
import type { StaffPerm } from '../model/staffPerms';
import type { SubspaceSort } from '../model/ranking';
import type { RoomSchemeAnswer } from '../model/roomScheme';
import type { NetworkSession } from '../network/RoomManager';
import type { AnimationProfile, CharacterData } from '../types/character';
import type { PlayerRole } from '../types/player';
import type { AccessMode } from '../types/room';
import type { SubspaceData } from '../types/subspace';

/** A subspace as listed on the "worlds" screen. */
export interface SubspaceSummary {
  id: string;
  handle: string;
  name: string;
  /** Owner's @username (server) — empty for your own P2P subspaces. */
  owner: string;
  access: AccessMode;
  hasPassword: boolean;
  objectCount: number;
  /** Different guests (not the owner) who left a drawing in the guestbook — there are no likes, this is its worth. */
  drawings: number;
  /** Different accounts (not the owner) that have ever been inside. */
  visits: number;
  modifiedAt: string;
  /** People inside right now (server only; 0 when unknown). */
  online: number;
  /** Guests may enter while the owner is away ("постоянная гостеприимность"). */
  openWhenAway: boolean;
  ownerOnline: boolean;
  role: PlayerRole;
  /** Its cover picture (an asset; server only). */
  cover?: string | null;
  /** Bytes a player downloads on entering (server only; null/absent while unknown). */
  weight?: number | null;
  /** 18+: listed only for those who said they are 18, for the staff and for its owner (server only). */
  adult?: boolean;
}

/** What an @name is: a player, or a subspace with its card (null: closed, and not to you). */
export type ResolvedName = { kind: 'user'; username: string } | { kind: 'room'; id: string; handle: string; room: SubspaceSummary | null };

export interface SubspaceLists {
  mine: SubspaceSummary[];
  shared: SubspaceSummary[];
  public: SubspaceSummary[];
}

export interface Account {
  id: string;
  /** Empty in the GitHub Pages build — there are no accounts there. */
  username: string;
  /** Server staff: `admin` (from the ADMINS list) or an appointed `moderator`. */
  role: 'user' | 'moderator' | 'admin';
  /** What this staff member may do (the admin: everything). Missing for players. */
  perms?: readonly StaffPerm[];
  /** «Мне есть 14» or «мне есть 18», the player's own word; null until they have said (server only). */
  age?: 14 | 18 | null;
  /** Telegram / Google tied to the account for signing in (server only). */
  logins?: LoginProvider[];
  /** The edition of «Правила» + «Согласие» the account accepted (server only; model/consent.ts). */
  consent?: number;
}

/** Outside ways to sign in, tied in «Аккаунт». */
export type LoginProvider = 'telegram' | 'google';

export type BackendErrorCode =
  | 'storageFull'
  | 'fileTooBig'
  | 'uploadLimit'
  | 'unreachable'
  | 'unauthorized'
  | 'consentNeeded'
  | 'handleTaken'
  | 'badHandle'
  | 'tooManySubspaces'
  | 'tooManyMatias'
  | 'roomNotFound'
  | 'forbidden'
  | 'sanctioned'
  | 'server';

export class BackendError extends Error {
  /** For `sanctioned`: what the staff has shut, why and until when. */
  info: { kind: string; reason: string; until: number } | null = null;
  /** For `storageFull` and `fileTooBig`: the numbers for the message. */
  refusal: UploadRefusal | null = null;
  constructor(readonly code: BackendErrorCode) {
    super(code);
  }
}

/**
 * Where Матии and subspaces live and how rooms are entered. Two implementations share one UI:
 * - ServerBackend: accounts, a database and rooms on an Anti-void server;
 * - LocalBackend (GitHub Pages build): everything in this browser, rooms hosted from the tab
 *   and reached by @id over WebRTC.
 */
export interface Backend {
  readonly kind: 'server' | 'local';
  readonly account: Account;

  listMatias(): Promise<CharacterData[]>;
  saveMatia(character: CharacterData): Promise<void>;
  deleteMatia(id: string): Promise<void>;
  activeMatiaId(): Promise<string | null>;
  setActiveMatia(id: string | null): Promise<void>;

  /** «Мои темпераменты»: the account's own temperaments (TEMPER_LIBRARY_MAX at most), the last changed first. */
  listTempers(): Promise<AnimationProfile[]>;
  saveTemper(temper: AnimationProfile): Promise<void>;
  deleteTemper(id: string): Promise<void>;

  /** What entering this subspace (id or @handle) downloads, in bytes; null when unknown or not for this player to see. */
  roomWeight(target: string): Promise<number | null>;

  /** Each list in the given order (the public one is the best of them by that order). */
  listSubspaces(sort: SubspaceSort): Promise<SubspaceLists>;
  isHandleFree(handle: string): Promise<boolean>;
  /** A new, permanent subspace. `data` imports a world from a .subspace file. */
  createSubspace(name: string, handle: string, data: SubspaceData | null): Promise<SubspaceSummary>;
  deleteSubspace(id: string): Promise<void>;
  /** The current world, for export to a file. */
  subspaceData(id: string): Promise<SubspaceData>;
  /** A light scheme of the subspace at @handle (no pictures); 'closed' when it is not open to this player, null when there is none. */
  roomScheme(handle: string): Promise<RoomSchemeAnswer>;

  /** Enter a subspace by stable id or @handle. Rejects with a RoomJoinError. */
  enter(target: string, character: CharacterData, password: string | null): Promise<NetworkSession>;
  logout(): Promise<void>;
}
