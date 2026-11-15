import type { PlayerRole } from './player';

/**
 * Who may enter a subspace:
 * - `public`: anyone, and it is listed in the catalogue;
 * - `link`: anyone who knows its @id (not listed);
 * - `whitelist`: only the people on the list (plus editors and the owner);
 * - `private`: only the owner and editors.
 */
export type AccessMode = 'public' | 'link' | 'whitelist' | 'private';

/** A person as a subspace remembers them: account id (or P2P player id) and a display name. */
export interface RoomMember {
  id: string;
  username: string;
  /** Server staff (admin / moderator): vouched for by the server, never taken from a client. */
  staff?: boolean;
  /** Which staff: shown as a small sign in the Tab list. */
  rank?: 'admin' | 'moderator';
  /** The account says it is 18 or older (its own word, kept by the server): 18+ subspaces let only such in. */
  adult?: boolean;
}

/** Public identity of a room: stable id plus the @handle people type. */
export interface RoomInfo {
  id: string;
  handle: string;
  name: string;
}

/** Everything the owner can change about who gets in and who may edit. Sent to the owner only. */
export interface RoomSettings {
  handle: string;
  name: string;
  access: AccessMode;
  hasPassword: boolean;
  /** Guests may come in while the owner is away ("постоянная гостеприимность"). */
  openWhenAway: boolean;
  chatEnabled: boolean;
  guestbookEnabled: boolean;
  whitelist: RoomMember[];
  editors: RoomMember[];
  bans: RoomMember[];
  /** People who may not write in this subspace's chat. */
  mutes: RoomMember[];
  /** The subspace's staff, for rules ("игрок - сотрудник"). */
  crew: RoomMember[];
  /** 18+: only accounts that said they are 18 or older get in, and nobody else sees it in the lists. */
  adult: boolean;
  /** The staff marked it 18+: the owner cannot take the mark off. */
  adultByStaff: boolean;
}

/** A change to settings. `password: null` removes the password; lists hold usernames (or ids). */
export interface SettingsPatch {
  name?: string;
  handle?: string;
  access?: AccessMode;
  password?: string | null;
  whitelist?: string[];
  editors?: string[];
  crew?: string[];
  openWhenAway?: boolean;
  chatEnabled?: boolean;
  guestbookEnabled?: boolean;
  /** Marks the subspace 18+ or takes the mark off. */
  adult?: boolean;
}

export type ModerationAction = 'kick' | 'ban' | 'unban' | 'makeEditor' | 'removeEditor' | 'mute' | 'unmute';

/**
 * Why someone was shown out: by the owner, banned here, the rules changed, the account itself was
 * banned, or the same account came into this room from another tab or device.
 */
/** `lowerspace`: the stay in Lowerspace is over (no notice: the picture cracked and that is all). */
export type KickReason = 'kick' | 'ban' | 'access' | 'account' | 'elsewhere' | 'staff' | 'lowerspace';

export interface ChatMessage {
  id: string;
  from: { id: string; name: string; username: string };
  text: string;
  /** ms since epoch, authority clock. */
  at: number;
}

/** One entry of a guestbook (a subspace's, or the one on Anti-void's main page). */
export interface GuestbookEntry {
  id: string;
  authorId: string;
  username: string;
  /** The Матия name the guest had when writing. */
  matiaName: string;
  text: string;
  /** PNG snapshot of the guest's Матия (asset id). */
  portrait: string | null;
  /** A small drawing (asset id). */
  drawing: string | null;
  /** @handle of the guest's own subspace — "come visit back". */
  link: string | null;
  createdAt: string;
}

export interface GuestbookDraft {
  text: string;
  portrait: string | null;
  drawing: string | null;
  link: string | null;
}

export type MusicControl =
  | { kind: 'play'; trackId: string | null }
  | { kind: 'pause' }
  | { kind: 'next' }
  | { kind: 'prev' }
  /** A listener's track finished; the first report advances the room to the next one. */
  | { kind: 'ended'; trackId: string };

export type { PlayerRole };
