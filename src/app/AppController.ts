import type { UploadRefusal } from '../network/protocol';
import { CONSENT_VERSION } from '../model/consent';
import type { StaffNotice } from '../model/sanctions';
import { streamerMode } from './streamerMode';
import { queueAwards } from '../ui/badges/awards';
import { LocalBackend, localAccountId } from '../backend/LocalBackend';
import { authenticate, authenticateOutside, AuthError, fetchHomeGuestbook, fetchMe, fetchSupportWall, fetchPasswordHint, googleLoginUrl, sendAppeal, ServerBackend, type AuthErrorCode, type BanInfo } from '../backend/ServerBackend';
import type { LoginProvider } from '../backend/types';

import { startSiteBeat } from './siteBeat';
import { BackendError, type Backend, type SubspaceLists, type SubspaceSummary } from '../backend/types';
import { HEAVY_ROOM_BYTES } from '../config/heavyRoom';
import { IS_PAGES } from '../config/target';
import { addressFor, linkTarget } from './links';
import type { ProfileData, ProfileView } from '../model/profile';
import type { ReportDraft } from '../model/reports';
import type { RoomSchemeAnswer } from '../model/roomScheme';
import { STICKERS_HANGING_MAX, type Sticker, type StickerChanges, type StickerDraft, type StickerStyle } from '../model/stickers';
import { supportDocAt, type SupportDoc, type SupportWallSticker } from '../model/support';
import type { PhoneSpot, Spot } from '../model/supportWall';
import { readSubspace, SubspaceFileError, type ReadResult } from '../fileformat/readSubspace';
import { writeSubspace } from '../fileformat/writeSubspace';
import { FILE_EXTENSION } from '../fileformat/format';
import type { GameSession } from '../game/GameSession';
import type { Params } from '../i18n';
import type { MessageKey } from '../i18n/ru';
import { characterAssetIds, createDefaultCharacter } from '../model/character';
import { musicAssetIds, subspaceAssetIds, subspaceExitHandles } from '../model/subspace';
import { preloadEnabled } from './preloadEnabled';
import { Preloader } from './preloader';
import { normalizeHandle } from '../model/handle';
import { DEFAULT_SUBSPACE_SORT, isSubspaceSort, type SubspaceSort } from '../model/ranking';
import type { Link } from '../network/link';
import { RoomJoinError, type NetworkSession } from '../network/RoomManager';
import { detectSameOriginServer, normalizeServerUrl, probeServer } from '../network/server/ServerConnection';
import { PeerJsSignaling } from '../network/signaling/PeerJsSignaling';
import { Persistence, type EditorState } from '../storage/Persistence';
import { portalTransition } from '../game/fx/portalTransition';
import { lowerVeil } from '../game/fx/lowerVeil';
import { LOWERSPACE } from '../config/lowerspace';
import type { AnimationProfile, CharacterData } from '../types/character';
import { TEMPER_LIBRARY_MAX } from '../config/character';
import { fitAll, ownsKolpak, setKolpakWearer } from './kolpak';
import type { GuestbookDraft, GuestbookEntry } from '../types/room';
import type { SubspaceData } from '../types/subspace';
import { downloadBlob, safeFileName } from '../utils/download';
import { loadCereteelKit } from '../tutorial/guide/cereteelSystem';
import { Store } from '../utils/emitter';
import { newId } from '../utils/random';
import { nowIso } from '../utils/timing';

/** What Google's return says in `?login=` when it brings no sign-in code: a word for the player. */
const LOGIN_WORDS: Record<string, MessageKey | null> = {
  linked: null,
  taken: 'auth_loginTaken',
  notLinked: 'auth_notLinked',
  failed: 'auth_loginFailed',
  expired: 'auth_loginFailed',
  cancelled: null,
};

/** Where to go once the Матия step is done. */
/** `bar`: the loading bar's caption, for entering from the subspace list or an @id's card. */
export type Intent = { kind: 'enter'; target: string; password: string | null; bar?: string } | { kind: 'home' } | { kind: 'matias' } | { kind: 'worlds' };

export type Screen =
  | { name: 'boot' }
  | { name: 'server' }
  | { name: 'auth' }
  /** «Правила» + «Согласие» not accepted in this edition (model/consent.ts): nothing else until they are. */
  | { name: 'consent' }
  | { name: 'home' }
  | { name: 'account' }
  | { name: 'admin' }
  | { name: 'guestbook' }
  | { name: 'worlds' }
  | { name: 'matias' }
  | { name: 'matiaChoice'; intent: Intent }
  | { name: 'editor'; intent: Intent; character: CharacterData; editor: EditorState | null }
  | { name: 'join'; prefill: string; needPassword: boolean; error: MessageKey | null }
  | { name: 'connecting'; label: MessageKey }
  | { name: 'game'; session: NetworkSession; character: CharacterData; arrival?: Arrival | null };

/** Where a Blinkie puts you in the next room (null = its usual spawn point). */
export type Arrival = { x: number; z: number };

/** A Blinkie led to a subspace with a password: asked right over the game. */
export interface PortalPasswordAsk {
  handle: string;
  arrival: Arrival | null;
  wrong: boolean;
}

/** Why a room didn't let you in, as the message shown for it. */
const JOIN_ERROR_KEYS: Record<string, MessageKey> = {
  roomNotFound: 'join_roomNotFound',
  roomFull: 'roomFull',
  version: 'versionMismatch',
  timeout: 'hostNotResponding',
  signalingFailed: 'signalingFailed',
  unreachable: 'hostNotResponding',
  banned: 'join_banned',
  notAllowed: 'join_notAllowed',
  ownerAway: 'join_ownerAway',
  // Too many wrong passwords for a room: wait a little.
  tooFast: 'auth_tooFast',
  adultOnly: 'join_adultOnly',
};

/** How often the open game asks the server for messages from the staff (a live one is pushed besides). */
const NOTICE_POLL_MS = 60_000;

export type DialogState = { kind: 'draft' } | { kind: 'heavyRoom'; target: string; password: string | null; bar?: string; bytes: number; portal?: { arrival: Arrival | null } } | null;

export type Notify = (key: MessageKey, params?: Params, tone?: 'info' | 'done' | 'error') => void;

/** A world picked from a .subspace file, waiting for its name and @id on the worlds screen. */
export interface PendingImport {
  data: SubspaceData;
  name: string;
}

/** Getting back into a room after the server link dropped (a network blip, a redeploy). */
const RECONNECT = {
  firstDelayMs: 1000,
  maxDelayMs: 10_000,
  /** Given up after this long, ms. */
  giveUpMs: 60_000,
  /** No word from the server this long (pings go every 3 s) means the link is dead, ms. */
  silentMs: 20_000,
};

/** Answers that mean the room won't take you back: no point in trying again. */
const REJOIN_FATAL = new Set<string>(['adultOnly', 'banned', 'notAllowed', 'roomNotFound', 'unauthorized', 'wrongPassword', 'passwordRequired', 'version', 'forbidden']);

/** One running reconnect: which dead session it replaces and its pending retry. */
interface Rejoin {
  session: NetworkSession;
  timer: ReturnType<typeof setTimeout> | null;
}

const tokenKey = (url: string) => `token:${url}`;
const SUBSPACE_SORT_KEY = 'anti-void.subspaceSort';

function loadSubspaceSort(): SubspaceSort {
  try {
    const v = localStorage.getItem(SUBSPACE_SORT_KEY);
    return isSubspaceSort(v) ? v : DEFAULT_SUBSPACE_SORT;
  } catch {
    return DEFAULT_SUBSPACE_SORT;
  }
}

/**
 * The application flow outside React: finding the server, signing in, the Матия library, the
 * list of subspaces, entering rooms. Screens only render `screen` and call these methods.
 */
export class AppController {
  readonly screen = new Store<Screen>({ name: 'boot' });
  readonly dialog = new Store<DialogState>(null);
  /** Messages from the staff waiting for «Понял», oldest first. */
  readonly staffNotices = new Store<StaffNotice[]>([]);
  /** The staff took the name away: the player must choose a new one before going on. */
  readonly mustRename = new Store(false);
  private noticeTimer: ReturnType<typeof setInterval> | null = null;
  /** Stops telling the server the player is on the site (the admin's «На сайте»). */
  private stopSiteBeat: (() => void) | null = null;
  readonly backend = new Store<Backend | null>(null);
  /** The Anti-void server in use (server build). */
  readonly serverUrl = new Store<string | null>(null);
  readonly matias = new Store<CharacterData[]>([]);
  /** «Мои темпераменты»: the account's own temperaments; null until first asked for. */
  readonly tempers = new Store<AnimationProfile[] | null>(null);
  /** The Матия you play as. */
  readonly character = new Store<CharacterData | null>(null);
  readonly subspaces = new Store<SubspaceLists | null>(null);
  /** How the subspace lists are ordered (remembered on this device). */
  readonly subspaceSort = new Store<SubspaceSort>(loadSubspaceSort());
  readonly pendingImport = new Store<PendingImport | null>(null);
  /** The player profile open over the screen (a big window), or null. */
  readonly profile = new Store<{ username: string } | null>(null);
  private profilePushed = false;
  /** A subspace whose @id was clicked in some text: its card asks "go in?". `room` null: closed to you, or no server to ask. */
  /** «Настройки» from «⋯» in the subspace menu: the game opens the owner's settings window as soon as it is in. */
  readonly openSettingsOnEnter = new Store(false);
  readonly roomPeek = new Store<{ handle: string; room: SubspaceSummary | null } | null>(null);
  readonly busy = new Store(false);
  /** Entering a subspace from the list or an @id's card: the loading bar's caption and how much has loaded (0…1). */
  readonly entering = new Store<{ caption: string; target: number } | null>(null);
  /** Fetches ahead while you play: the profiles of the players here and the pictures of where the room leads. */
  private preloader: { backend: ServerBackend; preloader: Preloader } | null = null;
  private preloadRoom = 0;
  /** The running world, while the game screen is mounted. */
  game: GameSession | null = null;
  readonly portalPassword = new Store<PortalPasswordAsk | null>(null);
  private portalling = false;
  /** Server edition: the link dropped and the room is being entered again behind the game. */
  readonly reconnecting = new Store(false);
  private rejoin: Rejoin | null = null;
  /** Passwords typed for rooms this session (by @id), so a reconnect gets back in on its own. */
  private roomPasswords = new Map<string, string>();
  /** Where you last stood in the current room, as last sent to it. */
  private lastSpot = new WeakMap<NetworkSession, Arrival>();
  persistence!: Persistence;
  private draft: { character: CharacterData; editor: EditorState | null } | null = null;
  private joinParam: string | null = null;
  notify: Notify = () => undefined;
  defaultName = 'Матия';

  private booting: Promise<void> | null = null;

  constructor() {
    // From the start, not after booting: /support and its texts are open (and stepped back from) before the game has booted.
    if (typeof addEventListener === 'function') addEventListener('popstate', () => this.onHistoryBack());
    // The first New Year gift's scene puts the колпак on through here.
    setKolpakWearer(() => this.wearKolpak());
    // Leaving the game in any way ends a reconnect in progress.
    this.screen.subscribe(() => {
      const s = this.screen.get();
      if (this.rejoin && (s.name !== 'game' || s.session !== this.rejoin.session)) this.stopRejoin();
    });
  }

  /** Idempotent: React StrictMode mounts effects twice in development. */
  boot(): Promise<void> {
    this.booting ??= this.bootOnce();
    return this.booting;
  }

  private async bootOnce(): Promise<void> {
    this.persistence = await Persistence.open();
    // Церетэл first: his file and faces are part of the system (a late sprite is drawn white).
    if (!IS_PAGES) void loadCereteelKit(this.persistence.assets).catch(() => undefined);
    if (!this.persistence.persistent) this.notify('storageUnavailable', undefined, 'error');
    this.draft = await this.persistence.loadDraft();
    const params = new URLSearchParams(location.search);
    this.joinParam = linkTarget(location);
    // An older ?join=@name link shows as anti-void.ru/@name.
    if (this.joinParam && params.has('join') && !IS_PAGES) history.replaceState(null, '', addressFor(normalizeHandle(this.joinParam) ?? this.joinParam.replace(/^@+/, '')));

    if (IS_PAGES) {
      const secret = await this.persistence.playerId();
      const account = { id: await localAccountId(secret), username: '', role: 'user' as const };
      await this.signedIn(new LocalBackend(account, secret, this.persistence.kv, this.persistence.assets, new PeerJsSignaling()));
      return;
    }

    if (!(await this.findServer())) this.screen.set({ name: 'server' });
  }

  // ── server & account ────────────────────────────────────────
  /** Looks for the server (the page's own, then a configured one) and goes on with it; false if none answers. */
  async findServer(): Promise<boolean> {
    const configured = new URLSearchParams(location.search).get('server') ?? (await this.persistence.serverUrl()) ?? import.meta.env.VITE_SERVER_URL ?? null;
    const same = await detectSameOriginServer();
    const url = same ?? (configured ? normalizeServerUrl(configured) : null);
    if (!url || !(same || (await probeServer(url)))) return false;
    await this.useServer(url);
    return true;
  }

  async setServerUrl(input: string): Promise<boolean> {
    const url = normalizeServerUrl(input);
    if (!url || !(await probeServer(url))) return false;
    await this.persistence.setServerUrl(url);
    await this.useServer(url);
    return true;
  }

  private async useServer(url: string): Promise<void> {
    this.serverUrl.set(url);
    // Back from Google: `?login=` holds a one-time code for the session, or a word about what happened.
    const params = new URLSearchParams(location.search);
    const login = params.get('login');
    if (login !== null) {
      params.delete('login');
      history.replaceState(history.state, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
      if (!(login in LOGIN_WORDS)) {
        const failed = await this.signInWith({ code: login });
        if (!failed) return;
        this.notify(failed.error, undefined, 'error');
      }
    }
    const token = await this.persistence.kv.get<string>('meta', tokenKey(url));
    const user = token ? await fetchMe(url, token).catch(() => null) : null;
    if (token && user) await this.signedIn(new ServerBackend(url, token, user, this.persistence.assets));
    else this.screen.set({ name: 'auth' });
    const word = login !== null && login in LOGIN_WORDS ? LOGIN_WORDS[login] : null;
    if (word) this.notify(word, undefined, login === 'linked' ? 'done' : 'error');
  }

  /** «Войти через Telegram» (the widget's signed data) or the code from Google's return. Error key and ban, or null. */
  async signInWith(how: { telegram: Record<string, string | number> } | { code: string }): Promise<{ error: MessageKey; ban: BanInfo | null } | null> {
    const url = this.serverUrl.get();
    if (!url) return { error: 'serverBad', ban: null };
    this.busy.set(true);
    try {
      const { token, user, restored } = await authenticateOutside(url, how);
      await this.persistence.kv.put('meta', tokenKey(url), token);
      await this.signedIn(new ServerBackend(url, token, user, this.persistence.assets));
      if (restored) this.notify('accountRestored', undefined, 'done');
      return null;
    } catch (err) {
      const e = err instanceof AuthError ? err : new AuthError('server');
      return { error: `auth_${e.code}` as MessageKey, ban: e.ban };
    } finally {
      this.busy.set(false);
    }
  }

  /** «Войти через Google»: off to Google's page; the game opens again on the way back. */
  async signInWithGoogle(): Promise<MessageKey | null> {
    const url = this.serverUrl.get();
    if (!url) return 'serverBad';
    try {
      location.assign(await googleLoginUrl(url));
      return null;
    } catch (err) {
      return `auth_${err instanceof AuthError ? err.code : 'server'}` as MessageKey;
    }
  }

  /** Returns an error message key (and, for a banned account, the ban), or null on success. */
  async authenticate(mode: 'login' | 'register', username: string, password: string, age?: 14 | 18, consent = false): Promise<{ error: MessageKey; ban: BanInfo | null } | null> {
    const url = this.serverUrl.get();
    if (!url) return { error: 'serverBad', ban: null };
    this.busy.set(true);
    try {
      const { token, user, restored } = await authenticate(url, mode, username, password, age, consent);
      await this.persistence.kv.put('meta', tokenKey(url), token);
      await this.signedIn(new ServerBackend(url, token, user, this.persistence.assets));
      // Signing in within the 30 days took the wish to delete the account back.
      if (restored) this.notify('accountRestored', undefined, 'done');
      return null;
    } catch (err) {
      const e = err instanceof AuthError ? err : new AuthError('server');
      return { error: `auth_${e.code}` as MessageKey, ban: e.ban };
    } finally {
      this.busy.set(false);
    }
  }

  private get server(): ServerBackend | null {
    const b = this.backend.get();
    return b instanceof ServerBackend ? b : null;
  }

  /** Account calls: error message key or null. */
  private async accountAction(fn: (b: ServerBackend) => Promise<void>): Promise<MessageKey | null> {
    const b = this.server;
    if (!b) return 'somethingWrong';
    this.busy.set(true);
    try {
      await fn(b);
      return null;
    } catch (err) {
      const code = err instanceof AuthError ? err.code : err instanceof BackendError ? err.code : 'server';
      if (code === 'unauthorized') void this.logout();
      return `auth_${code}` as MessageKey;
    } finally {
      this.busy.set(false);
    }
  }

  changePassword(current: string, next: string, logoutOthers: boolean): Promise<MessageKey | null> {
    return this.accountAction((b) => b.changePassword(current, next, logoutOthers));
  }

  setPasswordHint(hint: string): Promise<MessageKey | null> {
    return this.accountAction((b) => b.setPasswordHint(hint));
  }

  /** The hint a player left for this name, for the login screen. */
  /** A banned player's one appeal (the name and password prove who they are); null when it went. */
  async appealBan(username: string, password: string, text: string): Promise<AuthErrorCode | null> {
    const url = this.serverUrl.get();
    return url ? sendAppeal(url, username, password, text) : 'unreachable';
  }

  passwordHintFor(username: string): Promise<string | null> {
    const url = this.serverUrl.get();
    return url ? fetchPasswordHint(url, username) : Promise.resolve(null);
  }

  async changeUsername(username: string, password: string): Promise<MessageKey | null> {
    const error = await this.accountAction((b) => b.changeUsername(username, password));
    if (!error) this.backend.set(this.backend.get()); // name shown on screens
    return error;
  }

  /** «Мне есть 14 / мне есть 18». */
  async setAge(age: 14 | 18): Promise<MessageKey | null> {
    const error = await this.accountAction((b) => b.setAge(age));
    if (!error) this.backend.set(this.backend.get()); // screens that show the age
    return error;
  }

  /** «Привязать Telegram» in «Аккаунт». */
  async linkTelegram(password: string, data: Record<string, string | number>): Promise<MessageKey | null> {
    const error = await this.accountAction((b) => b.linkTelegram(password, data));
    if (!error) this.backend.set(this.backend.get());
    return error;
  }

  /** «Привязать Google»: the password is checked, then off to Google; the game says how it went on the way back. */
  linkGoogle(password: string): Promise<MessageKey | null> {
    return this.accountAction(async (b) => location.assign(await b.linkGoogle(password)));
  }

  async unlinkLogin(provider: LoginProvider): Promise<MessageKey | null> {
    const error = await this.accountAction((b) => b.unlinkLogin(provider));
    if (!error) this.backend.set(this.backend.get());
    return error;
  }

  /** «Удалить аккаунт»: on success this device is signed out too, and the player is told about the 30 days. */
  async deleteAccount(password: string): Promise<MessageKey | null> {
    const error = await this.accountAction((b) => b.deleteAccount(password));
    if (error) return error;
    await this.logout();
    this.notify('accountDeleteAsked', undefined, 'done');
    return null;
  }

  async logoutEverywhere(): Promise<void> {
    await this.accountAction((b) => b.logoutEverywhere());
    await this.logout();
  }

  homeGuestbook(limit: number): Promise<GuestbookEntry[]> {
    const url = this.serverUrl.get();
    return url ? fetchHomeGuestbook(url, limit).catch(() => []) : Promise.resolve([]);
  }

  postHomeGuestbook(draft: GuestbookDraft): Promise<MessageKey | null> {
    return this.accountAction((b) => b.postHomeGuestbook(draft)).then((e) => (e === 'auth_tooFast' ? 'gbTooFast' : e));
  }

  async deleteHomeGuestbook(id: string): Promise<void> {
    await this.server?.deleteHomeGuestbook(id).catch((e) => this.fail(e));
  }

  /** A note to the support or a complaint: the error message key, or null when it went. */
  sendReport(draft: ReportDraft): Promise<MessageKey | null> {
    return this.accountAction((b) => b.sendReport(draft));
  }

  /** Staff API, or null for everyone else. */
  adminApi(): ServerBackend | null {
    const b = this.server;
    // In the streamer mode nothing of the staff's side opens.
    return b && b.account.role !== 'user' && !streamerMode.get() ? b : null;
  }

  async adminDeleteSubspace(id: string): Promise<void> {
    await this.api.deleteSubspace(id);
  }

  openAccount(): void {
    this.screen.set({ name: 'account' });
  }

  /** «Поддержать игру» is open: anti-void.ru/support opens it over whatever screen, signed in or not (the Pages edition: ?support). */
  readonly supportOpen = new Store<boolean>(location.pathname === '/support' || !!supportDocAt() || new URLSearchParams(location.search).has('support'));
  /** Back from ЮKassa (/support?order=…): the order to look up, taken once by the menu. */
  readonly supportReturn = new Store<string | null>(location.pathname === '/support' ? new URLSearchParams(location.search).get('order') : null);
  /** The menu was opened by a press here (its /support pushed onto the history), not by the address. */
  private supportPushed = false;
  /** The offer, refund or privacy text in a window over the receipt (anti-void.ru/oferta, /refund, /privacy). */
  readonly supportDoc = new Store<SupportDoc | null>(supportDocAt());
  private supportDocPushed = false;

  openSupportDoc(doc: SupportDoc): void {
    this.supportDoc.set(doc);
    if (IS_PAGES || location.pathname === `/${doc}`) return;
    const keep = new URLSearchParams(location.search);
    keep.delete('order');
    const q = keep.toString();
    // Switching between the texts swaps the address; only the first one opened from the receipt adds a step.
    if (supportDocAt()) history.replaceState({ support: true }, '', `/${doc}${q ? `?${q}` : ''}`);
    else {
      history.pushState({ support: true }, '', `/${doc}${q ? `?${q}` : ''}`);
      this.supportDocPushed = true;
    }
  }

  closeSupportDoc(): void {
    if (!this.supportDoc.get()) return;
    this.supportDoc.set(null);
    if (IS_PAGES || !supportDocAt()) return;
    if (this.supportDocPushed) {
      this.supportDocPushed = false;
      history.back();
    } else history.replaceState({ support: true }, '', `/support${location.search}`);
  }

  /** «Расширение памяти»: anti-void.ru/space, a receipt like /support's, over whatever screen (the Pages edition: ?space). */
  readonly spaceOpen = new Store<boolean>(location.pathname === '/space' || new URLSearchParams(location.search).has('space'));
  /** Back from ЮKassa (/space?order=…): the order to look up, taken once by the receipt. */
  readonly spaceReturn = new Store<string | null>(location.pathname === '/space' ? new URLSearchParams(location.search).get('order') : null);
  /** The receipt was opened by a press here (its /space pushed onto the history), not by the address. */
  private spacePushed = false;

  openSpace(): void {
    this.spaceOpen.set(true);
    if (!IS_PAGES && location.pathname !== '/space') {
      history.pushState({ space: true }, '', `/space${location.search}`);
      this.spacePushed = true;
    }
  }

  closeSpace(): void {
    this.spaceOpen.set(false);
    this.spaceReturn.set(null);
    if (IS_PAGES || location.pathname !== '/space') return;
    if (this.spacePushed) {
      this.spacePushed = false;
      history.back();
    } else history.replaceState(null, '', addressFor(this.roomHandle()));
  }

  openSupport(): void {
    this.supportOpen.set(true);
    if (!IS_PAGES && location.pathname !== '/support') {
      // The page's other parameters stay (?server=…, ?e2e).
      history.pushState({ support: true }, '', `/support${location.search}`);
      this.supportPushed = true;
    }
  }

  closeSupport(): void {
    this.supportOpen.set(false);
    this.supportReturn.set(null);
    this.supportDoc.set(null);
    const docPushed = this.supportDocPushed;
    this.supportDocPushed = false;
    if (IS_PAGES || (location.pathname !== '/support' && !supportDocAt())) return;
    if (this.supportPushed) {
      this.supportPushed = false;
      history.go(docPushed ? -2 : -1);
    } else history.replaceState(null, '', addressFor(this.roomHandle()));
  }

  /** A sticker the author gave you (the money came, the sticker did not): put on at /support without paying. */
  async supportGrant(): Promise<{ id: string; amount: number } | null> {
    const b = this.server;
    return b ? b.supportGrant().catch(() => null) : null;
  }

  /** Whether an order of yours went through (polled after coming back from ЮKassa). */
  async supportOrderPaid(id: string): Promise<boolean> {
    const b = this.server;
    return b ? b.supportOrderPaid(id).catch(() => false) : false;
  }

  /** Where the admin screen opens when asked from elsewhere (the «#?!» row of those waiting for «Благодарность»); taken once. */
  readonly adminLanding = new Store<'donations' | null>(null);

  openAdmin(at: 'donations' | null = null): void {
    if (streamerMode.get()) return;
    this.adminLanding.set(at);
    this.screen.set({ name: 'admin' });
  }

  openGuestbook(): void {
    this.screen.set({ name: 'guestbook' });
  }

  /** "Visit back" from a guestbook: leave where you are and go to that @id. */
  visit(handle: string): void {
    const s = this.screen.get();
    if (s.name === 'game') s.session.close();
    this.requestEnter(handle, null);
  }

  async logout(): Promise<void> {
    const b = this.backend.get();
    const url = this.serverUrl.get();
    this.stopRejoin();
    this.roomPasswords.clear();
    if (this.noticeTimer) clearInterval(this.noticeTimer);
    this.noticeTimer = null;
    this.staffNotices.set([]);
    this.mustRename.set(false);
    this.stopSiteBeat?.();
    this.stopSiteBeat = null;
    await b?.logout();
    if (url) await this.persistence.kv.delete('meta', tokenKey(url));
    this.backend.set(null);
    this.matias.set([]);
    this.character.set(null);
    this.subspaces.set(null);
    this.screen.set({ name: IS_PAGES ? 'home' : 'auth' });
  }

  private async signedIn(backend: Backend): Promise<void> {
    this.backend.set(backend);
    // Not accepted «Правила» + «Согласие» of this edition: the consent window first, the rest after «Принимаю».
    if (backend instanceof ServerBackend && (backend.account.consent ?? 0) < CONSENT_VERSION) {
      this.screen.set({ name: 'consent' });
      return;
    }
    await this.refreshMatias().catch(() => this.notify('serverBad', undefined, 'error'));
    const join = this.joinParam;
    this.joinParam = null;
    if (join) await this.openLink(join);
    else this.screen.set({ name: 'home' });
    if (this.draft) this.dialog.set({ kind: 'draft' });
    if (backend instanceof ServerBackend) {
      this.stopSiteBeat?.();
      this.stopSiteBeat = startSiteBeat(backend);
      await this.checkNotices();
      if (this.noticeTimer) clearInterval(this.noticeTimer);
      this.noticeTimer = setInterval(() => void this.checkNotices(), NOTICE_POLL_MS);
    }
  }

  /** «Принимаю» in the consent window: then on into the game as after any sign-in. Error key or null. */
  async acceptConsent(): Promise<MessageKey | null> {
    const backend = this.server;
    if (!backend) return 'somethingWrong';
    this.busy.set(true);
    try {
      await backend.acceptConsent();
    } catch (err) {
      if (err instanceof BackendError && err.code === 'unauthorized') {
        void this.logout();
        return null;
      }
      return 'somethingWrong';
    } finally {
      this.busy.set(false);
    }
    await this.signedIn(backend);
    return null;
  }

  /** The server wants the consent again (its edition was raised while the game was open): out of everything to the window. */
  private askConsent(): void {
    const backend = this.server;
    if (!backend || this.screen.get().name === 'consent') return;
    backend.account.consent = 0;
    this.stopRejoin();
    if (this.noticeTimer) clearInterval(this.noticeTimer);
    this.noticeTimer = null;
    this.stopSiteBeat?.();
    this.stopSiteBeat = null;
    this.dialog.set(null);
    const s = this.screen.get();
    if (s.name === 'game') s.session.close();
    this.screen.set({ name: 'consent' });
  }

  /** Asks the server what waits for the player: moved subspaces, messages from the staff, a name to choose. */
  async checkNotices(): Promise<void> {
    const backend = this.server;
    if (!backend) return;
    const notices = await backend.takeNotices().catch((err: unknown) => {
      if (err instanceof BackendError && err.code === 'consentNeeded') this.askConsent();
      return null;
    });
    if (!notices) return;
    for (const r of notices.renamed) this.notify('handleRenamedNotice', { from: r.from, to: r.to });
    if (notices.username !== backend.account.username) {
      backend.account.username = notices.username;
      this.backend.set(backend);
    }
    this.mustRename.set(notices.mustRename);
    const shown = new Set(this.staffNotices.get().map((n) => n.id));
    const fresh = notices.staff.filter((n) => !shown.has(n.id));
    if (fresh.length) this.staffNotices.set([...this.staffNotices.get(), ...fresh]);
    // New badges: their award scenes, one after another.
    if (notices.badges?.length) queueAwards(notices.badges);
  }

  /** «Понял»: the message is read and does not come back. */
  noticeSeen(id: string): void {
    this.staffNotices.set(this.staffNotices.get().filter((n) => n.id !== id));
    void this.server?.noticeSeen(id).catch(() => {});
  }

  /** The new name after the staff took the old one; the message key of what went wrong, or null. */
  async forcedRename(username: string): Promise<MessageKey | null> {
    const error = await this.accountAction((b) => (b as ServerBackend).forcedRename(username));
    if (!error) {
      this.mustRename.set(false);
      this.backend.set(this.backend.get());
    }
    return error;
  }

  private get api(): Backend {
    const b = this.backend.get();
    if (!b) throw new BackendError('unauthorized');
    return b;
  }

  /** Server errors become toasts; an expired session sends you back to the login screen. */
  private fail(err: unknown): void {
    const code = err instanceof BackendError ? err.code : 'server';
    if (code === 'unauthorized' && !IS_PAGES) {
      void this.logout();
      return;
    }
    if (code === 'consentNeeded') {
      this.askConsent();
      return;
    }
    if (err instanceof BackendError && err.refusal) {
      this.notifyRefusal(err.refusal);
      return;
    }
    // The staff shut this thing: say what, until when and why.
    if (err instanceof BackendError && err.info) {
      this.notify(`sanctioned_${err.info.kind}` as MessageKey, { until: new Date(err.info.until).toLocaleString(), reason: err.info.reason }, 'error');
      return;
    }
    this.notify(`backend_${code}` as MessageKey, undefined, 'error');
  }

  notifyRefusal(r: UploadRefusal): void {
    if (r.code === 'storageFull') this.notify('storageFull', { used: r.used, limit: r.limit }, 'error');
    else if (r.code === 'uploadLimit') this.notify('uploadLimit', undefined, 'error');
    else this.notify('fileTooBig', { mb: r.mb }, 'error');
  }

  // ── navigation ──────────────────────────────────────────────
  home(): void {
    this.screen.set({ name: 'home' });
  }

  openWorlds(): void {
    this.screen.set({ name: 'worlds' });
    void this.refreshSubspaces();
  }

  openMatias(): void {
    this.screen.set({ name: 'matias' });
    void this.refreshMatias().catch((e) => this.fail(e));
  }

  startJoin(prefill = ''): void {
    this.screen.set({ name: 'join', prefill, needPassword: false, error: null });
  }

  closeDialog(): void {
    this.dialog.set(null);
  }

  /** Run an intent — but a Матия comes first. */
  private proceed(intent: Intent): void {
    if (intent.kind !== 'home' && intent.kind !== 'matias' && !this.character.get()) {
      this.screen.set({ name: 'matiaChoice', intent });
      return;
    }
    switch (intent.kind) {
      case 'enter':
        void this.enter(intent.target, intent.password, intent.bar);
        break;
      case 'matias':
        this.openMatias();
        break;
      case 'worlds':
        this.openWorlds();
        break;
      case 'home':
        this.home();
        break;
    }
  }

  // ── own temperaments («Мои темпераменты») ──────────────────
  async loadTempers(): Promise<void> {
    try {
      this.tempers.set(await this.api.listTempers());
    } catch (e) {
      this.fail(e);
    }
  }

  /**
   * Keeps a temperament in the library (new or changed) and carries the change to every saved Матия
   * that wears it: each keeps her own copy, for files and rooms.
   */
  async saveTemper(temper: AnimationProfile, except?: string): Promise<boolean> {
    const list = this.tempers.get() ?? [];
    this.tempers.set([temper, ...list.filter((t) => t.id !== temper.id)]);
    try {
      await this.api.saveTemper(temper);
      // `except`: the Матия just saved with it (the list still holds her older copy).
      const wears = (m: CharacterData) => m.id !== except && m.customProfile?.id === temper.id && m.profileId === temper.id;
      const wearing = this.matias.get().filter(wears);
      for (const m of wearing) await this.api.saveMatia({ ...m, customProfile: temper });
      if (wearing.length) this.matias.set(this.matias.get().map((m) => (wears(m) ? { ...m, customProfile: temper } : m)));
      return true;
    } catch (e) {
      this.tempers.set(list);
      this.fail(e);
      return false;
    }
  }

  /** Takes one out of the library; the Матии that wear it keep their own copy. */
  async deleteTemper(id: string): Promise<void> {
    const list = this.tempers.get() ?? [];
    this.tempers.set(list.filter((t) => t.id !== id));
    try {
      await this.api.deleteTemper(id);
    } catch (e) {
      this.tempers.set(list);
      this.fail(e);
    }
  }

  // ── Матии ───────────────────────────────────────────────────
  async refreshMatias(): Promise<void> {
    const b = this.api;
    const list = await this.withKolpak(await b.listMatias());
    this.matias.set(list);
    const active = await b.activeMatiaId();
    this.character.set(list.find((m) => m.id === active) ?? list[0] ?? null);
  }

  /**
   * The New Year колпак (model/kolpak.ts) on every Матия of an account that has it and that hasn't
   * worn it yet, fitted to her drawn head and kept; the ones that have it keep the owner's fit.
   */
  private async withKolpak(list: CharacterData[]): Promise<CharacterData[]> {
    if (!ownsKolpak.get()) return list;
    const { list: out, changed } = await fitAll(this.persistence.assets, list);
    for (const c of changed) await this.api.saveMatia(c).catch((e) => this.fail(e));
    return out;
  }

  /** The first gift gave the колпак: put it on every Матия now (the room sees her new look). */
  async wearKolpak(): Promise<void> {
    ownsKolpak.set(true);
    await this.refreshMatias();
    // In a game: the Матия she is wearing gets it on at once (the room sees it, no «Перерисовка»).
    const now = this.character.get();
    if (now) this.game?.wearLook(now);
  }

  async chooseMatia(id: string): Promise<void> {
    const found = this.matias.get().find((m) => m.id === id);
    if (!found) return;
    this.character.set(found);
    await this.api.setActiveMatia(id).catch((e) => this.fail(e));
  }

  /**
   * Another Матия from the list, in the middle of a game: she is put on at once (the room sees
   * «Перерисовка») and stays chosen for next time. Outside a game it is just choosing her.
   */
  async switchMatia(id: string): Promise<void> {
    const found = this.matias.get().find((m) => m.id === id);
    if (!found || found.id === this.character.get()?.id) return;
    if (this.game && !this.game.putOn(found)) return;
    await this.chooseMatia(id);
  }

  /**
   * «Изменить...» / «Новая...» under «Ваша Матия» in a game: out to the Матия editor (`id`, or a
   * new one for null), and back into this same subspace once she is saved, or the editor cancelled.
   */
  editMatiaFromGame(id: string | null): void {
    const s = this.screen.get();
    if (s.name !== 'game') return;
    const room = s.session.client.room.get();
    const target = room.handle || room.id;
    const intent: Intent = { kind: 'enter', target, password: this.roomPasswords.get(room.handle) ?? null };
    this.stopRejoin();
    this.persistence.flush();
    s.session.close();
    if (id) this.editMatia(id, intent);
    else this.createMatia(intent);
  }

  /** The Матия editor's «Отмена»: back where the editor was opened from (a subspace, or «Мои Матии»). */
  cancelMatiaEditor(intent: Intent): void {
    if (intent.kind === 'enter') this.proceed(intent);
    else this.openMatias();
  }

  /** A fresh Матия, or an existing one (its id is kept, so saving updates it in place). */
  createMatia(intent: Intent = { kind: 'matias' }): void {
    // A new Матия starts with the editor's lock open: sizes and offsets go as far as the format holds.
    this.screen.set({ name: 'editor', intent, character: createDefaultCharacter(this.defaultName), editor: null });
  }

  editMatia(id: string, intent: Intent = { kind: 'matias' }): void {
    const found = this.matias.get().find((m) => m.id === id);
    if (found) this.screen.set({ name: 'editor', intent, character: structuredClone(found), editor: null });
  }

  async duplicateMatia(id: string): Promise<void> {
    const found = this.matias.get().find((m) => m.id === id);
    if (!found) return;
    const now = nowIso();
    const copy: CharacterData = { ...structuredClone(found), id: newId('m_'), name: `${found.name} 2`.slice(0, 32), createdAt: now, modifiedAt: now };
    try {
      await this.api.saveMatia(copy);
      await this.refreshMatias();
    } catch (e) {
      this.fail(e);
    }
  }

  async deleteMatia(id: string): Promise<void> {
    try {
      await this.api.deleteMatia(id);
      await this.refreshMatias();
    } catch (e) {
      this.fail(e);
    }
  }

  saveDraft(character: CharacterData, editor: EditorState): void {
    this.persistence.saveDraft(character, editor);
  }

  continueDraft(): void {
    const draft = this.draft;
    this.dialog.set(null);
    if (!draft) return;
    // A reload mid-creation must not forget where the user was going (e.g. into a subspace).
    const saved = draft.editor?.intent as Intent | undefined;
    const intent: Intent = saved && ['enter', 'home', 'matias', 'worlds'].includes(saved.kind) ? saved : { kind: 'matias' };
    this.screen.set({ name: 'editor', intent, character: draft.character, editor: draft.editor });
  }

  async deleteDraft(): Promise<void> {
    await this.persistence.deleteDraft();
    this.draft = null;
    this.dialog.set(null);
  }

  /** "Сохранить Матию": into the library (server or this browser), made active, then onwards. */
  async finishMatia(character: CharacterData, intent: Intent): Promise<boolean> {
    this.busy.set(true);
    try {
      const final = { ...character, modifiedAt: nowIso() };
      await this.api.saveMatia(final);
      // Her own temperament (tuned on a part's card, or made on the temperaments page) goes into the
      // library too, while there is room in it.
      const own = final.customProfile && final.customProfile.id === final.profileId ? final.customProfile : null;
      const library = this.tempers.get() ?? (await this.api.listTempers().catch(() => null));
      if (own && library && (library.some((t) => t.id === own.id) || library.length < TEMPER_LIBRARY_MAX)) {
        if (!this.tempers.get()) this.tempers.set(library);
        await this.saveTemper(own, final.id);
      }
      await this.api.setActiveMatia(final.id);
      await this.persistence.deleteDraft();
      this.draft = null;
      await this.refreshMatias();
      this.notify('matiaSaved', undefined, 'done');
      this.proceed(intent);
      return true;
    } catch (e) {
      this.fail(e);
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  async downloadMatia(character: CharacterData): Promise<void> {
    const blob = await writeSubspace({ type: 'character', character, subspace: null, version: 1, assets: this.persistence.assets });
    downloadBlob(blob, `${safeFileName(character.name, 'matia')}${FILE_EXTENSION}`);
  }

  /** Imports a Матия from a .subspace file into the library. */
  async importMatiaFile(file: File, intent: Intent = { kind: 'matias' }): Promise<void> {
    const result = await this.readFile(file);
    if (!result) return;
    if (!result.character) return this.notify('fileInvalid', { detail: 'character.json' }, 'error');
    // Same file twice = same id: it updates instead of piling up copies.
    try {
      await this.api.saveMatia(result.character);
      await this.api.setActiveMatia(result.character.id);
      await this.refreshMatias();
      this.notify('matiaLoaded', undefined, 'done');
      this.proceed(intent);
    } catch (e) {
      this.fail(e);
    }
  }

  // ── subspaces ───────────────────────────────────────────────
  setSubspaceSort(sort: SubspaceSort): void {
    if (sort === this.subspaceSort.get()) return;
    this.subspaceSort.set(sort);
    try {
      localStorage.setItem(SUBSPACE_SORT_KEY, sort);
    } catch {
      /* private mode: the choice lasts until reload */
    }
    void this.refreshSubspaces();
  }

  async refreshSubspaces(): Promise<void> {
    try {
      const sort = this.subspaceSort.get();
      const lists = await this.api.listSubspaces(sort);
      // A slower answer for an order that has since been changed must not overwrite the newer one.
      if (sort === this.subspaceSort.get()) this.subspaces.set(lists);
    } catch (e) {
      this.fail(e);
    }
  }

  isHandleFree(handle: string): Promise<boolean> {
    return this.api.isHandleFree(handle).catch(() => false);
  }

  /** The light scheme of another subspace for the editor; null when there is none to show. */
  roomScheme(handle: string): Promise<RoomSchemeAnswer> {
    return this.api.roomScheme(handle).catch(() => null);
  }

  /** Creates a permanent subspace and enters it. Returns an error message key, or null. */
  async createSubspace(name: string, handleInput: string, data: SubspaceData | null): Promise<MessageKey | null> {
    const handle = normalizeHandle(handleInput);
    if (!handle) return 'handleInvalid';
    this.busy.set(true);
    try {
      const created: SubspaceSummary = await this.api.createSubspace(name.trim() || this.defaultName, handle, data);
      this.pendingImport.set(null);
      await this.refreshSubspaces();
      this.requestEnter(created.id, null);
      return null;
    } catch (err) {
      const code = err instanceof BackendError ? err.code : 'server';
      if (code === 'unauthorized') this.fail(err);
      return `backend_${code}` as MessageKey;
    } finally {
      this.busy.set(false);
    }
  }

  async deleteSubspace(id: string): Promise<void> {
    try {
      await this.api.deleteSubspace(id);
      await this.refreshSubspaces();
    } catch (e) {
      this.fail(e);
    }
  }

  async exportSubspace(s: SubspaceSummary): Promise<void> {
    try {
      const data = await this.api.subspaceData(s.id);
      const blob = await writeSubspace({ type: 'subspace', character: this.character.get(), subspace: data, version: 1, assets: this.persistence.assets });
      downloadBlob(blob, `${safeFileName(s.name, 'subspace')}${FILE_EXTENSION}`);
      this.notify('savedToFile', undefined, 'done');
    } catch (e) {
      this.fail(e);
    }
  }

  /** Reads a world from a file; the worlds screen then asks for its name and @id. */
  async pickImport(file: File): Promise<void> {
    const result = await this.readFile(file);
    if (!result) return;
    if (!result.subspace) return this.notify('fileNoSubspace', undefined, 'error');
    this.pendingImport.set({ data: result.subspace, name: result.subspace.name });
  }

  private async readFile(file: File): Promise<ReadResult | null> {
    try {
      const result = await readSubspace(file, this.persistence.assets);
      if (result.missingAssets) this.notify('fileMissingAssets', { count: result.missingAssets });
      return result;
    } catch (err) {
      if (err instanceof SubspaceFileError) {
        if (err.code === 'newer') this.notify('fileNewer', { v: err.detail }, 'error');
        else if (err.code === 'corrupt') this.notify('fileCorrupt', undefined, 'error');
        else this.notify('fileInvalid', { detail: err.detail }, 'error');
      } else this.notify('fileCorrupt', undefined, 'error');
      return null;
    }
  }

  // ── links and profiles ──────────────────────────────────────
  /** anti-void.ru/@name: a player's profile over the main page, else the subspace. */
  private async openLink(target: string): Promise<void> {
    const b = this.backend.get();
    if (b instanceof ServerBackend && !/^s_/i.test(target.trim())) {
      const found = await b.resolveName(target);
      if (found?.kind === 'user') {
        this.screen.set({ name: 'home' });
        this.openProfile(found.username, false);
        return;
      }
    }
    this.requestEnter(target, null);
  }

  /** A player's profile to show; null: no such player; 'error': no answer. */
  async loadProfile(username: string): Promise<ProfileView | null | 'error'> {
    const b = this.server;
    if (!b) return 'error';
    try {
      const view = await b.fetchProfile(username);
      if (view) this.preload()?.rememberProfile(view);
      return view;
    } catch (err) {
      if (err instanceof BackendError && err.code === 'unauthorized') this.fail(err);
      return 'error';
    }
  }

  /** A profile fetched ahead while playing (or opened before): shown at once while a fresh one loads. */
  cachedProfile(username: string): ProfileView | null {
    return this.preload()?.cachedProfile(username) ?? null;
  }

  /** The server edition's preloader, made anew for each account. */
  private preload(): Preloader | null {
    const b = this.server;
    if (!b) return null;
    if (this.preloader?.backend !== b) {
      this.preloader = {
        backend: b,
        preloader: new Preloader(this.persistence.assets, (name) => b.fetchProfile(name), (handles) => b.preloadTargets(handles)),
      };
    }
    return this.preloader.preloader;
  }

  /** Saves your own profile: the saved (cleaned) version, or null after an error toast. */
  async saveProfile(profile: ProfileData): Promise<ProfileData | null> {
    const b = this.server;
    if (!b) return null;
    try {
      return await b.saveProfile(profile);
    } catch (err) {
      this.fail(err);
      return null;
    }
  }

  /**
   * «Поддержать игру»: the wall from the server, also without an account and before the game has booted
   * (this very site then); null without a server (the Pages edition shows its demo wall).
   */
  async supportWall(): Promise<{ stickers: SupportWallSticker[]; payments: 'live' | 'demo' | 'off' } | null> {
    const b = this.server;
    if (b) return b.supportWall().catch(() => null);
    if (IS_PAGES) return null;
    return fetchSupportWall(this.serverUrl.get() ?? location.origin).catch(() => null);
  }

  /**
   * «Оплатить»: the sticker's drawing stored and uploaded, the order made. 'paid' at once on a demo
   * server; on a live one the page goes to ЮKassa ('redirect') and comes back to /support?order=…
   */
  async supportPay(o: { amount: number; anon: boolean; hideAmount: boolean; sticker: { blob: Blob; style: StickerStyle; mask: string | null; spot: Spot; phone: PhoneSpot } | null; grant?: string }): Promise<'paid' | 'redirect' | 'paymentsOff' | 'spotTaken' | 'error'> {
    const b = this.server;
    if (!b) return 'error';
    try {
      const sticker = o.sticker ? { drawing: (await this.persistence.assets.importFile(o.sticker.blob, 'support-sticker.png', 'image')).id, style: o.sticker.style, spot: o.sticker.spot, phone: o.sticker.phone, mask: o.sticker.mask } : null;
      const r = await b.supportOrder({ amount: o.amount, anon: o.anon, hideAmount: o.hideAmount, sticker, ...(o.grant ? { grant: o.grant } : {}) });
      if ('error' in r) {
        if (r.error === 'server') this.notify('somethingWrong', undefined, 'error');
        return r.error === 'server' ? 'error' : r.error;
      }
      if (r.paid) return 'paid';
      if (r.confirmationUrl) {
        location.href = r.confirmationUrl;
        return 'redirect';
      }
      return 'error';
    } catch (err) {
      this.fail(err);
      return 'error';
    }
  }

  async supportRemoveSticker(id: string): Promise<boolean> {
    const b = this.server;
    if (!b) return false;
    try {
      await b.supportRemoveSticker(id);
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  }

  /** Sticks a sticker on a player's profile: the new sticker and the ids moved to the archive, or null after a toast. */
  async postSticker(owner: string, draft: StickerDraft): Promise<{ sticker: Sticker; archived: string[] } | null> {
    const b = this.server;
    if (!b) return null;
    try {
      const r = await b.postSticker(owner, draft);
      if (!('error' in r)) return r;
      if (r.error === 'tooFast') this.notify('stickerTooFast', { min: Math.max(1, Math.ceil((r.retryAt - Date.now()) / 60_000)) }, 'error');
      else if (r.error === 'closed') this.notify('stickerClosed', undefined, 'error');
      else this.notify('somethingWrong', undefined, 'error');
      return null;
    } catch (err) {
      this.fail(err);
      return null;
    }
  }

  /** Your stickers taken off your profile; null after an error toast. */
  async stickerArchive(): Promise<Sticker[] | null> {
    const b = this.server;
    if (!b) return null;
    try {
      return await b.stickerArchive();
    } catch (err) {
      this.fail(err);
      return null;
    }
  }

  /** Saves your changes to your stickers: those on the profile now, or null after a toast. */
  async saveStickers(changes: StickerChanges): Promise<Sticker[] | null> {
    const b = this.server;
    if (!b) return null;
    try {
      const r = await b.saveStickers(changes);
      if (r !== 'tooMany') return r;
      this.notify('stickersTooMany', { n: STICKERS_HANGING_MAX }, 'error');
      return null;
    } catch (err) {
      this.fail(err);
      return null;
    }
  }

  async deleteSticker(owner: string, id: string): Promise<boolean> {
    const b = this.server;
    if (!b) return false;
    try {
      await b.deleteSticker(owner, id);
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  }

  /** Sets (or with null removes) a subspace's cover picture; false after an error toast. */
  async setRoomCover(roomId: string, asset: string | null): Promise<boolean> {
    const b = this.server;
    if (!b) return false;
    try {
      await b.setRoomCover(roomId, asset);
      return true;
    } catch (err) {
      this.fail(err);
      return false;
    }
  }

  /** What is on screen in the room now becomes its cover (16:9, 960×540), with or without names and Матии. */
  async snapshotRoomCover(opts: { labels: boolean; hideMatias: boolean }): Promise<void> {
    const s = this.screen.get();
    const game = this.game;
    if (s.name !== 'game' || !game) return;
    const shot = await game.screenshot({ scale: 2, format: 'png', labels: opts.labels, hideMatias: opts.hideMatias });
    const cover = await coverPicture(shot);
    const meta = await this.persistence.assets.importFile(cover, 'cover.jpg', 'image');
    if (await this.setRoomCover(s.session.client.room.get().id, meta.id)) this.notify('coverSaved', undefined, 'done');
  }

  /** An @name clicked in any text: that player's profile, or a subspace's card that asks "go in?". */
  async openAt(name: string): Promise<void> {
    const b = this.server;
    // Without a server there are no profiles; an @id can still be a subspace to join over a link.
    if (!b) {
      if (normalizeHandle(name)) this.roomPeek.set({ handle: name, room: null });
      else this.notify('profileNoSuchName', { name });
      return;
    }
    const found = await b.resolveName(name);
    if (found?.kind === 'user') return this.openProfile(found.username);
    if (found?.kind === 'room') return this.roomPeek.set({ handle: found.handle, room: found.room });
    this.notify('profileNoSuchName', { name });
  }

  /** "Go in" on a subspace's card: the profile (if open) closes and the room is entered. */
  enterPeeked(): void {
    const peek = this.roomPeek.get();
    if (!peek) return;
    this.roomPeek.set(null);
    this.closeProfile();
    this.requestEnter(`@${peek.handle}`, null, `@${peek.handle}`);
  }

  /** The @id of the subspace you are in now, or null. */
  currentRoomHandle(): string | null {
    return this.roomHandle();
  }

  /** Opens a player's profile over whatever is on screen; the address becomes /@username. */
  openProfile(username: string, addHistory = true): void {
    const was = this.profile.get();
    if (was?.username === username) return;
    this.profile.set({ username });
    // "Back" in the browser closes a profile opened in the game; one opened by a link has nothing behind it.
    this.profilePushed = addHistory && !was ? true : !!was && this.profilePushed;
    if (this.profilePushed && !was) history.pushState({ profile: username }, '', addressFor(username));
    else history.replaceState(history.state, '', addressFor(username));
  }

  closeProfile(): void {
    if (!this.profile.get()) return;
    this.profile.set(null);
    if (this.profilePushed) {
      this.profilePushed = false;
      history.back();
    } else history.replaceState(null, '', addressFor(this.roomHandle()));
  }

  private onHistoryBack(): void {
    // «Назад» in the browser from /support closes the menu (and forward opens it again).
    const doc = IS_PAGES ? this.supportDoc.get() : supportDocAt();
    if (doc !== this.supportDoc.get()) this.supportDoc.set(doc);
    if (!doc) this.supportDocPushed = false;
    const atSupport = !IS_PAGES && (location.pathname === '/support' || !!doc);
    if (this.supportOpen.get() !== atSupport && !IS_PAGES) {
      this.supportOpen.set(atSupport);
      if (!atSupport) this.supportPushed = false;
      return;
    }
    // The same for /space.
    const atSpace = location.pathname === '/space';
    if (!IS_PAGES && this.spaceOpen.get() !== atSpace) {
      this.spaceOpen.set(atSpace);
      if (!atSpace) this.spacePushed = false;
      return;
    }
    if (!this.profile.get()) return;
    this.profile.set(null);
    this.profilePushed = false;
    history.replaceState(null, '', addressFor(this.roomHandle()));
  }

  /** The @id of the subspace you are in, or null. */
  private roomHandle(): string | null {
    const s = this.screen.get();
    return s.name === 'game' ? s.session.client.room.get().handle || null : null;
  }

  // ── rooms ───────────────────────────────────────────────────
  /** Enter by id or @handle (what someone typed, a link, or a row in the list). */
  /** `bar`: show the loading bar with this caption (entering from the subspace list or an @id's card). */
  requestEnter(target: string, password: string | null, bar?: string): MessageKey | null {
    const t = target.trim();
    const handle = normalizeHandle(t);
    const key = /^s_[\w-]+$/i.test(t) ? t : handle;
    if (!key) return 'handleInvalid';
    this.proceed({ kind: 'enter', target: key, password, bar });
    return null;
  }

  private async enter(target: string, password: string | null, bar?: string, heavyOk = false): Promise<void> {
    const character = this.character.get();
    if (!character) return;
    // A room of hundreds of megabytes can hang a browser: ask first (before leaving the room you are in).
    if (!heavyOk) {
      const bytes = await this.heavyBytes(target);
      if (bytes !== null) {
        this.dialog.set({ kind: 'heavyRoom', target, password, bar, bytes });
        return;
      }
    }
    // From inside a game (an @id's card): the room you are in is left first, as "Выйти" does, so
    // the server showing you out of it can't end the game you are going into.
    const from = this.screen.get();
    if (from.name === 'game') {
      this.stopRejoin();
      this.persistence.flush();
      from.session.close();
    }
    if (bar) this.entering.set({ caption: bar, target: 0 });
    this.screen.set({ name: 'connecting', label: 'connecting' });
    try {
      const session = await this.api.enter(target, character, password);
      this.rememberPassword(session, password);
      this.enterGame(session, character);
      if (bar) await this.followRoomAssets(session, (f) => this.entering.set({ caption: bar, target: ENTER_BAR_JOINED + (1 - ENTER_BAR_JOINED) * f }));
    } catch (err) {
      this.entering.set(null);
      this.failEnter(err, target);
    } finally {
      // The bar fills up and takes itself away (enteringDone) once full.
      const e = this.entering.get();
      if (e) this.entering.set({ ...e, target: 1 });
    }
  }

  /** "Войти" in the heavy room question. */
  confirmHeavyRoom(): void {
    const d = this.dialog.get();
    if (d?.kind !== 'heavyRoom') return;
    this.dialog.set(null);
    if (d.portal) void this.portal(d.target, d.portal.arrival, d.password, true);
    else void this.enter(d.target, d.password, d.bar, true);
  }

  /** What entering this room downloads if that is heavy enough to ask about first; otherwise null (also when unknown). */
  private async heavyBytes(target: string): Promise<number | null> {
    const bytes = (await this.backend.get()?.roomWeight(target).catch(() => null)) ?? null;
    return bytes !== null && bytes >= HEAVY_ROOM_BYTES ? bytes : null;
  }

  /** Called by the loading bar once it is full. */
  enteringDone(): void {
    this.entering.set(null);
  }

  /**
   * Until the room's pictures (and the Матии of those inside) are here: reports the share loaded
   * as they arrive. Music doesn't count (it starts on its own when it comes); a picture that never
   * comes doesn't keep the bar up longer than ENTER_BAR_MAX_MS.
   */
  private async followRoomAssets(session: NetworkSession, progress: (f: number) => void): Promise<void> {
    const client = session.client;
    const assets = this.persistence.assets;
    const music = new Set(musicAssetIds(client.state.subspace.music));
    const ids = [...new Set([...subspaceAssetIds(client.state.subspace), ...client.initialPlayers.flatMap((p) => characterAssetIds(p.character))])].filter((id) => !music.has(id));
    const missing = new Set<string>();
    for (const id of ids) if (!(await assets.has(id))) missing.add(id);
    const report = () => progress(ids.length ? 1 - missing.size / ids.length : 1);
    report();
    if (!missing.size) return;
    await new Promise<void>((resolve) => {
      const offs = [
        assets.events.on('added', (id) => {
          if (!missing.delete(id)) return;
          report();
          if (!missing.size) done();
        }),
        // The room sent all it had (a picture it lacks never comes).
        client.events.on('assets', ({ pending }) => pending === 0 && done()),
        client.events.on('closed', () => done()),
      ];
      const timer = setTimeout(() => done(), ENTER_BAR_MAX_MS);
      function done() {
        clearTimeout(timer);
        for (const off of offs) off();
        resolve();
      }
    });
  }

  /** Pages build: a guest connected through a hand-copied invitation. */
  async joinManual(link: Link): Promise<void> {
    const character = this.character.get();
    const b = this.backend.get();
    if (!character || !(b instanceof LocalBackend)) return this.proceed({ kind: 'matias' });
    this.screen.set({ name: 'connecting', label: 'connecting' });
    try {
      this.enterGame(await b.enterOverLink(link, character), character);
    } catch (err) {
      this.failEnter(err, '');
    }
  }

  private failEnter(err: unknown, target: string): void {
    if (err instanceof BackendError) return void (this.fail(err), this.home());
    const code = err instanceof RoomJoinError ? err.code : 'unreachable';
    if (code === 'unauthorized') return void this.logout();
    const shown = target.startsWith('s_') ? '' : `@${target}`;
    if (code === 'passwordRequired' || code === 'wrongPassword') {
      this.screen.set({ name: 'join', prefill: shown || target, needPassword: true, error: code === 'wrongPassword' ? 'join_wrongPassword' : null });
      return;
    }
    const key = JOIN_ERROR_KEYS[code] ?? 'somethingWrong';
    this.screen.set({ name: 'join', prefill: shown, needPassword: false, error: key });
  }

  /**
   * Through a Blinkie: the world pixelates into big blocks while the next room connects behind it,
   * and the old room keeps running until the new one is ready. If the way is shut you stay where
   * you are — asked for the password right here if that's all it takes.
   */
  async portal(handle: string, arrival: Arrival | null, password: string | null = null, heavyOk = false): Promise<void> {
    const from = this.screen.get();
    const character = this.character.get();
    if (this.portalling || from.name !== 'game' || !character) return;
    if (!handle) return this.notify('blinkieNowhere');
    if (!heavyOk && handle !== from.session.client.room.get().handle) {
      const bytes = await this.heavyBytes(handle);
      if (bytes !== null) {
        this.portalPassword.set(null);
        this.dialog.set({ kind: 'heavyRoom', target: handle, password, bytes, portal: { arrival } });
        return;
      }
      if (this.portalling || this.screen.get() !== from) return;
    }
    this.portalling = true;
    this.portalPassword.set(null);
    const game = this.game;
    game?.setInputLocked(true);
    const veil = portalTransition;
    try {
      if (handle === from.session.client.room.get().handle) {
        // Same room: no reconnecting (the same player twice would drop the first link), just reappear.
        await veil.cover();
        game?.arriveAt(arrival);
        await settleFrames();
        await veil.reveal();
        return;
      }
      const [result] = await Promise.all([
        this.api.enter(handle, character, password).then(
          (session) => ({ session, error: null }),
          (error: unknown) => ({ session: null, error }),
        ),
        veil.cover(),
      ]);
      if (!result.session) {
        await veil.reveal();
        this.failPortal(result.error, handle, arrival);
        return;
      }
      if (this.screen.get() !== from) {
        // You left (or were sent away) while it connected: don't pull you in after all.
        result.session.close();
        await veil.reveal();
        return;
      }
      this.persistence.flush();
      this.rememberPassword(result.session, password);
      from.session.close();
      this.enterGame(result.session, character, arrival);
      await settleFrames();
      await veil.reveal();
    } finally {
      this.portalling = false;
      game?.setInputLocked(false);
    }
  }

  /**
   * The void lets go at the far end: the last torn frame hangs, fades to black, and the Матия comes
   * down into Lowerspace out of the dark. Anything going wrong on the way ends in the main menu.
   */
  async toLowerspace(): Promise<void> {
    const from = this.screen.get();
    const character = this.character.get();
    if (this.portalling || from.name !== 'game' || !character) return;
    this.portalling = true;
    this.game?.holdPicture();
    try {
      const [result] = await Promise.all([
        this.api.enter(LOWERSPACE.room, character, null).then(
          (session) => ({ session, error: null }),
          (error: unknown) => ({ session: null, error }),
        ),
        new Promise((resolve) => setTimeout(resolve, LOWERSPACE.freezeMs)),
      ]);
      await lowerVeil.fade(1, LOWERSPACE.fadeOutMs);
      if (!result.session || this.screen.get() !== from) {
        result.session?.close();
        if (this.screen.get() === from) this.leaveToMenu();
        await lowerVeil.fade(0, 400);
        return;
      }
      this.persistence.flush();
      from.session.close();
      this.enterGame(result.session, character);
      await settleFrames();
      await lowerVeil.fade(0, LOWERSPACE.fadeInMs);
    } finally {
      this.portalling = false;
      lowerVeil.drop();
    }
  }

  /** Straight out to the main menu (the end of Lowerspace, or its link gone): nothing to come back to. */
  private leaveToMenu(): void {
    const s = this.screen.get();
    this.stopRejoin();
    this.persistence.flush();
    if (s.name === 'game') s.session.close();
    if (!this.profile.get()) history.replaceState(null, '', addressFor(null));
    this.home();
  }

  /** Through a Blinkie set to the main menu: the same pixel veil, and out of the game behind it. */
  async portalToMenu(): Promise<void> {
    const from = this.screen.get();
    if (this.portalling || from.name !== 'game') return;
    this.portalling = true;
    this.portalPassword.set(null);
    this.game?.setInputLocked(true);
    try {
      await portalTransition.cover();
      if (this.screen.get() === from) this.leaveGame();
    } finally {
      this.portalling = false;
      if (this.screen.get() === from) this.game?.setInputLocked(false);
      portalTransition.drop();
    }
  }

  cancelPortalPassword(): void {
    this.portalPassword.set(null);
  }

  private failPortal(err: unknown, handle: string, arrival: Arrival | null): void {
    if (err instanceof BackendError) return this.fail(err);
    const code = err instanceof RoomJoinError ? err.code : 'unreachable';
    if (code === 'unauthorized') return void this.logout();
    if (code === 'passwordRequired' || code === 'wrongPassword') {
      this.portalPassword.set({ handle, arrival, wrong: code === 'wrongPassword' });
      return;
    }
    this.notify(JOIN_ERROR_KEYS[code] ?? 'somethingWrong', { handle: `@${handle}` }, 'error');
  }

  private enterGame(session: NetworkSession, character: CharacterData, arrival: Arrival | null = null): void {
    const client = session.client;
    const offKicked = client.events.on('kicked', (reason) => {
      // The link is closed now: its silence is no news any more.
      stopWatchdog();
      // Our own Blinkie: the next room took us in, so the server showed us out of this one. The portal goes on.
      if (reason === 'elsewhere' && this.portalling) return;
      // The stay in Lowerspace is over: straight to the menu, where «Тьма» waits.
      if (reason === 'lowerspace') {
        this.leaveToMenu();
        void this.checkNotices();
        return;
      }
      this.notify(`kicked_${reason}` as MessageKey, undefined, 'error');
      // A banned account is signed out everywhere: its session is gone.
      if (reason === 'account') {
        session.close();
        void this.logout();
      } else this.leaveGame();
    });
    // A socket can die without a word (a half-open link after a blip): a server that stops
    // answering pings for a while counts as gone. Time in a hidden tab doesn't count.
    let heard = Date.now();
    const alive = () => (heard = Date.now());
    const offHeard = [client.events.on('ping', alive), client.events.on('playerMove', alive), client.events.on('assets', alive)];
    let watchdog: ReturnType<typeof setInterval> | null = null;
    const stopWatchdog = () => {
      if (watchdog) clearInterval(watchdog);
      watchdog = null;
    };
    const dropped = () => {
      stopWatchdog();
      // A room left behind long ago (a kick that closed only the link) must not end the game you are in now.
      const s = this.screen.get();
      if (s.name !== 'game' || s.session !== session) return session.close();
      // Lowerspace is never come back to: a lost link ends the stay, without the badge.
      if (session.client.lower.get()) {
        this.notify('connectionLost', undefined, 'error');
        return this.leaveToMenu();
      }
      // A server link that drops by itself is picked up again behind the running game.
      if (session.kind === 'server' && this.startRejoin(session)) return;
      this.notify(session.kind === 'p2p' ? 'hostLeft' : 'connectionLost', undefined, 'error');
      this.leaveGame();
    };
    const offClosed = client.events.on('closed', dropped);
    if (session.kind === 'server') {
      watchdog = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return void alive();
        if (Date.now() - heard < RECONNECT.silentMs) return;
        offClosed();
        client.close();
        dropped();
      }, 1000);
    }
    // The spot last sent to the room is where a reconnect puts you back.
    const sendMove = client.sendMove.bind(client);
    client.sendMove = (s) => {
      this.lastSpot.set(session, { x: s.position.x, z: s.position.z });
      sendMove(s);
    };
    const stopPreload = this.preloadAround(session);
    session.onClose(() => {
      stopPreload();
      offClosed();
      offKicked();
      for (const off of offHeard) off();
      stopWatchdog();
      if (this.rejoin?.session === session) this.stopRejoin();
    });
    // The address points at this room from now on (a profile open on top keeps its own).
    if (!this.profile.get()) history.replaceState(null, '', addressFor(client.room.get().handle));
    this.screen.set({ name: 'game', session, character, arrival });
  }

  /**
   * While you are in this room: once its own pictures are in (or after a little while), the
   * profiles of the players here and the pictures of the subspaces it leads to (Blinkies, any
   * "go to a subspace" step) are fetched in the background. Returns the stop for leaving the room.
   */
  private preloadAround(session: NetworkSession): () => void {
    const preloader = this.preload();
    if (!preloader || session.kind !== 'server') return () => undefined;
    preloader.reset();
    const mine = ++this.preloadRoom;
    const client = session.client;
    let started = false;
    let exitsTimer: ReturnType<typeof setTimeout> | null = null;
    const exits = () => preloader.roomsAt(subspaceExitHandles(client.state.subspace, client.room.get().handle || null));
    const start = () => {
      if (started || !preloadEnabled.get()) return;
      started = true;
      preloader.profilesOf(client.initialPlayers.map((p) => p.info.username));
      exits();
    };
    const startTimer = setTimeout(start, PRELOAD_DELAY_MS);
    const worldChanged = () => {
      if (!started) return;
      if (exitsTimer) clearTimeout(exitsTimer);
      exitsTimer = setTimeout(exits, PRELOAD_DELAY_MS);
    };
    const offs = [
      client.events.on('assets', ({ pending }) => pending === 0 && start()),
      client.events.on('playerJoin', ({ player }) => started && preloader.profilesOf([player.username])),
      client.state.events.on('op', worldChanged),
      client.state.events.on('reset', worldChanged),
      // «Включить предзагрузку» turned off drops what is queued; turned back on, it starts over.
      preloadEnabled.subscribe(() => {
        if (preloadEnabled.get()) return start();
        started = false;
        if (exitsTimer) clearTimeout(exitsTimer);
        if (this.preloadRoom === mine) preloader.reset();
      }),
    ];
    return () => {
      clearTimeout(startTimer);
      if (exitsTimer) clearTimeout(exitsTimer);
      for (const off of offs) off();
      // A room closed after the next one opened leaves the next one's preloading be.
      if (this.preloadRoom === mine) preloader.reset();
    };
  }

  private rememberPassword(session: NetworkSession, password: string | null): void {
    const handle = session.client.room.get().handle;
    if (password && handle) this.roomPasswords.set(handle, password);
  }

  /**
   * The server link dropped by itself: keep the game on screen and knock again, with growing
   * pauses, until the room takes you back (then the new session replaces the dead one, as a Blinkie
   * does) or it's clear it won't. Returns false when there is nothing to reconnect to.
   */
  private startRejoin(session: NetworkSession): boolean {
    const s = this.screen.get();
    const room = session.client.room.get();
    const target = room.handle || room.id;
    if (s.name !== 'game' || s.session !== session || !target) return false;
    this.stopRejoin();
    const job: Rejoin = { session, timer: null };
    this.rejoin = job;
    this.reconnecting.set(true);
    const started = Date.now();
    let delay = RECONNECT.firstDelayMs;
    const attempt = async () => {
      job.timer = null;
      if (this.rejoin !== job) return;
      const character = this.character.get() ?? s.character;
      let next: NetworkSession;
      try {
        next = await this.api.enter(target, character, this.roomPasswords.get(room.handle) ?? null);
      } catch (err) {
        if (this.rejoin !== job) return;
        const code = err instanceof RoomJoinError || err instanceof BackendError ? err.code : 'unreachable';
        if (REJOIN_FATAL.has(code) || Date.now() - started + delay > RECONNECT.giveUpMs) return this.giveUpRejoin(code, room.handle);
        job.timer = setTimeout(() => void attempt(), delay);
        delay = Math.min(delay * 2, RECONNECT.maxDelayMs);
        return;
      }
      // Left, logged out or carried off by a Blinkie meanwhile: this session isn't wanted.
      if (this.rejoin !== job) return next.close();
      this.stopRejoin();
      this.persistence.flush();
      const arrival = this.lastSpot.get(session) ?? s.arrival ?? null;
      session.close();
      this.enterGame(next, character, arrival);
      this.notify('reconnected', undefined, 'done');
    };
    job.timer = setTimeout(() => void attempt(), delay);
    delay = Math.min(delay * 2, RECONNECT.maxDelayMs);
    return true;
  }

  private stopRejoin(): void {
    const job = this.rejoin;
    if (!job) return;
    if (job.timer) clearTimeout(job.timer);
    this.rejoin = null;
    this.reconnecting.set(false);
  }

  /** The room won't take you back (or never answered): out to the menu, as before. */
  private giveUpRejoin(code: string, handle: string): void {
    this.stopRejoin();
    if (code === 'unauthorized') {
      const s = this.screen.get();
      if (s.name === 'game') s.session.close();
      void this.logout();
      return;
    }
    const key: MessageKey = code === 'version' ? 'reconnectUpdated' : REJOIN_FATAL.has(code) ? (JOIN_ERROR_KEYS[code] ?? 'connectionLost') : 'connectionLost';
    this.notify(key, { handle: `@${handle}` }, 'error');
    this.leaveGame();
  }

  leaveGame(): void {
    const s = this.screen.get();
    this.stopRejoin();
    this.persistence.flush();
    if (s.name === 'game') s.session.close();
    if (!this.profile.get()) history.replaceState(null, '', addressFor(null));
    this.openWorlds();
  }

  async saveSubspaceToFile(session: NetworkSession): Promise<void> {
    const subspace = session.client.state.subspace as SubspaceData;
    const blob = await writeSubspace({
      type: 'subspace',
      character: this.character.get(),
      subspace,
      version: session.client.state.version,
      assets: this.persistence.assets,
    });
    downloadBlob(blob, `${safeFileName(subspace.name, 'subspace')}${FILE_EXTENSION}`);
    this.notify('savedToFile', undefined, 'done');
  }

  async replaceSubspaceFromFile(session: NetworkSession, file: File): Promise<void> {
    const result = await this.readFile(file);
    if (!result) return;
    if (!result.subspace) return this.notify('fileNoSubspace', undefined, 'error');
    // The room keeps its own id and @id; only the world inside changes.
    session.client.replaceRoom({ ...result.subspace, id: session.client.state.subspace.id });
    this.notify('fileLoaded', undefined, 'done');
  }
}

/** Where the loading bar stands once the room has let you in; its pictures fill the rest. */
const ENTER_BAR_JOINED = 0.25;
/** The longest the loading bar waits for a room's pictures. */
const ENTER_BAR_MAX_MS = 15_000;
/** How long after entering (or a change to the world) the background preloading waits. */
const PRELOAD_DELAY_MS = 2_000;

/** Lets a freshly mounted room draw a few frames (and its first textures) before it is shown. */
function settleFrames(): Promise<void> {
  return new Promise((resolve) => {
    let n = 3;
    const tick = () => (--n > 0 ? requestAnimationFrame(tick) : setTimeout(resolve, 120));
    requestAnimationFrame(tick);
  });
}

/** A picture cut to 16:9 around its middle and made 960×540 — the size of a cover. */
async function coverPicture(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const w = 960;
  const h = 540;
  const k = Math.max(w / bitmap.width, h / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return blob;
  ctx.drawImage(bitmap, (w - bitmap.width * k) / 2, (h - bitmap.height * k) / 2, bitmap.width * k, bitmap.height * k);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b ?? blob), 'image/jpeg', 0.86));
}
