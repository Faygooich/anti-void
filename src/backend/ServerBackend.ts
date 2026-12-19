import { ownNick, setEarnedEmotes } from '../app/earnedEmotes';
import { CONSENT_VERSION } from '../model/consent';
import { ownsKolpak } from '../app/kolpak';
import { learnFromHttp, learnServerShift } from '../app/serverClock';
import type { UploadRefusal } from '../network/protocol';
import type { BadgeData, BadgeDef, BadgeView, RoleSign } from '../model/badges';
import type { LadderStep, PunishmentMark } from '../model/ladder';
import type { ActiveSanction, ResetKind, SanctionKind, StaffNotice } from '../model/sanctions';
import type { StaffPerm } from '../model/staffPerms';
import type { ActivityReport, RoomsReport, SocialReport, SociologyPeriod, TopsReport } from '../model/sociology';
import type { Notice, NoticeAdminView, NoticePost } from '../model/notices';
import { characterAssetIds } from '../model/character';
import type { SubspaceSort } from '../model/ranking';
import type { RoomScheme, RoomSchemeAnswer } from '../model/roomScheme';
import { animationProfileSchema, characterSchema, subspaceSchema } from '../model/schemas';
import { subspaceAssetIds } from '../model/subspace';
import { joinOverLink, RoomJoinError, type NetworkSession } from '../network/RoomManager';
import { connectServer } from '../network/server/ServerConnection';
import { roomCache } from '../network/roomCache';
import type { AssetStore } from '../storage/AssetStore';
import type { AnimationProfile, CharacterData } from '../types/character';
import type { GuestbookDraft, GuestbookEntry } from '../types/room';
import type { Sticker, StickerChanges, StickerDraft } from '../model/stickers';
import type { SupportGrant, SupportOrderDraft, SupportOrderView, SupportWallSticker } from '../model/support';
import type { SubspaceData } from '../types/subspace';
import type { ReportCounts, ReportDraft, ReportGroup, ReportItem } from '../model/reports';
import { BackendError, type Account, type Backend, type BackendErrorCode, type LoginProvider, type ResolvedName, type SubspaceLists, type SubspaceSummary } from './types';
import { profileAssetIds, profileSchema, type ProfileData, type ProfileView, type UserLook } from '../model/profile';
import { pushForget } from '../notices/push';
import type { PhotoCamera, PhotoLight, PhotoPut, PhotoState } from '../model/groupPhoto';
import { sha256Hex } from '../utils/hash';

export interface ServerUser {
  id: string;
  username: string;
  activeMatiaId: string | null;
  role: Account['role'];
  perms?: StaffPerm[];
  /** Emotes the account has earned (model/profiles EARNED_EMOTES). */
  emotes?: string[];
  /** It wears the New Year колпак (model/kolpak.ts). */
  kolpak?: boolean;
  age?: 14 | 18 | null;
  /** The edition of «Правила» + «Согласие» the account accepted (model/consent.ts); 0 = none yet. */
  consent?: number;
  logins?: LoginProvider[];
}

export interface BanInfo {
  reason: string;
  /** ms since epoch, or null = permanent. */
  until: number | null;
}

export type AuthErrorCode =
  | 'appealUsed'
  | 'badUsername'
  | 'weakPassword'
  | 'hintHoldsPassword'
  | 'usernameTaken'
  | 'badLogin'
  | 'notLinked'
  | 'loginFailed'
  | 'loginTaken'
  | 'badPassword'
  | 'tooMany'
  | 'tooFast'
  | 'registrationClosed'
  | 'consentNeeded'
  | 'accountBanned'
  | 'invalid'
  | 'forbidden'
  | 'notFound'
  | 'unreachable'
  | 'server';

export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    /** For `accountBanned`: why and until when. */
    readonly ban: BanInfo | null = null,
  ) {
    super(code);
  }
}

/** A moderator in the admin's staff list, with what they may do. */
export interface AdminModerator {
  id: string;
  username: string;
  perms: StaffPerm[];
}

/** A line of the staff's action log. */
export interface AuditItem {
  id: number;
  at: number;
  staffName: string;
  action: string;
  target: string;
  detail: string;
  undoable: boolean;
  undoneAt: number | null;
}

/** A row of the admin's player list. */
export interface AdminUser {
  id: string;
  username: string;
  role: Account['role'];
  createdAt: string;
  ban: BanInfo | null;
  subspaces: number;
  /** When the account was last inside a subspace (ms), null if never since the history began. */
  lastPlayedAt: number | null;
  /** When the account last had the site open on screen (ms), null if never since that was recorded. */
  lastSiteAt: number | null;
  /** Time inside subspaces over the last 7 days, ms. */
  weekMs: number;
  /** Subspaces the account is inside right now. */
  playingIn: AdminPlace[];
  /** Has the site open on screen now but is in no subspace («На сайте»). */
  onSite: boolean;
  /** What the staff has shut for this player right now. */
  sanctions: ActiveSanction[];
}

/** A subspace in the admin's play info: hidden from moderators when private or behind a password. */
export interface AdminPlace {
  id: string | null;
  handle: string | null;
  name: string | null;
  hidden: boolean;
  deleted: boolean;
  /** Down in Lowerspace (not a subspace, not a link). */
  lower?: boolean;
}

/** A subspace in the admin's list: who is inside (null when hidden from a moderator). */
export interface AdminSubspace extends SubspaceSummary {
  players: string[] | null;
}

/** The numbers on top of the admin screen. */
export interface AdminStats {
  users: number;
  subspaces: number;
  playersOnline: number;
  /** On the site with the tab on screen but in no subspace. */
  siteOnline: number;
  liveRooms: number;
  newUsers: number;
  activeUsers: number;
  /** Notes and complaints still waiting for the staff. */
  reports: ReportCounts;
}

/** One stay of a player in a subspace. */
export interface AdminPlay {
  place: AdminPlace;
  startedAt: number;
  /** null while it goes on. */
  endedAt: number | null;
}

async function call<T>(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: T & { error?: string } }> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new BackendError('unreachable');
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, status: res.status, body };
}

/** Registration and login: returns a session token and the account. */
/** `consent`: the registration form's «Правила» + «Согласие» were both ticked (sent as their edition). */
export async function authenticate(
  serverUrl: string,
  mode: 'login' | 'register',
  username: string,
  password: string,
  age?: 14 | 18,
  consent = false,
): Promise<{ token: string; user: ServerUser; restored?: boolean }> {
  let r;
  try {
    r = await call<{ token: string; user: ServerUser; restored?: boolean }>(`${serverUrl}/api/auth/${mode}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, ...(mode === 'register' && age ? { age } : {}), ...(mode === 'register' && consent ? { consent: CONSENT_VERSION } : {}) }),
    });
  } catch {
    throw new AuthError('unreachable');
  }
  if (!r.ok) throw authError(r.body);
  return r.body;
}

/** Which outside sign-ins the server has keys for: Telegram's bot number, Google on or off. */
export interface LoginOptions {
  telegram: number | null;
  google: boolean;
}

export async function fetchLoginOptions(serverUrl: string): Promise<LoginOptions> {
  const r = await call<{ logins?: LoginOptions }>(`${serverUrl}/api/info`).catch(() => null);
  return r?.ok && r.body.logins ? r.body.logins : { telegram: null, google: false };
}

/** A sign-in that is not a name and password: Telegram's signed data, or the one-time code from Google's return. */
export async function authenticateOutside(serverUrl: string, how: { telegram: Record<string, string | number> } | { code: string }): Promise<{ token: string; user: ServerUser; restored?: boolean }> {
  let r;
  try {
    r = await call<{ token: string; user: ServerUser; restored?: boolean }>(`${serverUrl}/api/auth/${'code' in how ? 'exchange' : 'telegram'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('code' in how ? { code: how.code } : { data: how.telegram }),
    });
  } catch {
    throw new AuthError('unreachable');
  }
  if (!r.ok) throw authError(r.body);
  return r.body;
}

/** Where to send the player for «Войти через Google». */
export async function googleLoginUrl(serverUrl: string): Promise<string> {
  const r = await call<{ url: string }>(`${serverUrl}/api/auth/google/start`, { method: 'POST' }).catch(() => {
    throw new AuthError('unreachable');
  });
  if (!r.ok) throw authError(r.body);
  return r.body.url;
}

function authError(body: { error?: string; reason?: unknown; until?: unknown }): AuthError {
  const ban = body.error === 'accountBanned' ? { reason: String(body.reason ?? ''), until: typeof body.until === 'number' ? body.until : null } : null;
  return new AuthError((body.error as AuthErrorCode | undefined) ?? 'server', ban);
}

/** A banned player's one appeal: it goes to «Поддержка» marked as an appeal of the ban. */
export async function sendAppeal(serverUrl: string, username: string, password: string, text: string): Promise<AuthErrorCode | null> {
  try {
    const r = await call(`${serverUrl}/api/auth/appeal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, text }),
    });
    return r.ok ? null : authError(r.body).code;
  } catch {
    return 'unreachable';
  }
}

/** The password hint a player left, for the login screen; null when there is none (or no such player). */
export async function fetchPasswordHint(serverUrl: string, username: string): Promise<string | null> {
  const r = await call<{ hint: string | null }>(`${serverUrl}/api/auth/hint?username=${encodeURIComponent(username)}`).catch(() => null);
  return r?.ok ? r.body.hint : null;
}

/** The guestbook on the main page can be read without an account. */
export async function fetchHomeGuestbook(serverUrl: string, limit: number): Promise<GuestbookEntry[]> {
  const r = await call<{ entries: GuestbookEntry[] }>(`${serverUrl}/api/guestbook?limit=${limit}`);
  return r.ok ? r.body.entries : [];
}

/** The support wall without an account (a visitor at anti-void.ru/support, ЮKassa's moderator); null when it does not come. */
export async function fetchSupportWall(serverUrl: string): Promise<{ stickers: SupportWallSticker[]; payments: 'live' | 'demo' | 'off' } | null> {
  const r = await call<{ stickers: SupportWallSticker[]; payments: 'live' | 'demo' | 'off' }>(`${serverUrl}/api/support/wall`);
  return r.ok ? r.body : null;
}

/** How these players (by account id) look next to their guestbook entries; an unknown id is simply missing. */
export async function fetchLooks(serverUrl: string, ids: string[]): Promise<Record<string, UserLook>> {
  const r = await call<{ looks: Record<string, UserLook> }>(`${serverUrl}/api/looks?ids=${ids.map(encodeURIComponent).join(',')}`);
  return r.ok ? r.body.looks : {};
}

/** The account behind a stored token, or null when it expired / was revoked. */
export async function fetchMe(serverUrl: string, token: string): Promise<ServerUser | null> {
  const r = await call<{ user: ServerUser }>(`${serverUrl}/api/me`, { headers: { Authorization: `Bearer ${token}` } });
  return r.ok ? r.body.user : null;
}

/**
 * Everything lives on an Anti-void server: the account's Матии, its subspaces (with permanent
 * @ids) and the running rooms. Assets are uploaded once, content-addressed, and downloaded on
 * demand by any device the player logs in from.
 */
/** The New Year 2027 gifts as the server sees them for this player (server/ny2027.ts GiftStateView). */
export interface GiftsView {
  open: boolean;
  homeLeft: (1 | 2 | 3)[];
  waiting: (1 | 2 | 3)[];
  roomCaught: number;
}

export class ServerBackend implements Backend {
  readonly kind = 'server';
  readonly account: Account;
  private activeId: string | null;

  constructor(
    readonly url: string,
    private readonly token: string,
    user: ServerUser,
    private readonly assets: AssetStore,
  ) {
    this.account = { id: user.id, username: user.username, role: user.role ?? 'user', ...(user.perms ? { perms: user.perms } : {}), age: user.age ?? null, logins: user.logins ?? [], consent: user.consent ?? 0 };
    this.activeId = user.activeMatiaId;
    setEarnedEmotes(user.emotes);
    ownsKolpak.set(user.kolpak === true);
    ownNick.set(user.username);
    assets.remote = async (id) => {
      const res = await fetch(`${url}/api/assets/${id}`).catch(() => null);
      if (!res?.ok) return null;
      return { mime: res.headers.get('Content-Type') ?? 'application/octet-stream', bytes: new Uint8Array(await res.arrayBuffer()) };
    };
    // The local cache only drops what the server can hand back later.
    assets.remoteHas = async (id) => (await fetch(`${url}/api/assets/${id}`, { method: 'HEAD' }).catch(() => null))?.ok ?? false;
  }

  private async api<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.token}` };
    if (init.body && typeof init.body === 'string') headers['Content-Type'] = 'application/json';
    const r = await call<T>(`${this.url}/api${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } });
    if (!r.ok) {
      const err = new BackendError(errorCode(r.status, r.body.error));
      const b = r.body as { kind?: unknown; reason?: unknown; until?: unknown };
      if (err.code === 'storageFull' || err.code === 'fileTooBig' || err.code === 'uploadLimit') err.refusal = r.body as unknown as UploadRefusal;
      if (err.code === 'sanctioned') err.info = { kind: String(b.kind ?? ''), reason: String(b.reason ?? ''), until: Number(b.until ?? 0) };
      throw err;
    }
    return r.body;
  }

  /** Uploads the assets the server doesn't have yet. */
  private async upload(ids: readonly string[]): Promise<void> {
    for (const id of new Set(ids)) {
      const head = await fetch(`${this.url}/api/assets/${id}`, { method: 'HEAD' }).catch(() => null);
      if (head?.ok) continue;
      const blob = await this.assets.getBlob(id);
      const meta = await this.assets.getMeta(id);
      if (!blob || !meta) continue;
      await this.api(`/assets/${id}`, { method: 'PUT', body: blob, headers: { 'Content-Type': meta.mime } });
    }
  }

  async listMatias(): Promise<CharacterData[]> {
    const { matias } = await this.api<{ matias: { character: unknown }[] }>('/matias');
    const list = matias.flatMap((m) => {
      const p = characterSchema.safeParse(m.character);
      return p.success ? [p.data] : [];
    });
    await this.assets.ensure(list.flatMap(characterAssetIds));
    return list;
  }

  async saveMatia(character: CharacterData): Promise<void> {
    await this.upload(characterAssetIds(character));
    await this.api(`/matias/${encodeURIComponent(character.id)}`, { method: 'PUT', body: JSON.stringify({ character }) });
  }

  async listTempers(): Promise<AnimationProfile[]> {
    const { tempers } = await this.api<{ tempers: unknown[] }>('/tempers');
    return tempers.flatMap((r) => {
      const p = animationProfileSchema.safeParse(r);
      return p.success ? [p.data] : [];
    });
  }

  async saveTemper(temper: AnimationProfile): Promise<void> {
    await this.api(`/tempers/${encodeURIComponent(temper.id)}`, { method: 'PUT', body: JSON.stringify({ temper }) });
  }

  async deleteTemper(id: string): Promise<void> {
    await this.api(`/tempers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async deleteMatia(id: string): Promise<void> {
    await this.api(`/matias/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (this.activeId === id) this.activeId = null;
  }

  async activeMatiaId(): Promise<string | null> {
    return this.activeId;
  }

  async setActiveMatia(id: string | null): Promise<void> {
    this.activeId = id;
    await this.api('/me', { method: 'PUT', body: JSON.stringify({ activeMatiaId: id }) });
  }

  listSubspaces(sort: SubspaceSort): Promise<SubspaceLists> {
    return this.api<SubspaceLists>(`/subspaces?sort=${sort}`);
  }

  async isHandleFree(handle: string): Promise<boolean> {
    const r = await this.api<{ available: boolean }>(`/subspaces/check?handle=${encodeURIComponent(handle)}`);
    return r.available;
  }

  async createSubspace(name: string, handle: string, data: SubspaceData | null): Promise<SubspaceSummary> {
    if (data) await this.upload(subspaceAssetIds(data));
    const r = await this.api<{ subspace: SubspaceSummary }>('/subspaces', { method: 'POST', body: JSON.stringify({ name, handle, subspace: data }) });
    return r.subspace;
  }

  async deleteSubspace(id: string): Promise<void> {
    await this.api(`/subspaces/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  async subspaceData(id: string): Promise<SubspaceData> {
    const r = await this.api<{ subspace: unknown }>(`/subspaces/${encodeURIComponent(id)}/data`);
    const parsed = subspaceSchema.safeParse(r.subspace);
    if (!parsed.success) throw new BackendError('server');
    await this.assets.ensure(subspaceAssetIds(parsed.data));
    return parsed.data;
  }

  async roomScheme(handle: string): Promise<RoomSchemeAnswer> {
    const r = await this.api<{ scheme: RoomScheme | null; closed?: boolean }>(`/subspaces/scheme?h=${encodeURIComponent(handle)}`);
    return r.scheme ?? (r.closed ? 'closed' : null);
  }

  async roomWeight(target: string): Promise<number | null> {
    const r = await this.api<{ bytes: number | null }>(`/subspaces/weight?h=${encodeURIComponent(target)}`);
    return r.bytes;
  }

  /** The pictures of the given subspaces (no music) that this player may walk into, for fetching ahead. */
  async preloadTargets(handles: readonly string[]): Promise<{ handle: string; assets: string[] }[]> {
    if (!handles.length) return [];
    const r = await this.api<{ rooms: { handle: string; assets: string[] }[] }>(`/subspaces/preload?h=${handles.map(encodeURIComponent).join(',')}`);
    return r.rooms;
  }

  async enter(target: string, character: CharacterData, password: string | null): Promise<NetworkSession> {
    // The copy of the room kept from the last visit is looked up while the link opens.
    const kept = roomCache.find(target).catch(() => null);
    const link = await connectServer(this.url).catch(() => {
      throw new RoomJoinError('unreachable');
    });
    const offered = await kept;
    return joinOverLink(link, this.assets, { playerId: this.account.id, token: this.token, room: target, password, character }, 'server', this.url, { trusted: true, cache: { store: roomCache, offered } });
  }

  // ── account ─────────────────────────────────────────────────
  /** Account calls report their own error codes (wrong password, name taken…). */
  private async accountCall<T>(path: string, body: unknown): Promise<T> {
    const r = await call<T>(`${this.url}/api${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => {
      throw new AuthError('unreachable');
    });
    if (!r.ok) throw authError(r.body);
    return r.body;
  }

  async changePassword(current: string, next: string, logoutOthers: boolean): Promise<void> {
    await this.accountCall('/me/password', { current, next, logoutOthers });
  }

  async passwordHint(): Promise<string | null> {
    const r = await call<{ hint: string | null }>(`${this.url}/api/me/hint`, { headers: { Authorization: `Bearer ${this.token}` } });
    return r.ok ? r.body.hint : null;
  }

  /** Bytes this account's uploads take and its limit (null: no limit, the staff); null when unknown. */
  async storageUsage(): Promise<{ used: number; limit: number | null } | null> {
    const r = await call<{ used: number; limit: number | null }>(`${this.url}/api/me/storage`, { headers: { Authorization: `Bearer ${this.token}` } }).catch(() => null);
    return r?.ok ? r.body : null;
  }

  async setPasswordHint(hint: string): Promise<void> {
    const r = await call(`${this.url}/api/me/hint`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ hint }),
    }).catch(() => {
      throw new AuthError('unreachable');
    });
    if (!r.ok) throw authError(r.body);
  }

  /** «Мне есть 14 / мне есть 18»: the player's own word, kept with the account. */
  async setAge(age: 14 | 18): Promise<void> {
    const r = await call<{ user: ServerUser }>(`${this.url}/api/me/age`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ age }),
    }).catch(() => {
      throw new AuthError('unreachable');
    });
    if (!r.ok) throw authError(r.body);
    this.account.age = r.body.user.age ?? age;
  }

  /** «Привязать Telegram»: the widget's signed data and the account's password. */
  async linkTelegram(password: string, data: Record<string, string | number>): Promise<void> {
    const { user } = await this.accountCall<{ user: ServerUser }>('/me/logins/telegram', { password, data });
    this.account.logins = user.logins ?? [];
  }

  /** «Привязать Google»: the password first, then the address of Google's page to go to. */
  async linkGoogle(password: string): Promise<string> {
    const { url } = await this.accountCall<{ url: string }>('/me/logins/google', { password });
    return url;
  }

  async unlinkLogin(provider: LoginProvider): Promise<void> {
    const r = await call<{ user: ServerUser }>(`${this.url}/api/me/logins/${provider}`, { method: 'DELETE', headers: { Authorization: `Bearer ${this.token}` } }).catch(() => {
      throw new AuthError('unreachable');
    });
    if (!r.ok) throw authError(r.body);
    this.account.logins = r.body.user.logins ?? [];
  }

  /** «Удалить аккаунт»: signed out everywhere now, erased in 30 days unless the owner signs in before. */
  async deleteAccount(password: string): Promise<void> {
    await this.accountCall('/me/delete', { password });
  }

  async changeUsername(username: string, password: string): Promise<void> {
    const { user } = await this.accountCall<{ user: ServerUser }>('/me/username', { username, password });
    this.account.username = user.username;
    ownNick.set(user.username);
  }

  /** A player's profile; null when there is no such player. */
  async fetchProfile(username: string): Promise<ProfileView | null> {
    try {
      return await this.api<ProfileView>(`/users/${encodeURIComponent(username)}/profile`);
    } catch (err) {
      if (err instanceof BackendError && err.code === 'server') return null;
      throw err;
    }
  }

  async saveProfile(input: ProfileData): Promise<ProfileData> {
    // Whatever is left out takes its default, as on the server.
    const profile = profileSchema.parse(input);
    await this.upload(profileAssetIds(profile));
    const r = await this.api<{ profile: ProfileData }>('/me/profile', { method: 'PUT', body: JSON.stringify(profile) });
    return r.profile;
  }

  /**
   * Sticks a sticker on a player's profile (the drawing uploaded first): it and the ids of the
   * stickers that went to the archive, or why not ('tooFast' with when it is possible, 'closed').
   */
  async postSticker(owner: string, draft: StickerDraft): Promise<{ sticker: Sticker; archived: string[] } | { error: 'tooFast'; retryAt: number } | { error: 'closed' | 'server' }> {
    await this.upload([draft.drawing]);
    const r = await call<{ sticker: Sticker; archived: string[] }>(`${this.url}/api/users/${encodeURIComponent(owner)}/stickers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    }).catch(() => null);
    if (!r) return { error: 'server' };
    if (r.ok) return r.body;
    const body = r.body as { error?: string; retryAt?: unknown };
    if (r.status === 401) throw new BackendError('unauthorized');
    if (body.error === 'tooFast') return { error: 'tooFast', retryAt: typeof body.retryAt === 'number' ? body.retryAt : Date.now() };
    return { error: body.error === 'closed' ? 'closed' : 'server' };
  }

  /** «Поддержать игру»: the wall, and whether payments are live, a demo or off. */
  async supportWall(): Promise<{ stickers: SupportWallSticker[]; payments: 'live' | 'demo' | 'off' }> {
    return this.api('/support/wall');
  }

  /**
   * «Оплатить»: the order (its sticker's drawing uploaded first). Paid at once on a demo server, or
   * where to pay; otherwise why not: 'paymentsOff', 'spotTaken' (someone stuck theirs there meanwhile), 'server'.
   */
  async supportOrder(draft: SupportOrderDraft): Promise<{ id: string; paid: boolean; confirmationUrl?: string | null } | { error: 'paymentsOff' | 'spotTaken' | 'server' }> {
    if (draft.sticker) await this.upload([draft.sticker.drawing]);
    const r = await call<{ id: string; paid: boolean; confirmationUrl?: string | null }>(`${this.url}/api/support/orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    }).catch(() => null);
    if (!r) return { error: 'server' };
    if (r.ok) return r.body;
    if (r.status === 401) throw new BackendError('unauthorized');
    const e = (r.body as { error?: string }).error;
    return { error: e === 'paymentsOff' || e === 'spotTaken' ? e : 'server' };
  }

  /** A sticker the author gave you to put on without paying, or null. */
  async supportGrant(): Promise<{ id: string; amount: number } | null> {
    return (await this.api<{ grant: { id: string; amount: number } | null }>('/support/grant')).grant;
  }

  async supportOrderPaid(id: string): Promise<boolean> {
    return (await this.api<{ paid: boolean }>(`/support/orders/${encodeURIComponent(id)}`)).paid;
  }

  async supportRemoveSticker(id: string): Promise<void> {
    await this.api(`/support/wall/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /** Your stickers taken off your profile, newest first. */
  /** Церетэл's kiss on your profile (the tutorial): the sticker, null when one of his is there already. */
  async tutorialKiss(drawing: string, lang: 'ru' | 'en'): Promise<{ sticker: Sticker | null; archived: string[] }> {
    await this.upload([drawing]);
    return this.api('/tutorial/kiss', { method: 'POST', body: JSON.stringify({ lang }) });
  }

  /** The tutorial gone through: the server gives its badge (the scene comes with the notices). */
  async tutorialDone(): Promise<void> {
    await this.api('/tutorial/done', { method: 'POST' });
  }

  async stickerArchive(): Promise<Sticker[]> {
    return (await this.api<{ stickers: Sticker[] }>('/me/stickers/archive')).stickers;
  }

  /** Saves your changes to your stickers: those on the profile now, or 'tooMany' (more than 20 would hang). */
  async saveStickers(changes: StickerChanges): Promise<Sticker[] | 'tooMany'> {
    const r = await call<{ stickers: Sticker[] }>(`${this.url}/api/me/stickers`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(changes),
    });
    if (r.ok) return r.body.stickers;
    if (r.body.error === 'tooMany') return 'tooMany';
    throw new BackendError(errorCode(r.status, r.body.error));
  }

  async deleteSticker(owner: string, id: string): Promise<void> {
    await this.api(`/users/${encodeURIComponent(owner)}/stickers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /** Sets (the picture uploaded first) or removes a subspace's cover. */
  async setRoomCover(roomId: string, asset: string | null): Promise<void> {
    if (asset) await this.upload([asset]);
    await this.api(`/subspaces/${encodeURIComponent(roomId)}/cover`, { method: 'PUT', body: JSON.stringify({ asset }) });
  }

  /** What anti-void.ru/@name is: a player (profile) or a subspace; null when neither (or no answer). */
  async resolveName(name: string): Promise<ResolvedName | null> {
    return this.api<ResolvedName>(
      `/resolve/${encodeURIComponent(name.replace(/^@+/, ''))}`,
    ).catch(() => null);
  }

  // ── the New Year 2027 gifts (server/ny2027.ts) ──
  /** Which of the three gifts still run on the home screen and which wait in the subspaces. */
  async giftState(): Promise<GiftsView> {
    return this.api<GiftsView>('/event/ny2027');
  }

  /** A gift caught on the home screen (it jumped into «Сёрфинг Сабспейсов»). */
  async giftCatchHome(gift: 1 | 2 | 3): Promise<GiftsView> {
    return this.api<GiftsView>('/event/ny2027/home', { method: 'POST', body: JSON.stringify({ gift }) });
  }

  // ── the New Year 2027 group photo (server/groupPhoto.ts) ──
  /** The photo; null when nothing changed since `since` (the rev the caller has). Its rooms' and Матии's pictures are fetched too. */
  async photoState(since: number | null): Promise<PhotoState | null> {
    const r = await this.api<PhotoState | { same: true }>(`/event/ny2027/photo${since === null ? '' : `?since=${since}`}`);
    return 'same' in r ? null : r;
  }

  /** Puts or moves the player's own Матия: her new version, or why not (`photo_conflict` carries the version on the server). */
  async photoPut(body: PhotoPut): Promise<{ ok: true; version: number } | { ok: false; code: string; version?: number }> {
    const r = await call<{ version?: number }>(`${this.url}/api/event/ny2027/photo/me`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.ok && typeof r.body.version === 'number') return { ok: true, version: r.body.version };
    return { ok: false, code: r.body.error ?? 'server', version: r.body.version };
  }

  async photoRemove(): Promise<void> {
    await this.api('/event/ny2027/photo/me', { method: 'DELETE' });
  }

  /** Admin: copies @novyy_god_podgotovka as it is now. */
  async photoTakeScene(): Promise<void> {
    await this.api('/event/ny2027/photo/scene', { method: 'POST', body: '{}' });
  }

  async photoSetCamera(camera: PhotoCamera): Promise<void> {
    await this.api('/event/ny2027/photo/camera', { method: 'PUT', body: JSON.stringify(camera) });
  }

  /** Admin: uploads the editor's backdrop (the room drawn once from the camera) with its light. */
  async photoSetBackdrop(image: Blob, key: string, light: PhotoLight): Promise<void> {
    const bytes = new Uint8Array(await image.arrayBuffer());
    const id = await sha256Hex(bytes);
    await this.api(`/assets/${id}`, { method: 'PUT', body: image, headers: { 'Content-Type': image.type || 'image/webp' } });
    await this.api('/event/ny2027/photo/backdrop', { method: 'PUT', body: JSON.stringify({ image: id, key, light }) });
  }

  /** Admin: uploads the final picture (after the freeze). */
  async photoSetFinal(image: Blob): Promise<void> {
    const bytes = new Uint8Array(await image.arrayBuffer());
    const id = await sha256Hex(bytes);
    await this.api(`/assets/${id}`, { method: 'PUT', body: image, headers: { 'Content-Type': image.type || 'image/webp' } });
    await this.api('/event/ny2027/photo/final', { method: 'PUT', body: JSON.stringify({ image: id }) });
  }

  /** «Принимаю» in the consent window: this edition of «Правила» + «Согласие» (model/consent.ts). */
  async acceptConsent(): Promise<void> {
    const r = await this.api<{ user: ServerUser }>('/me/consent', { method: 'POST', body: JSON.stringify({ version: CONSENT_VERSION }) });
    this.account.consent = r.user.consent ?? CONSENT_VERSION;
  }

  /** Things the server tells the account once, e.g. its subspaces moved to a new @id. */
  async takeNotices(): Promise<{ renamed: { from: string; to: string; name: string }[]; staff: StaffNotice[]; mustRename: boolean; badges?: BadgeView[]; username: string; now?: number; seasonShift?: number }> {
    const sentAt = Date.now();
    const notices = await this.api<{ renamed: { from: string; to: string; name: string }[]; staff: StaffNotice[]; mustRename: boolean; badges?: BadgeView[]; username: string; now?: number; seasonShift?: number }>('/me/notices');
    // The server's clock for the season decorations (src/app/serverClock.ts).
    if (typeof notices.now === 'number') learnFromHttp(notices.now, sentAt);
    if (typeof notices.seasonShift === 'number') learnServerShift(notices.seasonShift);
    return notices;
  }

  async noticeSeen(id: string): Promise<void> {
    await this.api(`/me/notices/${encodeURIComponent(id)}/seen`, { method: 'POST' });
  }

  // ── badges ──
  /** A badge's award scene has played: it is not offered again. */
  async badgeSeen(id: string): Promise<void> {
    await this.api(`/me/badges/${encodeURIComponent(id)}/seen`, { method: 'POST' });
  }

  /** The Tab list's signs for ranks and room roles. */
  async badgeSigns(): Promise<Partial<Record<RoleSign, BadgeView>>> {
    return (await this.api<{ signs: Partial<Record<RoleSign, BadgeView>> }>('/badges/signs')).signs;
  }

  /** The badges these players chose for the Tab list, by username (a player who chose none is not there). */
  async tabBadges(usernames: readonly string[]): Promise<Record<string, BadgeView[]>> {
    return (await this.api<{ badges: Record<string, BadgeView[]> }>(`/badges/tab?users=${encodeURIComponent(usernames.join(','))}`)).badges;
  }

  /** «Значки» (admin): every badge, and how many players have each. */
  async adminBadges(): Promise<{ badges: BadgeDef[]; owners: Record<string, number> }> {
    return this.api('/admin/badges');
  }

  /** Makes or changes a badge; its pictures are uploaded first. */
  async adminSaveBadge(id: string, data: BadgeData, archived: boolean): Promise<BadgeDef> {
    await this.upload([data.image, data.thumb, data.rimImage, data.backImage].filter((a): a is string => !!a));
    return (await this.api<{ badge: BadgeDef }>(`/admin/badges/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ data, archived }) })).badge;
  }

  async adminBadgeOrder(ids: string[]): Promise<void> {
    await this.api('/admin/badges/order', { method: 'PUT', body: JSON.stringify({ ids }) });
  }

  async adminBadgeOwners(id: string): Promise<{ username: string; gotAt: string; note: string }[]> {
    return (await this.api<{ owners: { username: string; gotAt: string; note: string }[] }>(`/admin/badges/${encodeURIComponent(id)}/owners`)).owners;
  }

  /** Gives (on) or takes a badge from a player by @name; false when nothing changed. `note`: a donation badge's thanks. */
  async adminGrantBadge(id: string, username: string, on: boolean, note?: string): Promise<boolean> {
    return (await this.api<{ changed: boolean }>(`/admin/badges/${encodeURIComponent(id)}/grant`, { method: 'POST', body: JSON.stringify({ username, on, note }) })).changed;
  }

  /** «Поддержать игру» for the author: every paid order and how many still wait for the badge. */
  async adminSupport(): Promise<{ orders: SupportOrderView[]; waiting: number; grants: SupportGrant[] }> {
    return this.api('/admin/support');
  }

  /** «Выдать стикер»: the player puts a sticker on the wall without paying (the money came, the sticker did not). */
  async adminSupportGrant(username: string, amount: number, badge: boolean): Promise<void> {
    await this.api('/admin/support/grants', { method: 'POST', body: JSON.stringify({ username, amount, badge }) });
  }

  async adminSupportGrantRevoke(id: string): Promise<void> {
    await this.api(`/admin/support/grants/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /** «Уже есть»: the player is taken off the waiting list without the badge given again. */
  async adminSupportGiven(username: string): Promise<void> {
    await this.api('/admin/support/given', { method: 'POST', body: JSON.stringify({ username }) });
  }

  /** Changes the thanks on a donation badge a player already has. */
  async adminBadgeNote(id: string, username: string, note: string): Promise<void> {
    await this.api(`/admin/badges/${encodeURIComponent(id)}/note`, { method: 'PUT', body: JSON.stringify({ username, note }) });
  }

  /** After the staff took the name away: the new one (the server says if it is taken). */
  async forcedRename(username: string): Promise<void> {
    const r = await this.accountCall<{ user: { username: string } }>('/me/username-forced', { username });
    this.account.username = r.user.username;
  }

  /** Words the staff has for a player: a warning with a reason that waits for «Понял». */
  /** The player's marks of the last month and the hint for the next step. */
  async adminHistory(userId: string): Promise<{ marks: PunishmentMark[]; next: LadderStep }> {
    return this.api(`/admin/users/${encodeURIComponent(userId)}/history`);
  }

  async adminWarn(userId: string, reason: string): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/warn`, { reason });
  }

  async adminMute(userId: string, reason: string, minutes: number): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/mute`, { reason, minutes });
  }

  async adminRestrict(userId: string, kind: SanctionKind, reason: string, minutes: number): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/restrict`, { kind, reason, minutes });
  }

  async adminUnrestrict(userId: string, kind: SanctionKind): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/unrestrict`, { kind });
  }

  async adminRename(userId: string, reason: string): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/rename`, { reason });
  }

  async adminReset(userId: string, what: ResetKind, reason: string): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/reset`, { what, reason });
  }

  async logoutEverywhere(): Promise<void> {
    await this.accountCall('/me/logout-all', {});
  }

  // ── main-page guestbook ─────────────────────────────────────
  async postHomeGuestbook(draft: GuestbookDraft): Promise<void> {
    await this.upload([draft.portrait, draft.drawing].filter((x): x is string => !!x));
    await this.accountCall('/guestbook', draft);
  }

  async deleteHomeGuestbook(id: string): Promise<void> {
    await this.api(`/guestbook/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ── notes to the support, complaints ────────────────────────
  /** Sends a note to the support or a complaint; throws `tooMany` (the day's limit), `notFound` (the content is gone) or `invalid`. */
  async sendReport(draft: ReportDraft): Promise<void> {
    await this.accountCall('/reports', draft);
  }

  // ── admin ───────────────────────────────────────────────────
  /** The inbox of one shelf, the waiting ones or the dealt-with ones, and how many wait on each. */
  async adminReports(group: ReportGroup, done: boolean): Promise<{ reports: ReportItem[]; counts: ReportCounts }> {
    return this.api(`/admin/reports?group=${group}&done=${done ? 1 : 0}`);
  }

  async adminReportDone(id: string, done: boolean): Promise<void> {
    await this.accountCall(`/admin/reports/${encodeURIComponent(id)}/done`, { done });
  }

  /** Takes the guestbook entry a complaint is about off its book. */
  async adminReportRemove(id: string): Promise<void> {
    await this.accountCall(`/admin/reports/${encodeURIComponent(id)}/remove`, {});
  }

  async adminUsers(query: string): Promise<{ users: AdminUser[]; playersOnline: number }> {
    return this.api<{ users: AdminUser[]; playersOnline: number }>(`/admin/users?q=${encodeURIComponent(query)}`);
  }

  async adminPlays(userId: string): Promise<AdminPlay[]> {
    return (await this.api<{ plays: AdminPlay[] }>(`/admin/users/${encodeURIComponent(userId)}/plays`)).plays;
  }

  async adminSubspaces(query: string): Promise<AdminSubspace[]> {
    return (await this.api<{ subspaces: AdminSubspace[] }>(`/admin/subspaces?q=${encodeURIComponent(query)}`)).subspaces;
  }

  async adminStats(): Promise<AdminStats> {
    return this.api<AdminStats>('/admin/stats');
  }

  /**
   * "I'm on the site" (the admin's «На сайте»), or `away` when the tab hides or closes. The away
   * call is a keepalive fetch, so it still goes out while the page unloads.
   */
  sayHere(away = false): void {
    void fetch(`${this.url}/api/me/here${away ? '?away=1' : ''}`, { method: 'POST', headers: { Authorization: `Bearer ${this.token}` }, keepalive: true, cache: 'no-store' }).catch(() => {});
  }

  /** «Социология» → «Активность» for the day/week holding `day` (null: today), or all the time. Admin only. */
  async adminActivity(period: SociologyPeriod, day: string | null): Promise<ActivityReport> {
    return this.api<ActivityReport>(`/admin/sociology/activity?period=${period}${day ? `&day=${day}` : ''}`);
  }

  /** «Социология» → «Сабспейсы». Admin only. */
  async adminRooms(period: SociologyPeriod, day: string | null): Promise<RoomsReport> {
    return this.api<RoomsReport>(`/admin/sociology/rooms?period=${period}${day ? `&day=${day}` : ''}`);
  }

  /** «Социология» → «Общение и творчество». Admin only. */
  async adminSocial(period: SociologyPeriod, day: string | null): Promise<SocialReport> {
    return this.api<SocialReport>(`/admin/sociology/social?period=${period}${day ? `&day=${day}` : ''}`);
  }

  /** «Социология» → «Топы». Admin only. */
  async adminTops(period: SociologyPeriod, day: string | null): Promise<TopsReport> {
    return this.api<TopsReport>(`/admin/sociology/tops?period=${period}${day ? `&day=${day}` : ''}`);
  }

  /** The admin's banner in every subspace, from anywhere (the Консось's sayall). */
  async adminAnnounce(text: string): Promise<void> {
    await this.accountCall('/admin/announce', { text });
  }

  async adminKick(userId: string): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/kick`, {});
  }

  /** The admin's timed notifications on the home screen («Уведомления» tab). */
  async adminNotices(): Promise<NoticeAdminView[]> {
    return (await this.api<{ notices: NoticeAdminView[] }>('/admin/notifications')).notices;
  }

  async adminPostNotice(post: NoticePost): Promise<void> {
    await this.accountCall('/admin/notifications', post);
  }

  async adminEndNotice(id: string): Promise<void> {
    await this.api(`/admin/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /** This player's live notifications. */
  async notices(): Promise<Notice[]> {
    return (await this.api<{ notices: Notice[] }>('/notifications')).notices;
  }

  /** The server's VAPID key for the pushes of these notifications (src/notices/push.ts). */
  async pushKey(): Promise<string> {
    return (await this.api<{ key: string }>('/push/key')).key;
  }

  async pushSubscribe(sub: PushSubscriptionJSON): Promise<void> {
    await this.api('/push/subscribe', { method: 'POST', body: JSON.stringify(sub) });
  }

  async pushUnsubscribe(endpoint: string): Promise<void> {
    await this.api('/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) });
  }

  async adminBan(userId: string, reason: string, minutes: number | null, ip: boolean): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/ban`, { reason, minutes, ip });
  }

  async adminStaff(): Promise<AdminModerator[]> {
    return (await this.api<{ staff: AdminModerator[] }>('/admin/staff')).staff;
  }

  /** The switches of one moderator; null puts them back on the ready set. */
  async adminSetPerms(userId: string, perms: StaffPerm[] | null): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/perms`, { perms });
  }

  async adminLog(): Promise<AuditItem[]> {
    return (await this.api<{ log: AuditItem[] }>('/admin/log')).log;
  }

  async adminUndo(id: number): Promise<void> {
    await this.accountCall(`/admin/log/${id}/undo`, {});
  }

  async adminUnban(userId: string): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/unban`, {});
  }

  async adminSetModerator(userId: string, on: boolean): Promise<void> {
    await this.accountCall(`/admin/users/${encodeURIComponent(userId)}/moderator`, { on });
  }

  async logout(): Promise<void> {
    await pushForget(this, this.account.id).catch(() => undefined);
    await this.api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    this.assets.remote = null;
    this.assets.remoteHas = null;
  }
}

function errorCode(status: number, error: string | undefined): BackendErrorCode {
  const known: BackendErrorCode[] = ['storageFull', 'fileTooBig', 'uploadLimit', 'handleTaken', 'badHandle', 'tooManySubspaces', 'tooManyMatias', 'roomNotFound', 'forbidden', 'sanctioned', 'unauthorized', 'consentNeeded'];
  if (error && (known as string[]).includes(error)) return error as BackendErrorCode;
  if (status === 401) return 'unauthorized';
  return 'server';
}
