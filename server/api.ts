import { createHash } from 'node:crypto';
import { CONSENT_VERSION } from '../src/model/consent';
import { createReadStream, existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { APP_VERSION } from '../src/config/app';
import { MAX_ASSET_BYTES, TEMPER_LIBRARY_MAX, TEMPER_NAME_MAX } from '../src/config/character';
import { storageQuota, storageUsed, uploadProblem } from './assetQuota';
import { HEAVY_ROOM_BYTES } from '../src/config/heavyRoom';
import { PROTOCOL_VERSION } from '../src/config/net';
import { normalizeHandle, normalizeUsername } from '../src/model/handle';
import { PASSWORD_HINT_MAX, passwordLevel } from '../src/model/passwordStrength';
import { achievementHidden, LOOKS_MAX, MAX_FONT_BYTES, profileAssetIds, profileMatiaIds, profileRoomIds, profileSchema, type ProfileView, type UserLook } from '../src/model/profile';
import { seasonShiftMs } from './season';
import { BADGE_ID_RE, BADGE_NOTE_MAX, badgeAssetIds, badgeDataSchema, hangingIds } from '../src/model/badges';
import { NOTICE_LIMITS, noticePostSchema } from '../src/model/notices';
import { photoBackdropSchema, photoCameraSchema, photoPutSchema } from '../src/model/groupPhoto';
import { GroupPhoto, PhotoError, type PhotoRefusal } from './groupPhoto';
import { GiftError, GiftEvent, type GiftRefusal } from './ny2027';
import { STICKER_COOLDOWN_MS, stickerChangesSchema, stickerDraftSchema, type Sticker } from '../src/model/stickers';
import { supportOrderSchema } from '../src/model/support';
import { overlapsSticker, PHONE_STICKER_WIDTH, phoneApart } from '../src/model/supportWall';
import { createPayment, getPayment, paymentMode } from './yookassa';
import { DEFAULT_SUBSPACE_SORT, isSubspaceSort, sortSubspaces, type SubspaceSort } from '../src/model/ranking';
import { animationProfileSchema, characterSchema, LIMITS, subspaceSchema } from '../src/model/schemas';
import { GUESTBOOK_COOLDOWN_MS } from '../src/network/authority/RoomAuthority';
import { createEmptySubspace, musicAssetIds, subspaceAssetIds } from '../src/model/subspace';
import { roomScheme } from '../src/model/roomScheme';
import { reportDraftSchema, reportGroup, REPORT_GROUPS, REPORT_TEXT_MAX, REPORT_WINDOW_MS, REPORTS_PER_WINDOW, type ReportTarget } from '../src/model/reports';
import { cleanPerms, isStaffPerm, STAFF_PERMS, type StaffPerm } from '../src/model/staffPerms';
import { nextStep } from '../src/model/ladder';
import { isResetKind, isSanctionKind, RESET_KINDS, SANCTION_KINDS, SANCTION_MINUTES, type SanctionKind } from '../src/model/sanctions';
import { admit } from '../src/network/authority/access';
import { GUIDE_USERNAME, KISS_CAPTION, KISS_DRAWING, KISS_PLACE } from '../src/tutorial/kiss';
import { assetIsInert, storedAssetMime } from '../src/utils/mime';
import { SERVER } from './config';
import { newServerId, type AccountBan, type AppDatabase, type SubspaceRow, type User } from './db';
import type { FsAssetRepository } from './fsAssets';
import { clientIp } from './ip';
import { securityHeaders } from './headers';
import { SitePresence } from './presence';
import type { RoomRegistry } from './rooms';
import type { Sociology } from './sociology';
import { activityReport, roomsReport, socialReport, topsReport } from './sociologyReport';
import { RoomWeights } from './roomWeight';
import { notifyNewSignup, signupNotifySettingsFromEnv } from './signupNotify';
import { NoticePush, PUSH_DEVICES_MAX, pushSubscriptionSchema } from './push';
import { checkTelegram, externalLoginSettingsFromEnv, GoogleLogin, isLoginProvider, LoginHandoff, telegramBotId, telegramDataSchema } from './externalLogin';

/** Own temperaments are made by the client with newId('own_'). */
const OWN_TEMPER_ID = /^own_[a-z0-9]{1,40}$/;

/** A piece of the path as text; a broken escape (%E0) is a bad request, not a server error. */
function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new HttpError(400, 'invalid');
  }
}

const giftHomeSchema = z.object({ gift: z.union([z.literal(1), z.literal(2), z.literal(3)]) });
/** A local test server (not Amvera, not production): may start the gift event over. */
const SEASON_TEST_SERVER = process.env.NODE_ENV !== 'production' && !existsSync('/data');

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** Extra fields for the client (e.g. a ban's reason and end). */
    readonly extra: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

const banInfo = (ban: AccountBan) => ({ reason: ban.reason, until: ban.until });

/** Sends the browser on to an address of this site (Google's return lands here, then goes to the game). */
function redirect(res: ServerResponse, to: string): void {
  res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
  res.end();
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** Pipes a file into an already started response; a read error cuts the response off instead of crashing. */
function streamFile(file: string, res: ServerResponse): Promise<void> {
  return new Promise((resolve) => {
    const stream = createReadStream(file);
    stream.on('error', (err) => {
      console.error('Reading', file, 'failed:', err.message);
      res.destroy();
      resolve();
    });
    res.on('close', () => {
      stream.destroy();
      resolve();
    });
    stream.pipe(res);
  });
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'tooLarge');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson<T>(req: IncomingMessage, schema: z.ZodType<T>, limit = 256 * 1024): Promise<T> {
  let raw: unknown;
  try {
    raw = JSON.parse((await readBody(req, limit)).toString('utf8'));
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'invalid');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, 'invalid');
  return parsed.data;
}

/** Simple sliding-window limiter for login/registration, per client address (or any other key). */
class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}
  /** Counts one more; false once the key is over its window's worth. */
  allow(key: string): boolean {
    const t = Date.now();
    const list = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    list.push(t);
    this.hits.set(key, list);
    // Too many keys: those whose window has passed go. Nobody's count is ever reset by someone else's flood.
    if (this.hits.size > 10_000) {
      for (const [k, v] of this.hits) if (t - v[v.length - 1]! >= this.windowMs) this.hits.delete(k);
    }
    return list.length <= this.max;
  }
  /** Without counting: whether the key has used its window up. */
  full(key: string): boolean {
    const t = Date.now();
    return (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs).length >= this.max;
  }
}

/** What an address counts as for the limits: itself, or its /64 for IPv6 (one subscriber has all of those). */
export function limitKey(ip: string): string {
  if (!ip.includes(':')) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const first = head.split(':').filter(Boolean);
  if (ip.includes('::')) while (first.length + tail.split(':').filter(Boolean).length < 8) first.push('0');
  return first.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

const ageSchema = z.union([z.literal(14), z.literal(18)]);
// `consent`: the edition of «Правила» + «Согласие» ticked on the registration form (model/consent.ts).
const credentials = z.object({ username: z.string().max(64), password: z.string().min(1).max(200), age: ageSchema.optional(), consent: z.number().int().min(0).max(1_000_000).optional() });
const HOME_BOOK = 'home';
/** How many public subspaces a list shows (the best ones by the chosen order). */
const PUBLIC_LIST_SIZE = 100;
/** How many linked subspaces one preload request may ask about. */
const PRELOAD_MAX = 40;
/** When this server process started — /api/info shows it, so a deploy can tell the new server is up. */
const STARTED = new Date().toISOString();

export interface Api {
  handle(req: IncomingMessage, res: ServerResponse): Promise<void>;
  /** The New Year group photo's own clock (index.ts runs it every minute). */
  /** The New Year 2027 group photo's and gift event's clockwork (every minute). */
  photoTick(): void;
  /** The New Year 2027 gift event (the rooms ask it on entry and on a catch). */
  gifts: GiftEvent;
  /** The account behind a bearer token (used by the WebSocket router too). */
  userFromToken(token: string | null): User | null;
}

export function createApi(db: AppDatabase, rooms: RoomRegistry, assets: FsAssetRepository, presence: SitePresence = new SitePresence(db), sociology?: Sociology): Api {
  const authLimiter = new RateLimiter(20, 60_000);
  const hintLimiter = new RateLimiter(30, 60_000);
  // Guessing one account's password from many addresses: after this many wrong passwords for a
  // name, each address gets only a few tries at that name per window. The owner (one address,
  // the right password) still gets in, so nobody can lock an account by guessing at it.
  const nameFails = new RateLimiter(20, 10 * 60_000);
  const guessLimiter = new RateLimiter(3, 10 * 60_000);
  const guessingStopped = (username: string, ip: string) => nameFails.full(username) && !guessLimiter.allow(`${username}|${ip}`);
  const signupNotify = signupNotifySettingsFromEnv();
  let pushes: NoticePush | null = null;
  // Telegram and Google sign-in: off without their keys.
  const outside = externalLoginSettingsFromEnv();
  const google = new GoogleLogin(outside);
  const handoff = new LoginHandoff();
  const telegramBot = outside.telegramToken ? telegramBotId(outside.telegramToken) : null;
  const push = () => (pushes ??= new NoticePush(db));

  const userFromToken = (token: string | null): User | null => (token && token.length >= 16 && token.length <= 128 ? db.sessionUser(token) : null);

  const bearer = (req: IncomingMessage) => {
    const h = req.headers.authorization ?? '';
    return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
  };

  /**
   * The signed-in account. Until it has accepted this edition of «Правила» + «Согласие» (model/consent.ts) it may
   * do nothing but read itself, accept, sign out or delete itself (`beforeConsent`): everything else is 403 consentNeeded.
   */
  const requireUser = (req: IncomingMessage, beforeConsent = false): User => {
    const user = userFromToken(bearer(req));
    if (!user) throw new HttpError(401, 'unauthorized');
    if (!beforeConsent && (user.consent ?? 0) < CONSENT_VERSION) throw new HttpError(403, 'consentNeeded');
    return user;
  };

  const isStaff = (u: User) => u.role !== 'user';
  /** The account said «мне есть 18». Nothing checks it: it is the player's own word. */
  const isAdult = (u: User) => u.age === 18;
  /** An 18+ subspace is listed only for those who are 18, for the staff and for its owner. */
  const mayList = (viewer: User | null) => (r: SubspaceRow) => !r.adult || (!!viewer && (isAdult(viewer) || isStaff(viewer) || r.ownerId === viewer.id));

  const requireStaff = (req: IncomingMessage): User => {
    const user = requireUser(req);
    if (!isStaff(user)) throw new HttpError(403, 'forbidden');
    return user;
  };

  /** Throws unless this staff member holds the switch. */
  const need = (staff: User, perm: StaffPerm): void => {
    if (!db.staffPerms(staff).includes(perm)) throw new HttpError(403, 'forbidden');
  };

  /** Refuses with the reason when the staff has shut this thing for the player. */
  const unlessShut = (userId: string, kind: SanctionKind): void => {
    const s = db.sanctionActive(userId, kind);
    if (s) throw new HttpError(403, 'sanctioned', { kind, reason: s.reason, until: s.until });
  };

  /** The account as the client gets it: with what its staff role may do. */
  // The account as its own client sees it: staff rights, and the emotes it has earned (key 5).
  // …and whether it wears the New Year колпак (the first gift caught, until 5.01).
  const withPerms = (user: User) => ({ ...user, emotes: db.earnedEmotes(user.id, true), kolpak: gifts.ownsKolpak(user.id), ...(user.role === 'user' ? {} : { perms: db.staffPerms(user) }) });

  /**
   * The account is who they say: the same for a password, Telegram or Google. A ban stops it here,
   * signing in within the 30 days takes back the wish to delete the account (the client says so).
   */
  const signIn = (user: User, ip: string) => {
    const ban = db.activeBan(user.id);
    if (ban) throw new HttpError(403, 'accountBanned', banInfo(ban));
    db.recordIp(user.id, ip);
    const restored = db.cancelDeletion(user.id);
    return { token: db.createSession(user.id), user: withPerms(restored ? db.user(user.id)! : user), ...(restored ? { restored: true } : {}) };
  };

  /** This site's own address as the browser sees it, for Google's return (PUBLIC_URL wins over it). */
  const siteOrigin = (req: IncomingMessage) => {
    const fwd = SERVER.trustProxy > 0 ? String(req.headers['x-forwarded-proto'] ?? '').split(',')[0]!.trim() : '';
    const proto = fwd === 'https' || fwd === 'http' ? fwd : 'encrypted' in req.socket && req.socket.encrypted ? 'https' : 'http';
    return `${proto}://${req.headers.host ?? 'localhost'}`;
  };

  const weights = new RoomWeights(db, assets);

  const photo = new GroupPhoto(db, (handle) => rooms.live(handle)?.state.subspace ?? null);
  const gifts = new GiftEvent(db);
  const GIFT_STATUS: Record<GiftRefusal, number> = { closed: 403, already: 409, notWaiting: 409 };
  const giftDo = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      if (err instanceof GiftError) throw new HttpError(GIFT_STATUS[err.code], `gift_${err.code}`);
      throw err;
    }
  };
  const PHOTO_STATUS: Record<PhotoRefusal, number> = { closed: 403, frozen: 410, notMember: 403, noMatia: 400, offFloor: 400, full: 409, conflict: 409, noScene: 409, notFound: 404 };
  /** Runs a photo change; its refusals become HTTP answers (`photoFull`, `photoConflict` with the current version…). */
  const photoDo = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      if (err instanceof PhotoError) throw new HttpError(PHOTO_STATUS[err.code], `photo_${err.code}`, err.version === undefined ? {} : { version: err.version });
      throw err;
    }
  };
  void weights.warmUp();

  const summary = (r: SubspaceRow, role: 'owner' | 'editor' | 'guest') => ({
    id: r.id,
    handle: r.handle,
    name: r.name,
    owner: r.ownerName,
    access: r.access,
    hasPassword: r.hasPassword,
    objectCount: r.objectCount,
    drawings: r.drawings,
    visits: r.visits,
    modifiedAt: r.modifiedAt,
    online: rooms.online(r.id),
    openWhenAway: r.openWhenAway,
    ownerOnline: rooms.ownerOnline(r.id),
    role,
    cover: r.cover,
    adult: r.adult,
    /** Bytes a player downloads on entering (null until weighed). */
    weight: weights.peek(r),
  });

  const sortParam = (url: URL): SubspaceSort => {
    const v = url.searchParams.get('sort');
    return isSubspaceSort(v) ? v : DEFAULT_SUBSPACE_SORT;
  };
  /** Summaries in the chosen order (the online count is live, so ordering happens here, not in SQL). */
  const ranked = (list: ReturnType<typeof summary>[], sort: SubspaceSort, limit = Infinity) => sortSubspaces(list, sort).slice(0, limit);

  const ownedRow = (user: User, id: string): SubspaceRow => {
    const row = db.subspaceRow(id);
    if (!row) throw new HttpError(404, 'roomNotFound');
    if (row.ownerId !== user.id && !isStaff(user)) throw new HttpError(403, 'forbidden');
    return row;
  };

  const guestbookDraft = z.object({
    text: z.string().max(LIMITS.maxGuestbookText),
    portrait: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    drawing: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    link: z.string().max(40).nullable(),
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x');
    const parts = url.pathname.split('/').filter(Boolean).slice(1); // drop "api"
    const method = req.method ?? 'GET';
    const ip = clientIp(req, SERVER.trustProxy);
    // The limits count an IPv6 subscriber as one address; bans and the account keep the address as it is.
    const ipKey = limitKey(ip);

    // ── info ──
    if (parts[0] === 'info' && method === 'GET') {
      const stats = db.stats();
      // online: accounts inside any subspace now (the subspace menu shows it next to the count of all subspaces).
      return send(res, 200, { app: 'anti-void', version: APP_VERSION, proto: PROTOCOL_VERSION, started: STARTED, rooms: rooms.size, online: rooms.playersOnline, ...stats, logins: { telegram: telegramBot, google: google.on } });
    }

    // ── auth ──
    if (parts[0] === 'auth') {
      // The hint a player left for themselves, shown on the login screen once their name is typed.
      if (parts[1] === 'hint' && method === 'GET') {
        if (!hintLimiter.allow(ipKey)) throw new HttpError(429, 'tooMany');
        const username = normalizeUsername(url.searchParams.get('username') ?? '');
        return send(res, 200, { hint: username ? db.passwordHint(username) : null });
      }
      // Google sends the player back here. Whatever happens, they land in the game with a word about it.
      if (parts[1] === 'google' && parts[2] === 'callback' && method === 'GET') {
        const pending = google.take(url.searchParams.get('state') ?? '');
        const code = url.searchParams.get('code');
        if (!pending) return redirect(res, '/?login=expired');
        if (!code) return redirect(res, '/?login=cancelled');
        const sub = await google.finish(code, pending);
        if (!sub) return redirect(res, '/?login=failed');
        if (pending.intent.mode === 'link') {
          const owner = db.user(pending.intent.userId);
          if (!owner) return redirect(res, '/?login=failed');
          return redirect(res, db.linkLogin(owner.id, 'google', sub) === 'ok' ? '/?login=linked' : '/?login=taken');
        }
        const user = db.userByLogin('google', sub);
        if (!user) return redirect(res, '/?login=notLinked');
        return redirect(res, `/?login=${handoff.put(user.id)}`);
      }
      if (method !== 'POST') throw new HttpError(405, 'invalid');
      if (parts[1] === 'logout') {
        const token = bearer(req);
        if (token) db.deleteSession(token);
        return send(res, 200, { ok: true });
      }
      if (!authLimiter.allow(ipKey)) throw new HttpError(429, 'tooMany');
      // «Войти через Telegram»: the widget's signed data; only an account it was tied to opens.
      if (parts[1] === 'telegram' && !parts[2]) {
        if (!outside.telegramToken) throw new HttpError(404, 'notFound');
        const { data } = await readJson(req, z.object({ data: telegramDataSchema }), 8 * 1024);
        const id = checkTelegram(data, outside.telegramToken);
        if (!id) throw new HttpError(401, 'loginFailed');
        const user = db.userByLogin('telegram', id);
        if (!user) throw new HttpError(404, 'notLinked');
        return send(res, 200, signIn(user, ip));
      }
      // «Войти через Google»: where to send the player.
      if (parts[1] === 'google' && parts[2] === 'start') {
        if (!google.on) throw new HttpError(404, 'notFound');
        return send(res, 200, { url: google.start({ mode: 'login' }, siteOrigin(req)) });
      }
      // The page trades the one-time code from Google's return for the session.
      if (parts[1] === 'exchange') {
        const { code } = await readJson(req, z.object({ code: z.string().max(64) }), 1024);
        const userId = handoff.take(code);
        const user = userId ? db.user(userId) : null;
        if (!user) throw new HttpError(401, 'loginFailed');
        return send(res, 200, signIn(user, ip));
      }
      // A banned player's one appeal per ban: it lands in «Поддержка» marked as such.
      if (parts[1] === 'appeal') {
        const appeal = await readJson(req, credentials.extend({ text: z.string().trim().min(1).max(REPORT_TEXT_MAX) }));
        const appealName = normalizeUsername(appeal.username) ?? '';
        if (guessingStopped(appealName, ipKey)) throw new HttpError(429, 'tooFast');
        const who = await db.checkLogin(appealName, appeal.password);
        if (!who) {
          nameFails.allow(appealName);
          throw new HttpError(401, 'badLogin');
        }
        const ban = db.activeBan(who.id);
        if (!ban) throw new HttpError(400, 'invalid');
        if (db.banAppealed(who.id)) throw new HttpError(409, 'appealUsed');
        db.reportAdd(who, 'support', `[Обжалование бана: ${ban.reason}] ${appeal.text}`, { kind: 'support' }, 'support');
        db.markBanAppealed(who.id);
        return send(res, 200, { ok: true });
      }
      const body = await readJson(req, credentials);
      const username = normalizeUsername(body.username);
      if (!username) throw new HttpError(400, 'badUsername');
      if (parts[1] === 'register') {
        if (!SERVER.openRegistration) throw new HttpError(403, 'registrationClosed');
        if (passwordLevel(body.password, username) === 'weak') throw new HttpError(400, 'weakPassword');
        const ipBan = db.ipBan(ip);
        if (ipBan) throw new HttpError(403, 'accountBanned', banInfo(ipBan));
        // The two ticks of the form: no account is made without them.
        if (body.consent !== CONSENT_VERSION) throw new HttpError(400, 'consentNeeded');
        const user = await db.createUser(username, body.password);
        if (!user) throw new HttpError(409, 'usernameTaken');
        db.acceptConsent(user.id, CONSENT_VERSION);
        db.recordIp(user.id, ip);
        // «Мне есть 14 / мне есть 18» of the registration form.
        if (body.age) db.setAge(user.id, body.age);
        if (signupNotify) notifyNewSignup(signupNotify, user.username);
        return send(res, 200, { token: db.createSession(user.id), user: withPerms(db.user(user.id) ?? user) });
      }
      if (parts[1] === 'login') {
        if (guessingStopped(username, ipKey)) throw new HttpError(429, 'tooFast');
        const user = await db.checkLogin(username, body.password);
        if (!user) {
          nameFails.allow(username);
          throw new HttpError(401, 'badLogin');
        }
        return send(res, 200, signIn(user, ip));
      }
      throw new HttpError(404, 'notFound');
    }

    // ── on the site: the client's beat while its tab is on screen, ?away=1 when it hides ──
    if (parts[0] === 'me' && parts[1] === 'here' && !parts[2] && method === 'POST') {
      const user = requireUser(req);
      if (url.searchParams.get('away') === '1') presence.away(user.id);
      else presence.beat(user.id);
      return send(res, 200, { ok: true });
    }

    // ── me ──
    if (parts[0] === 'me') {
      // Before the consent: only who you are, the consent itself and deleting the account (withdrawing it).
      const early = (method === 'GET' && !parts[1]) || (method === 'POST' && (parts[1] === 'consent' || parts[1] === 'delete') && !parts[2]);
      const user = requireUser(req, early);
      if (method === 'GET' && !parts[1]) return send(res, 200, { user: withPerms(user) });
      // «Принимаю» in the consent window: this edition of «Правила» + «Согласие».
      if (method === 'POST' && parts[1] === 'consent' && !parts[2]) {
        const body = await readJson(req, z.object({ version: z.number().int() }));
        if (body.version !== CONSENT_VERSION) throw new HttpError(409, 'consentOld');
        db.acceptConsent(user.id, CONSENT_VERSION);
        return send(res, 200, { user: withPerms(db.user(user.id)!) });
      }
      if (parts[1] === 'stickers') {
        if (method === 'GET' && parts[2] === 'archive') return send(res, 200, { stickers: db.stickerArchive(user.id) });
        if (method === 'PUT' && !parts[2]) {
          unlessShut(user.id, 'drawings');
          const changes = await readJson(req, stickerChangesSchema);
          if (!db.applyStickerChanges(user.id, changes)) throw new HttpError(400, 'tooMany');
          return send(res, 200, { stickers: db.stickers(user.id) });
        }
      }
      // «Мне есть 14 / мне есть 18»: the player's own word, changed whenever they like.
      if (method === 'PUT' && parts[1] === 'age' && !parts[2]) {
        const body = await readJson(req, z.object({ age: ageSchema }));
        db.setAge(user.id, body.age);
        return send(res, 200, { user: withPerms(db.user(user.id)!) });
      }
      if (method === 'PUT' && parts[1] === 'profile') {
        const profile = await readJson(req, profileSchema, 64 * 1024);
        // Pictures are uploaded before the profile that shows them.
        for (const a of profileAssetIds(profile)) if (!(await assets.has(a))) throw new HttpError(400, 'invalid');
        // A showcase holds only the player's own subspaces and those they co-edit.
        for (const b of profile.blocks) if (b.type === 'rooms') b.rooms = b.rooms.filter((r) => db.canShowcase(user.id, r.id));
        // A stage holds only the player's own Матии.
        const own = new Set(db.listMatias(user.id).map((m) => m.character.id));
        for (const b of profile.blocks) if (b.type === 'matias') b.matias = b.matias.filter((m) => own.has(m.id));
        db.saveProfile(user.id, profile);
        return send(res, 200, { profile });
      }
      if (method === 'GET' && parts[1] === 'notices') {
        db.syncBadges(user);
        return send(res, 200, { badges: db.badgeViews(user.id, true), renamed: db.takeRenameNotices(user.id), staff: db.noticesPending(user.id), mustRename: db.mustRename(user.id), username: user.username, now: Date.now(), seasonShift: seasonShiftMs() });
      }
      // A badge's award scene has played.
      if (method === 'POST' && parts[1] === 'badges' && parts[2] && parts[3] === 'seen') {
        db.markBadgeSeen(user.id, parts[2]);
        return send(res, 200, { ok: true });
      }
      if (method === 'POST' && parts[1] === 'notices' && parts[2] && parts[3] === 'seen') {
        db.noticeSeen(user.id, parts[2]);
        return send(res, 200, { ok: true });
      }
      // The new name a player must choose after the staff took theirs away.
      if (method === 'POST' && parts[1] === 'username-forced') {
        if (!db.mustRename(user.id)) throw new HttpError(400, 'invalid');
        const body = await readJson(req, z.object({ username: z.string().max(64) }));
        const username = normalizeUsername(body.username);
        if (!username) throw new HttpError(400, 'badUsername');
        if (!db.renameUser(user.id, username)) throw new HttpError(409, 'usernameTaken');
        db.setMustRename(user.id, false);
        return send(res, 200, { user: withPerms(db.user(user.id)!) });
      }
      if (method === 'POST' && parts[1] === 'password') {
        if (!authLimiter.allow(ipKey)) throw new HttpError(429, 'tooMany');
        const body = await readJson(req, z.object({ current: z.string().max(200), next: z.string().max(200), logoutOthers: z.boolean() }));
        if (!(await db.checkPassword(user.id, body.current))) throw new HttpError(403, 'badPassword');
        if (passwordLevel(body.next, user.username) === 'weak') throw new HttpError(400, 'weakPassword');
        await db.setPassword(user.id, body.next);
        if (body.logoutOthers) db.deleteSessions(user.id, bearer(req));
        return send(res, 200, { ok: true });
      }
      if (method === 'GET' && parts[1] === 'storage') {
        // Аккаунт's memory meter: bytes counted against the limit; no limit (staff) is null.
        const limit = storageQuota(user);
        return send(res, 200, { used: await storageUsed(db, assets, user.id), limit: limit === Infinity ? null : limit });
      }
      if (parts[1] === 'hint') {
        if (method === 'GET') return send(res, 200, { hint: db.passwordHint(user.username) });
        if (method === 'PUT') {
          if (!authLimiter.allow(ipKey)) throw new HttpError(429, 'tooMany');
          const body = await readJson(req, z.object({ hint: z.string().max(PASSWORD_HINT_MAX * 2) }));
          const hint = body.hint.trim().replace(/\s+/g, ' ');
          if ([...hint].length > PASSWORD_HINT_MAX) throw new HttpError(400, 'invalid');
          if (hint && (await db.hintHoldsPassword(user.id, hint))) throw new HttpError(400, 'hintHoldsPassword');
          db.setPasswordHint(user.id, hint || null);
          return send(res, 200, { hint: hint || null });
        }
      }
      if (method === 'POST' && parts[1] === 'username') {
        if (!authLimiter.allow(ipKey)) throw new HttpError(429, 'tooMany');
        // The admin's rights hang on the name (ADMINS): renaming would drop them and free the name.
        if (user.role === 'admin') throw new HttpError(403, 'forbidden');
        unlessShut(user.id, 'nick');
        const body = await readJson(req, z.object({ username: z.string().max(64), password: z.string().max(200) }));
        if (!(await db.checkPassword(user.id, body.password))) throw new HttpError(403, 'badPassword');
        const username = normalizeUsername(body.username);
        if (!username) throw new HttpError(400, 'badUsername');
        if (username !== user.username && !db.renameUser(user.id, username)) throw new HttpError(409, 'usernameTaken');
        return send(res, 200, { user: db.user(user.id) });
      }
      // «Привязать Telegram / Google» in «Аккаунт»: with the password, so a stolen session cannot tie a stranger's account.
      if (parts[1] === 'logins' && isLoginProvider(parts[2] ?? '') && !parts[3]) {
        const provider = parts[2] as 'telegram' | 'google';
        if (method === 'DELETE') return send(res, 200, { ok: db.unlinkLogin(user.id, provider), user: withPerms(db.user(user.id)!) });
        if (method !== 'POST') throw new HttpError(405, 'invalid');
        if (!authLimiter.allow(ipKey)) throw new HttpError(429, 'tooMany');
        if (provider === 'telegram') {
          if (!outside.telegramToken) throw new HttpError(404, 'notFound');
          const body = await readJson(req, z.object({ password: z.string().max(200), data: telegramDataSchema }), 8 * 1024);
          if (!(await db.checkPassword(user.id, body.password))) throw new HttpError(403, 'badPassword');
          const id = checkTelegram(body.data, outside.telegramToken);
          if (!id) throw new HttpError(401, 'loginFailed');
          if (db.linkLogin(user.id, 'telegram', id) === 'taken') throw new HttpError(409, 'loginTaken');
          return send(res, 200, { user: withPerms(db.user(user.id)!) });
        }
        if (!google.on) throw new HttpError(404, 'notFound');
        const body = await readJson(req, z.object({ password: z.string().max(200) }), 1024);
        if (!(await db.checkPassword(user.id, body.password))) throw new HttpError(403, 'badPassword');
        return send(res, 200, { url: google.start({ mode: 'link', userId: user.id }, siteOrigin(req)) });
      }
      // «Удалить аккаунт»: signed out everywhere now, erased in 30 days unless the owner signs in before.
      if (method === 'POST' && parts[1] === 'delete' && !parts[2]) {
        if (!authLimiter.allow(ipKey)) throw new HttpError(429, 'tooMany');
        // The admin's account holds the site (and takes everyone's subspaces): it is not deleted from the game.
        if (user.role === 'admin') throw new HttpError(403, 'forbidden');
        const body = await readJson(req, z.object({ password: z.string().max(200) }));
        if (!(await db.checkPassword(user.id, body.password))) throw new HttpError(403, 'badPassword');
        const deleteAt = db.requestDeletion(user.id);
        rooms.kickEverywhere(user.id);
        console.log(`[account] @${user.username} asked to delete the account (erased ${new Date(deleteAt).toISOString().slice(0, 10)} unless they sign in)`);
        return send(res, 200, { deleteAt });
      }
      if (method === 'POST' && parts[1] === 'logout-all') {
        db.deleteSessions(user.id);
        return send(res, 200, { ok: true });
      }
      if (method === 'PUT') {
        const body = await readJson(req, z.object({ activeMatiaId: z.string().max(64).nullable() }));
        db.setActiveMatia(user.id, body.activeMatiaId);
        return send(res, 200, { user: db.user(user.id) });
      }
    }

    // ── Матии ──
    if (parts[0] === 'matias') {
      const user = requireUser(req);
      if (method === 'GET' && !parts[1]) return send(res, 200, { matias: db.listMatias(user.id) });
      if (method === 'PUT' && parts[1]) {
        const body = await readJson(req, z.object({ character: characterSchema }), 2 * 1024 * 1024);
        if (body.character.id !== parts[1]) throw new HttpError(400, 'invalid');
        const exists = db.listMatias(user.id).some((m) => m.character.id === parts[1]);
        if (!exists && db.countMatias(user.id) >= SERVER.maxMatiasPerUser) throw new HttpError(403, 'tooManyMatias');
        db.saveMatia(user.id, body.character);
        return send(res, 200, { ok: true });
      }
      if (method === 'DELETE' && parts[1]) {
        db.deleteMatia(user.id, parts[1]);
        if (user.activeMatiaId === parts[1]) db.setActiveMatia(user.id, null);
        return send(res, 200, { ok: true });
      }
    }

    // ── own temperaments («Мои темпераменты»): an account's library, worn by any of its Матии ──
    if (parts[0] === 'tempers') {
      const user = requireUser(req);
      if (method === 'GET' && !parts[1]) return send(res, 200, { tempers: db.listTempers(user.id) });
      if (method === 'PUT' && parts[1]) {
        const body = await readJson(req, z.object({ temper: animationProfileSchema }), 256 * 1024);
        if (body.temper.id !== parts[1] || !OWN_TEMPER_ID.test(parts[1])) throw new HttpError(400, 'invalid');
        if (body.temper.name.ru.length > TEMPER_NAME_MAX || body.temper.name.en.length > TEMPER_NAME_MAX) throw new HttpError(400, 'invalid');
        if (!db.hasTemper(user.id, parts[1]) && db.countTempers(user.id) >= TEMPER_LIBRARY_MAX) throw new HttpError(403, 'tooManyTempers');
        db.saveTemper(user.id, body.temper);
        return send(res, 200, { ok: true });
      }
      if (method === 'DELETE' && parts[1]) {
        db.deleteTemper(user.id, parts[1]);
        return send(res, 200, { ok: true });
      }
    }

    // ── assets (content-addressed; reading needs no account, writing does) ──
    if (parts[0] === 'assets' && parts[1]) {
      const id = parts[1];
      if (!/^[0-9a-f]{64}$/.test(id)) throw new HttpError(400, 'invalid');
      if (method === 'GET' || method === 'HEAD') {
        const asset = await assets.locate(id);
        if (!asset) throw new HttpError(404, 'notFound');
        // Content-addressed: the id is the content hash, so it is the ETag too.
        const etag = `"${id}"`;
        // An upload is somebody's bytes under a type they named: it is never a page of the game. The
        // browser must not guess a type, a file opened by its address runs nothing and has no access
        // to the site (sandbox), and anything but a plain picture, sound or font is a download.
        const mime = storedAssetMime(asset.mime);
        const headers: Record<string, string> = {
          'Cache-Control': 'public, max-age=31536000, immutable',
          ETag: etag,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          ...(assetIsInert(mime) ? {} : { 'Content-Disposition': 'attachment' }),
        };
        const match = req.headers['if-none-match'];
        if (match && match.split(',').some((t) => t.trim().replace(/^W\//, '') === etag || t.trim() === '*')) return void res.writeHead(304, headers).end();
        res.writeHead(200, { ...headers, 'Content-Type': mime, 'Content-Length': asset.size });
        if (method === 'HEAD') return void res.end();
        return streamFile(asset.file, res);
      }
      if (method === 'PUT') {
        const user = requireUser(req);
        if (await assets.has(id)) return send(res, 200, { ok: true });
        const bytes = await readBody(req, MAX_ASSET_BYTES);
        if (createHash('sha256').update(bytes).digest('hex') !== id) throw new HttpError(400, 'checksum');
        const mime = String(req.headers['content-type'] ?? 'application/octet-stream').split(';')[0]!;
        if (!/^(image|audio)\//.test(mime) && !/^font\/(ttf|otf|woff2?)$/.test(mime)) throw new HttpError(415, 'unsupported');
        if (mime.startsWith('font/') && bytes.length > MAX_FONT_BYTES) throw new HttpError(413, 'tooLarge');
        const problem = await uploadProblem(db, assets, user, mime, bytes.length);
        if (problem) throw new HttpError(413, problem.code, problem);
        await assets.put(id, mime, new Uint8Array(bytes));
        return send(res, 200, { ok: true });
      }
    }

    // ── the New Year 2027 gift event (server/ny2027.ts) ──
    if (parts[0] === 'event' && parts[1] === 'ny2027' && parts[2] !== 'photo') {
      const user = requireUser(req);
      if (!parts[2] && method === 'GET') return send(res, 200, gifts.state(user.id));
      // a gift caught on the home screen (it jumps into the «Серфинг сабспейсов» button)
      if (parts[2] === 'home' && !parts[3] && method === 'POST') {
        const body = await readJson(req, giftHomeSchema);
        return send(res, 200, giftDo(() => gifts.catchAtHome(user.id, body.gift)));
      }
      // start over: only on a local test server (its season clock may be moved, SEASON_SHIFT)
      if (parts[2] === 'reset' && !parts[3] && method === 'POST') {
        if (!SEASON_TEST_SERVER) throw new HttpError(404, 'notFound');
        gifts.reset(user.id);
        return send(res, 200, gifts.state(user.id));
      }
    }

    // ── the New Year 2027 group photo (server/groupPhoto.ts) ──
    if (parts[0] === 'event' && parts[1] === 'ny2027' && parts[2] === 'photo') {
      const user = requireUser(req);
      if (!parts[3] && method === 'GET') {
        const raw = url.searchParams.get('since');
        const since = raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
        const state = photo.state(user.id, since, user.role === 'admin');
        return send(res, 200, state ?? { same: true, rev: since });
      }
      if (parts[3] === 'me' && !parts[4] && method === 'PUT') {
        const body = await readJson(req, photoPutSchema);
        const version = photoDo(() => photo.put(user.id, body, user.role === 'admin'));
        return send(res, 200, { version });
      }
      if (parts[3] === 'me' && !parts[4] && method === 'DELETE') {
        photoDo(() => photo.remove(user.id, user.role === 'admin'));
        return send(res, 200, { ok: true });
      }
      // The admin's: the copy of the room, the camera, the final picture.
      if (user.role !== 'admin') throw new HttpError(403, 'forbidden');
      if (parts[3] === 'scene' && !parts[4] && method === 'POST') {
        photoDo(() => photo.takeScene());
        console.log(`[photo] @${user.username} copied the room for the group photo`);
        return send(res, 200, { ok: true });
      }
      if (parts[3] === 'camera' && !parts[4] && method === 'PUT') {
        const camera = await readJson(req, photoCameraSchema);
        photoDo(() => photo.setCamera(camera));
        return send(res, 200, { ok: true });
      }
      if (parts[3] === 'backdrop' && !parts[4] && method === 'PUT') {
        const body = await readJson(req, photoBackdropSchema);
        if (!(await assets.has(body.image))) throw new HttpError(400, 'invalid');
        photoDo(() => photo.setBackdrop(body));
        return send(res, 200, { ok: true });
      }
      if (parts[3] === 'final' && !parts[4] && method === 'PUT') {
        const body = await readJson(req, z.object({ image: z.string().regex(/^[0-9a-f]{64}$/) }));
        if (!(await assets.has(body.image))) throw new HttpError(400, 'invalid');
        photoDo(() => photo.setFinalImage(body.image));
        return send(res, 200, { ok: true });
      }
      throw new HttpError(404, 'notFound');
    }

    // ── profiles (signed-in players only) ──
    if (parts[0] === 'badges' && parts[1] === 'signs' && method === 'GET') {
      requireUser(req);
      return send(res, 200, { signs: db.roleSigns() });
    }
    // The badges the players in a room chose for the Tab list (?users=a,b,c).
    if (parts[0] === 'badges' && parts[1] === 'tab' && method === 'GET') {
      requireUser(req);
      const names = (url.searchParams.get('users') ?? '').split(',').map((n) => n.trim().toLowerCase()).filter(Boolean).slice(0, PRELOAD_MAX);
      return send(res, 200, { badges: db.tabBadges(names) });
    }

    if (parts[0] === 'users' && parts[1] && parts[2] === 'profile' && method === 'GET') {
      requireUser(req);
      const owner = db.userByName(decodePart(parts[1]).replace(/^@+/, '').toLowerCase());
      // An account waiting to be erased is not shown any more.
      if (!owner || owner.deleteAt) throw new HttpError(404, 'notFound');
      const viewer = requireUser(req);
      const profile = db.profile(owner.id);
      const shown: ProfileView['rooms'] = {};
      for (const r of db.showcaseRows(profileRoomIds(profile), viewer.id, isAdult(viewer) || isStaff(viewer))) {
        shown[r.id] = { id: r.id, handle: r.handle, name: r.name, owner: r.ownerName, cover: r.cover, visits: r.visits, drawings: r.drawings, online: rooms.online(r.id) };
      }
      const wanted = new Set(profileMatiaIds(profile));
      const staged: ProfileView['matias'] = {};
      for (const m of db.listMatias(owner.id)) if (wanted.has(m.character.id)) staged[m.character.id] = m.character;
      db.syncBadges(owner);
      const ownBadges = db.badgeViews(owner.id);
      const onPlate = new Set(hangingIds(profile.badgeBoard, ownBadges.map((b) => b.id)));
      const view: ProfileView = {
        username: owner.username,
        createdAt: owner.createdAt,
        role: owner.role,
        matia: db.activeMatia(owner.id),
        profile,
        rooms: shown,
        matias: staged,
        activeMatiaId: owner.activeMatiaId,
        stickers: db.stickers(owner.id),
        stats: db.profileStats(owner.id),
        // The owner sees everything (to choose what to hide); others only what is shown.
        achievements: db.playerAchievements(owner.id).filter((a) => owner.id === viewer.id || (profile.blocks.some((b) => b.type === 'achievements') && !achievementHidden(profile, a))),
        badges: owner.id === viewer.id ? ownBadges : ownBadges.filter((b) => onPlate.has(b.id)),
      };
      return send(res, 200, view);
    }

    // ── «Поддержать игру» ──
    // The wall is open to anyone, signed in or not: ЮKassa's moderator looks at it too.
    if (parts[0] === 'support' && parts[1] === 'wall' && !parts[2] && method === 'GET') {
      return send(res, 200, { stickers: db.supportWall(), payments: paymentMode() });
    }
    // Staff takes a sticker off the wall (the money and the badge stay, as the offer says).
    if (parts[0] === 'support' && parts[1] === 'wall' && parts[2] && method === 'DELETE') {
      const staff = requireStaff(req);
      need(staff, 'guestbook');
      if (!db.supportStickerRemove(parts[2])) throw new HttpError(404, 'notFound');
      db.auditAdd(staff, 'supportSticker', `@${db.user(db.supportOrderUser(parts[2]) ?? '')?.username ?? '?'}`, `sticker ${parts[2]}`);
      return send(res, 200, { ok: true });
    }
    // «Оплатить»: the order, then where to pay (ЮKassa), or paid at once on a demo server.
    if (parts[0] === 'support' && parts[1] === 'orders' && !parts[2] && method === 'POST') {
      const user = requireUser(req);
      const draft = await readJson(req, supportOrderSchema);
      const mode = paymentMode();
      // A sticker the author gave: paid already, so it goes on whatever the payments are.
      if (draft.grant && !draft.sticker) throw new HttpError(400, 'invalid');
      if (mode === 'off' && !draft.grant) throw new HttpError(503, 'paymentsOff');
      if (draft.sticker) {
        if (!(await assets.has(draft.sticker.drawing))) throw new HttpError(400, 'invalid');
        const wall = db.supportWall();
        // Only what is drawn counts: see-through corners may lie on each other.
        const mask = draft.sticker.mask ?? null;
        if (overlapsSticker({ ...draft.sticker.spot, mask }, wall)) throw new HttpError(409, 'spotTaken');
        // On a phone's wall too, against the stickers that have a spot there.
        const phones = wall.flatMap((s) => (s.phone ? [phoneApart(s.phone, s.mask)] : []));
        if (overlapsSticker(phoneApart(draft.sticker.phone, mask), phones, PHONE_STICKER_WIDTH)) throw new HttpError(409, 'spotTaken');
      }
      if (draft.grant) {
        const id = db.supportGrantUse(draft.grant, user.id, draft);
        if (!id) throw new HttpError(404, 'notFound');
        return send(res, 200, { id, paid: true });
      }
      const id = db.supportOrderAdd(user.id, draft);
      if (mode === 'demo') {
        db.supportOrderPaid(id);
        return send(res, 200, { id, paid: true });
      }
      try {
        const payment = await createPayment({ orderId: id, amount: draft.amount, description: `Стикер поддержки Анти-пустоты, ${draft.amount} ₽`, returnUrl: `${outside.publicUrl ?? siteOrigin(req)}/support?order=${id}` });
        db.supportOrderSetPayment(id, payment.id);
        return send(res, 200, { id, paid: false, confirmationUrl: payment.confirmation?.confirmation_url ?? null });
      } catch (err) {
        console.warn('[support] payment', err);
        db.supportOrderCancel(id);
        throw new HttpError(502, 'paymentFailed');
      }
    }
    // A sticker the author gave you, waiting to be put on the wall (the oldest, if several).
    if (parts[0] === 'support' && parts[1] === 'grant' && !parts[2] && method === 'GET') {
      const user = requireUser(req);
      const g = db.supportGrants(user.id)[0];
      return send(res, 200, { grant: g ? { id: g.id, amount: g.amount } : null });
    }
    // Back from ЮKassa: how the order stands (asked again from ЮKassa while it waits).
    if (parts[0] === 'support' && parts[1] === 'orders' && parts[2] && method === 'GET') {
      const user = requireUser(req);
      if (db.supportOrderUser(parts[2]) !== user.id) throw new HttpError(404, 'notFound');
      const order = db.supportOrders().find((o) => o.id === parts[2]);
      return send(res, 200, { paid: !!order });
    }
    // ЮKassa's notification: never believed as sent, the payment is asked for again by its id.
    if (parts[0] === 'yookassa' && method === 'POST') {
      const body = await readJson(req, z.object({ event: z.string().max(64), object: z.object({ id: z.string().max(64) }).passthrough() }).passthrough());
      if (paymentMode() !== 'live') return send(res, 200, { ok: true });
      const order = db.supportOrderByPayment(body.object.id);
      if (!order) return send(res, 200, { ok: true });
      const payment = await getPayment(body.object.id);
      if (payment.status === 'succeeded' && payment.metadata?.orderId === order.id && Number(payment.amount.value) === order.amount && payment.amount.currency === 'RUB') db.supportOrderPaid(order.id);
      else if (payment.status === 'canceled') db.supportOrderCancel(order.id);
      return send(res, 200, { ok: true });
    }
    // The author's list: who paid and still waits for «Благодарность».
    if (parts[0] === 'admin' && parts[1] === 'support' && !parts[2] && method === 'GET') {
      const staff = requireStaff(req);
      if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
      return send(res, 200, { orders: db.supportOrders(), waiting: db.supportWaiting(), grants: db.supportGrants() });
    }
    // «Уже есть»: the player has the badge from before; off the waiting list without giving it again.
    if (parts[0] === 'admin' && parts[1] === 'support' && parts[2] === 'given' && method === 'POST') {
      const staff = requireStaff(req);
      if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
      const body = await readJson(req, z.object({ username: z.string().max(64) }));
      const who = db.userByName(body.username.replace(/^@+/, '').toLowerCase());
      if (!who) throw new HttpError(404, 'notFound');
      db.supportBadgeGiven(who.id);
      db.auditAdd(staff, 'supportBadgeGiven', `@${who.username}`, '');
      return send(res, 200, { ok: true });
    }

    // «Выдать стикер»: the money came but the sticker did not (a slip, a lost payment); the player puts it on at /support.
    if (parts[0] === 'admin' && parts[1] === 'support' && parts[2] === 'grants' && !parts[3] && method === 'POST') {
      const staff = requireStaff(req);
      if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
      const body = await readJson(req, z.object({ username: z.string().max(64), amount: supportOrderSchema.shape.amount, badge: z.boolean() }));
      const who = db.userByName(body.username.replace(/^@+/, '').toLowerCase());
      if (!who) throw new HttpError(404, 'notFound');
      const id = db.supportGrantAdd(who.id, body.amount, body.badge);
      db.auditAdd(staff, 'supportGrant', `@${who.username}`, `${body.amount} ₽${body.badge ? ', +badge' : ''}`);
      return send(res, 200, { id });
    }
    if (parts[0] === 'admin' && parts[1] === 'support' && parts[2] === 'grants' && parts[3] && method === 'DELETE') {
      const staff = requireStaff(req);
      if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
      const g = db.supportGrants().find((x) => x.id === parts[3]);
      if (!g || !db.supportGrantRevoke(g.id)) throw new HttpError(404, 'notFound');
      db.auditAdd(staff, 'supportGrantRevoke', `@${g.username}`, `${g.amount} ₽`);
      return send(res, 200, { ok: true });
    }

    // ── stickers on a profile ──
    if (parts[0] === 'users' && parts[1] && parts[2] === 'stickers') {
      const user = requireUser(req);
      const owner = db.userByName(decodePart(parts[1]).replace(/^@+/, '').toLowerCase());
      if (!owner) throw new HttpError(404, 'notFound');
      const own = owner.id === user.id;
      if (method === 'POST' && !parts[3]) {
        const draft = await readJson(req, stickerDraftSchema);
        if (!own && !db.profile(owner.id).stickers.open) throw new HttpError(403, 'closed');
        const last = db.stickerLastPost(owner.id, user.id);
        if (!own && !isStaff(user) && last !== null && Date.now() - last < STICKER_COOLDOWN_MS) throw new HttpError(429, 'tooFast', { retryAt: last + STICKER_COOLDOWN_MS });
        if (!(await assets.has(draft.drawing))) throw new HttpError(400, 'invalid');
        const me = db.listMatias(user.id).find((m) => m.character.id === user.activeMatiaId)?.character;
        const sticker: Sticker = {
          id: newServerId('st_'),
          authorId: user.id,
          username: user.username,
          matiaName: me?.name ?? '',
          drawing: draft.drawing,
          caption: draft.caption,
          style: draft.style,
          place: draft.place,
          pinned: false,
          createdAt: new Date().toISOString(),
        };
        const archived = db.addSticker(owner.id, sticker);
        return send(res, 200, { sticker, archived });
      }
      if (method === 'DELETE' && parts[3]) {
        const sticker = db.sticker(owner.id, parts[3]);
        if (!sticker) throw new HttpError(404, 'notFound');
        if (!own && sticker.authorId !== user.id) {
          if (!isStaff(user)) throw new HttpError(403, 'forbidden');
          need(user, 'guestbook');
          db.auditAdd(user, 'sticker', `@${owner.username}`, `sticker ${sticker.id}`);
        }
        db.removeSticker(owner.id, sticker.id);
        return send(res, 200, { ok: true });
      }
    }

    // ── the tutorial: Церетэл's kiss on the player's own profile (his real account, his one picture) ──
    if (parts[0] === 'tutorial' && parts[1] === 'kiss' && method === 'POST') {
      const user = requireUser(req);
      const body = await readJson(req, z.object({ lang: z.enum(['ru', 'en']) }));
      const guide = db.userByName(GUIDE_USERNAME);
      if (!guide || guide.id === user.id) throw new HttpError(404, 'notFound');
      // One at a time: while one of his hangs (or lies in the archive) there, no second.
      if (db.stickerLastPost(user.id, guide.id) !== null) return send(res, 200, { sticker: null, archived: [] });
      if (!(await assets.has(KISS_DRAWING))) throw new HttpError(400, 'invalid');
      const matia = db.listMatias(guide.id).find((m) => m.character.id === guide.activeMatiaId)?.character;
      const sticker: Sticker = {
        id: newServerId('st_'),
        authorId: guide.id,
        username: guide.username,
        matiaName: matia?.name ?? '',
        drawing: KISS_DRAWING,
        caption: KISS_CAPTION[body.lang],
        style: 'cut',
        place: KISS_PLACE,
        pinned: false,
        createdAt: new Date().toISOString(),
      };
      const archived = db.addSticker(user.id, sticker);
      return send(res, 200, { sticker, archived });
    }

    // ── the tutorial gone through to the end: its badge ──
    if (parts[0] === 'tutorial' && parts[1] === 'done' && method === 'POST') {
      const user = requireUser(req);
      db.tutorialBadge(user.id);
      return send(res, 200, { ok: true });
    }

    // ── the admin's timed notifications for this player (the «#?!» circle on the home screen) ──
    // ── the same notifications as pushes on this device («Присылать уведомления на устройство») ──
    if (parts[0] === 'push' && parts[1] === 'key' && !parts[2] && method === 'GET') return send(res, 200, { key: push().publicKey });
    if (parts[0] === 'push' && parts[1] === 'subscribe' && !parts[2] && method === 'POST') {
      const user = requireUser(req);
      db.addPushSub(user.id, await readJson(req, pushSubscriptionSchema, 4096), PUSH_DEVICES_MAX);
      return send(res, 200, { ok: true });
    }
    if (parts[0] === 'push' && parts[1] === 'unsubscribe' && !parts[2] && method === 'POST') {
      const user = requireUser(req);
      db.dropPushSub((await readJson(req, z.object({ endpoint: z.string().max(1000) }), 4096)).endpoint, user.id);
      return send(res, 200, { ok: true });
    }

    if (parts[0] === 'notifications' && !parts[1] && method === 'GET') {
      const user = requireUser(req);
      return send(res, 200, { notices: db.noticesFor(user.id) });
    }

    // ── anti-void.ru/@name: a player or a subspace ──
    if (parts[0] === 'resolve' && parts[1] && method === 'GET') {
      const found = db.resolveName(decodePart(parts[1]));
      if (!found) throw new HttpError(404, 'notFound');
      if (found.kind === 'user') return send(res, 200, found);
      // A subspace's card for the "go in?" question. A closed one shows its name only to whoever may go in.
      const row = db.subspaceRow(found.id);
      if (!row) throw new HttpError(404, 'notFound');
      const viewer = userFromToken(bearer(req));
      const role = viewer?.id === row.ownerId ? 'owner' : viewer && db.memberKinds(row.id, viewer.id).includes('editor') ? 'editor' : 'guest';
      const open = row.access === 'public' || row.access === 'link';
      const insider = role !== 'guest' || (!!viewer && (isStaff(viewer) || db.memberKinds(row.id, viewer.id).includes('whitelist')));
      return send(res, 200, { ...found, room: (open || insider) && mayList(viewer)(row) ? summary(row, role) : null });
    }

    // ── subspaces ──
    if (parts[0] === 'subspaces') {
      if (parts[1] === 'check' && method === 'GET') {
        const handle = normalizeHandle(url.searchParams.get('handle') ?? '');
        return send(res, 200, { handle, available: !!handle && !db.handleTaken(handle) });
      }
      if (parts[1] === 'public' && method === 'GET') {
        return send(res, 200, { subspaces: ranked(db.listPublic().filter(mayList(userFromToken(bearer(req)))).map((r) => summary(r, 'guest')), sortParam(url), PUBLIC_LIST_SIZE) });
      }
      const user = requireUser(req);
      // The pictures of the subspaces the current one leads to, for the game to fetch ahead: only
      // those this player could walk into without a password; music stays out (it is heavy).
      if (parts[1] === 'preload' && method === 'GET') {
        const handles = (url.searchParams.get('h') ?? '').split(',').map(normalizeHandle).filter((h): h is string => !!h).slice(0, PRELOAD_MAX);
        const member = { id: user.id, username: user.username, staff: isStaff(user), adult: isAdult(user) };
        const out: { handle: string; assets: string[] }[] = [];
        for (const handle of new Set(handles)) {
          const live = rooms.live(handle);
          const stored = live ? null : db.loadSubspace(handle);
          const rec = live?.accessRecord ?? stored?.accessRecord;
          const data = live?.state.subspace ?? stored?.subspace;
          if (!rec || !data) continue;
          const id = live?.info.id ?? stored!.id;
          if (!(await admit(rec, member, null, async () => false, rooms.ownerOnline(id))).ok) continue;
          // A heavy room is not fetched ahead: the player is asked before going in, and may not.
          const weight = await weights.of(id, live?.state.subspace);
          if (weight !== null && weight >= HEAVY_ROOM_BYTES) continue;
          const music = new Set(musicAssetIds(data.music));
          out.push({ handle, assets: subspaceAssetIds(data).filter((a) => !music.has(a)) });
        }
        return send(res, 200, { rooms: out });
      }
      // What entering a subspace downloads, for the "heavy room" question: only for one this
      // player could walk into without a password, otherwise null (nothing is told about a closed room).
      if (parts[1] === 'weight' && method === 'GET') {
        const key = (url.searchParams.get('h') ?? '').trim();
        const live = key ? rooms.live(key) : null;
        const stored = live || !key ? null : db.loadSubspace(key);
        const rec = live?.accessRecord ?? stored?.accessRecord;
        if (!rec || !(live || stored)) return send(res, 200, { bytes: null });
        const id = live?.info.id ?? stored!.id;
        const member = { id: user.id, username: user.username, staff: isStaff(user), adult: isAdult(user) };
        if (!(await admit(rec, member, null, async () => false, rooms.ownerOnline(id))).ok) return send(res, 200, { bytes: null });
        return send(res, 200, { bytes: await weights.of(id, live?.state.subspace) });
      }
      // The light scheme of a subspace a Blinkie leads to, for the editor: only one this player
      // could walk into without a password; otherwise null, marked closed when the room is there.
      if (parts[1] === 'scheme' && method === 'GET') {
        const handle = normalizeHandle(url.searchParams.get('h') ?? '');
        const live = handle ? rooms.live(handle) : null;
        const stored = live || !handle ? null : db.loadSubspace(handle);
        const rec = live?.accessRecord ?? stored?.accessRecord;
        const data = live?.state.subspace ?? stored?.subspace;
        if (!rec || !data) return send(res, 200, { scheme: null });
        const member = { id: user.id, username: user.username, staff: isStaff(user), adult: isAdult(user) };
        const ok = (await admit(rec, member, null, async () => false, rooms.ownerOnline(live?.info.id ?? stored!.id))).ok;
        return send(res, 200, ok ? { scheme: roomScheme(data) } : { scheme: null, closed: true });
      }
      if (!parts[1] && method === 'GET') {
        const sort = sortParam(url);
        return send(res, 200, {
          mine: ranked(db.listOwned(user.id).map((r) => summary(r, 'owner')), sort),
          shared: ranked(db.listShared(user.id).filter(mayList(user)).map((r) => summary(r, r.role)), sort),
          // Your own public subspaces are listed too (as yours) — so you see what others see.
          public: ranked(db.listPublic().filter(mayList(user)).map((r) => summary(r, r.ownerId === user.id ? 'owner' : 'guest')), sort, PUBLIC_LIST_SIZE),
        });
      }
      if (!parts[1] && method === 'POST') {
        const body = await readJson(req, z.object({ name: z.string().min(1).max(64), handle: z.string().max(40), subspace: subspaceSchema.nullable() }), 8 * 1024 * 1024);
        const handle = normalizeHandle(body.handle);
        if (!handle) throw new HttpError(400, 'badHandle');
        if (db.countOwned(user.id) >= SERVER.maxSubspacesPerUser) throw new HttpError(403, 'tooManySubspaces');
        if (db.handleTaken(handle)) throw new HttpError(409, 'handleTaken');
        // The server issues the stable id; an imported world keeps its contents, not its id.
        const base = body.subspace ?? createEmptySubspace(body.name);
        const subspace = { ...base, id: newServerId('s_'), name: body.name.trim() };
        const row = db.createSubspace(user.id, handle, subspace);
        if (!row) throw new HttpError(409, 'handleTaken');
        db.grantFirstCreators(user.id);
        db.syncBadges(user);
        return send(res, 200, { subspace: summary(row, 'owner') });
      }
      // A cover picture: set by the owner or a co-editor (staff too), the picture uploaded first.
      if (parts[1] && parts[2] === 'cover' && method === 'PUT') {
        const body = await readJson(req, z.object({ asset: z.string().regex(/^[0-9a-f]{64}$/).nullable() }));
        if (!db.subspaceRow(parts[1])) throw new HttpError(404, 'roomNotFound');
        if (!db.canShowcase(user.id, parts[1]) && !isStaff(user)) throw new HttpError(403, 'forbidden');
        if (body.asset && !(await assets.has(body.asset))) throw new HttpError(400, 'invalid');
        db.setCover(parts[1], body.asset);
        return send(res, 200, { ok: true });
      }
      if (parts[1] && parts[2] === 'data' && method === 'GET') {
        const stored = db.loadSubspace(parts[1]);
        if (!stored) throw new HttpError(404, 'roomNotFound');
        const kinds = db.memberKinds(stored.id, user.id);
        if (stored.ownerId !== user.id && !kinds.includes('editor') && !isStaff(user)) throw new HttpError(403, 'forbidden');
        const live = rooms.open(stored.id);
        return send(res, 200, { subspace: live?.state.subspace ?? stored.subspace, version: live?.state.version ?? stored.version });
      }
      if (parts[1] && !parts[2] && method === 'DELETE') {
        const row = ownedRow(user, parts[1]);
        if (row.ownerId !== user.id) {
          need(user, 'deleteSubspace');
          db.auditAdd(user, 'deleteSubspace', `@${row.handle}`, row.name ?? '');
        }
        rooms.remove(row.id);
        db.deleteSubspace(row.id);
        return send(res, 200, { ok: true });
      }
    }

    // ── notes to the support and complaints about content (any signed-in player) ──
    if (parts[0] === 'reports' && !parts[1] && method === 'POST') {
      const user = requireUser(req);
      const draft = await readJson(req, reportDraftSchema);
      const text = draft.text.trim();
      const ref = draft.ref;
      // A note to the support has to say something; a complaint may be only the flag.
      if (ref.kind === 'support' && !text) throw new HttpError(400, 'invalid');
      if (db.reportsSentSince(user.id, reportGroup(ref.kind), Date.now() - REPORT_WINDOW_MS) >= REPORTS_PER_WINDOW) throw new HttpError(429, 'tooMany');
      let target: ReportTarget;
      let key = ref.kind as string;
      if (ref.kind === 'support') {
        target = { kind: 'support' };
      } else if (ref.kind === 'guestbook') {
        const entry = db.guestbookGet(ref.book, ref.entry);
        if (!entry) throw new HttpError(404, 'notFound');
        if (entry.authorId === user.id) throw new HttpError(400, 'invalid');
        target = { kind: 'guestbook', book: ref.book, entry: entry.id, authorId: entry.authorId, username: entry.username, text: entry.text, drawing: entry.drawing, roomHandle: db.subspaceRow(ref.book)?.handle ?? null };
        key = `guestbook:${ref.book}:${entry.id}`;
      } else if (ref.kind === 'chat') {
        const author = db.user(ref.authorId);
        if (!author || author.id === user.id) throw new HttpError(400, 'invalid');
        // The quote is the complainer's own copy: the staff is told whether a room really heard it lately.
        target = { kind: 'chat', authorId: author.id, username: author.username, text: ref.text, confirmed: rooms.chatSaid(author.id, ref.text), roomHandle: ref.room ? (db.subspaceRow(ref.room)?.handle ?? null) : null };
        key = `chat:${author.id}:${createHash('sha256').update(ref.text).digest('hex').slice(0, 16)}`;
      } else if (ref.kind === 'matia') {
        const owner = db.userByName(normalizeUsername(ref.username) ?? '');
        if (!owner || owner.id === user.id) throw new HttpError(400, 'invalid');
        const matia = db.activeMatia(owner.id);
        target = { kind: 'matia', userId: owner.id, username: owner.username, matiaId: matia?.id ?? null, matiaName: matia?.name ?? '' };
        key = `matia:${owner.id}`;
      } else {
        const row = db.subspaceRow(ref.id);
        if (!row) throw new HttpError(404, 'roomNotFound');
        if (row.ownerId === user.id) throw new HttpError(400, 'invalid');
        target = { kind: 'subspace', id: row.id, handle: row.handle, name: row.name, ownerId: row.ownerId, owner: row.ownerName };
        key = `subspace:${row.id}`;
      }
      // The same complaint twice while the first waits is taken in and filed once.
      db.reportAdd(user, ref.kind, text, target, key);
      return send(res, 200, { ok: true });
    }

    // ── admin (staff) ──
    if (parts[0] === 'admin') {
      const staff = requireStaff(req);
      // Where someone plays: moderators see only public subspaces without a password by name.
      const place = (p: { id: string; handle: string | null; name: string | null; access: SubspaceRow['access'] | null; hasPassword: boolean; lower?: boolean }) =>
        p.lower
          ? { id: null, handle: null, name: null, hidden: false, deleted: false, lower: true }
          : p.handle === null
          ? { id: p.id, handle: null, name: null, hidden: false, deleted: true }
          : staff.role !== 'admin' && (p.access !== 'public' || p.hasPassword)
            ? { id: null, handle: null, name: null, hidden: true, deleted: false }
            : { id: p.id, handle: p.handle, name: p.name, hidden: false, deleted: false };
      if (parts[1] === 'users' && !parts[2] && method === 'GET') {
        need(staff, 'usersView');
        const where = rooms.whereIsEveryone();
        const here = presence.here();
        const users = db.listUsers(url.searchParams.get('q') ?? '').map((u) => {
          const beat = presence.lastBeat(u.id) ?? null;
          return {
            ...u,
            lastSiteAt: beat !== null && beat > (u.lastSiteAt ?? 0) ? beat : u.lastSiteAt,
            playingIn: (where.get(u.id) ?? []).map(place),
            // On the site but in no subspace («На сайте»); playing wins.
            onSite: here.has(u.id) && !where.has(u.id),
            sanctions: db.sanctionsOf(u.id),
          };
        });
        // Those playing now come first, then those on the site; the database already put the rest by when last seen.
        const rank = (u: (typeof users)[number]) => (u.playingIn.length > 0 ? 2 : u.onSite ? 1 : 0);
        users.sort((a, b) => rank(b) - rank(a));
        return send(res, 200, { users, playersOnline: rooms.playersOnline });
      }
      // A player's whole Matia collection, not only the ones on their profile stage: for the montage editor.
      if (parts[1] === 'users' && parts[2] && parts[3] === 'matias' && !parts[4] && method === 'GET') {
        need(staff, 'usersView');
        const ref = decodePart(parts[2]);
        const owner = db.user(ref) ?? db.userByName(ref.replace(/^@+/, '').toLowerCase());
        if (!owner) throw new HttpError(404, 'notFound');
        return send(res, 200, { username: owner.username, activeMatiaId: owner.activeMatiaId, matias: db.listMatias(owner.id).map((m) => m.character) });
      }
      if (parts[1] === 'users' && parts[2] && parts[3] === 'plays' && method === 'GET') {
        need(staff, 'usersView');
        if (!db.user(parts[2])) throw new HttpError(404, 'notFound');
        return send(res, 200, {
          plays: db.playHistory(parts[2]).map((p) => ({ place: place({ ...p, id: p.subspaceId }), startedAt: p.startedAt, endedAt: p.endedAt })),
        });
      }
      if (parts[1] === 'subspaces' && method === 'GET') {
        need(staff, 'usersView');
        const nameOf = (id: string) => db.user(id)?.username ?? id;
        return send(res, 200, {
          subspaces: db.listAllSubspaces(url.searchParams.get('q') ?? '').map((r) => ({
            ...summary(r, 'guest'),
            // Who is inside: moderators don't see it for closed or password subspaces.
            players: staff.role !== 'admin' && (r.access !== 'public' || r.hasPassword) ? null : rooms.playerIdsIn(r.id).map(nameOf),
          })),
        });
      }
      // «Социология»: admin only. Today's numbers are brought up to date first.
      if (parts[1] === 'sociology' && (parts[2] === 'activity' || parts[2] === 'rooms' || parts[2] === 'social' || parts[2] === 'tops') && !parts[3] && method === 'GET') {
        if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
        const period = url.searchParams.get('period') ?? 'week';
        if (period !== 'day' && period !== 'week' && period !== 'all') throw new HttpError(400, 'invalid');
        const day = url.searchParams.get('day');
        if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new HttpError(400, 'invalid');
        sociology?.flush();
        sociology?.roll();
        const report = parts[2] === 'rooms' ? roomsReport : parts[2] === 'social' ? socialReport : parts[2] === 'tops' ? topsReport : activityReport;
        return send(res, 200, report(db, period, day));
      }
      if (parts[1] === 'stats' && method === 'GET') {
        const all = db.stats();
        const where = rooms.whereIsEveryone();
        const siteOnline = [...presence.here()].filter((id) => !where.has(id)).length;
        return send(res, 200, { users: all.users, subspaces: all.subspaces, playersOnline: rooms.playersOnline, siteOnline, liveRooms: rooms.liveRooms, reports: db.reportCounts(), ...db.weekStats() });
      }
      // The Консось's sayall from anywhere (the main menu too) and the deploy's warning: a banner in
      // every running subspace and the Lowerspace. Admin only, like /sayall inside a room.
      if (parts[1] === 'announce' && !parts[2] && method === 'POST') {
        if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
        const body = await readJson(req, z.object({ text: z.string() }));
        const text = body.text.replace(/\s+/g, ' ').trim().slice(0, LIMITS.maxChat);
        if (!text) throw new HttpError(400, 'invalid');
        console.log(`[admin] @${staff.username} announced everywhere: ${text}`);
        rooms.announceAll({ id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, from: { name: staff.username, username: staff.username }, all: true });
        return send(res, 200, { ok: true });
      }
      // The timed notifications on the home screen: posted, listed and taken down by the admin only.
      if (parts[1] === 'notifications') {
        if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
        if (!parts[2] && method === 'GET') return send(res, 200, { notices: db.liveNotices() });
        if (!parts[2] && method === 'POST') {
          const body = await readJson(req, noticePostSchema);
          // Lines stay (the list keeps them), spaces in a line close up.
          const text = body.text
            .split('\n')
            .map((l) => l.replace(/[^\S\n]+/g, ' ').trim())
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
            .slice(0, NOTICE_LIMITS.text);
          if (!text) throw new HttpError(400, 'invalid');
          let targetId: string | null = null;
          if (body.audience === 'user') {
            const target = db.userByName((body.target ?? '').replace(/^@/, '').trim().toLowerCase());
            if (!target) throw new HttpError(404, 'notFound');
            targetId = target.id;
          }
          const id = db.postNotice(staff.id, { text, audience: body.audience, minHours: body.audience === 'played' ? (body.minHours ?? 0) : null, targetId, hours: body.hours, dismissOnRead: body.dismissOnRead });
          console.log(`[admin] @${staff.username} posted notification ${id} (${body.audience}, ${body.hours} h): ${text.replace(/\n/g, ' / ')}`);
          void push()
            .send({ id, text, expiresAt: Date.now() + Math.round(body.hours * 3_600_000) })
            .catch((e: unknown) => console.warn('[push]', (e as Error).message));
          return send(res, 200, { id });
        }
        if (parts[2] && !parts[3] && method === 'DELETE') {
          if (!db.endNotice(parts[2])) throw new HttpError(404, 'notFound');
          console.log(`[admin] @${staff.username} took notification ${parts[2]} down`);
          return send(res, 200, { ok: true });
        }
      }
      if (parts[1] === 'reports' && !parts[2] && method === 'GET') {
        const group = url.searchParams.get('group');
        if (!REPORT_GROUPS.some((g) => g === group)) throw new HttpError(400, 'invalid');
        need(staff, group === 'support' ? 'supportView' : 'reportsView');
        const done = url.searchParams.get('done') === '1';
        return send(res, 200, { reports: db.reportList(group as 'support' | 'complaints', done, 200), counts: db.reportCounts() });
      }
      if (parts[1] === 'reports' && parts[2] && method === 'POST') {
        const report = db.reportGet(parts[2]);
        if (!report) throw new HttpError(404, 'notFound');
        if (parts[3] === 'done') {
          need(staff, reportGroup(report.target.kind) === 'support' ? 'supportView' : 'reportsHandle');
          const body = await readJson(req, z.object({ done: z.boolean() }));
          db.reportSetDone(report.id, body.done ? staff.username : null);
          return send(res, 200, { ok: true });
        }
        // Takes a guestbook entry off its book (the complaint stays, with what was written).
        if (parts[3] === 'remove' && report.target.kind === 'guestbook') {
          need(staff, 'guestbook');
          db.auditAdd(staff, 'guestbook', `@${report.target.username}`, `complaint ${report.id}`);
          db.guestbookRemove(report.target.book, report.target.entry);
          console.log(`[admin] @${staff.username} removed guestbook entry ${report.target.entry} of @${report.target.username} (complaint ${report.id})`);
          return send(res, 200, { ok: true });
        }
      }
      // Badges: made, changed, put in order, given and taken by the admin only.
      if (parts[1] === 'badges') {
        if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
        if (!parts[2] && method === 'GET') return send(res, 200, { badges: db.badgeDefs(), owners: Object.fromEntries(db.badgeOwnerCounts()) });
        if (parts[2] === 'order' && !parts[3] && method === 'PUT') {
          const body = await readJson(req, z.object({ ids: z.array(z.string().regex(BADGE_ID_RE)).max(1000) }));
          db.reorderBadges(body.ids);
          return send(res, 200, { ok: true });
        }
        if (parts[2] && !parts[3] && method === 'PUT') {
          if (!BADGE_ID_RE.test(parts[2])) throw new HttpError(400, 'invalid');
          const body = await readJson(req, z.object({ data: badgeDataSchema, archived: z.boolean().default(false) }), 32 * 1024);
          // Pictures are uploaded before the badge that shows them.
          for (const a of badgeAssetIds(body.data)) if (!(await assets.has(a))) throw new HttpError(400, 'invalid');
          // The artist is credited by a link to their profile, so the account has to be there.
          if (body.data.artist && !db.userByName(body.data.artist)) throw new HttpError(404, 'notFound');
          const isNew = !db.badgeDef(parts[2]);
          const badge = db.saveBadgeDef(parts[2], body.data, body.archived);
          db.auditAdd(staff, isNew ? 'badgeNew' : 'badgeEdit', parts[2], body.data.name.ru);
          return send(res, 200, { badge });
        }
        if (parts[2] && parts[3] === 'owners' && method === 'GET') return send(res, 200, { owners: db.badgeOwners(parts[2]) });
        if (parts[2] && parts[3] === 'grant' && method === 'POST') {
          const body = await readJson(req, z.object({ username: z.string().max(64), on: z.boolean(), note: z.string().max(BADGE_NOTE_MAX).optional() }));
          const badge = db.badgeDef(parts[2]);
          if (!badge || badge.data.rule.kind === 'roleSign') throw new HttpError(404, 'notFound');
          const who = db.userByName(body.username.replace(/^@+/, '').toLowerCase());
          if (!who) throw new HttpError(404, 'notFound');
          const changed = body.on ? db.grantBadge(who.id, badge.id, 'admin', false, new Date(), (body.note ?? '').trim()) : db.revokeBadge(who.id, badge.id);
          // A donation badge given takes the player off «Ждут «Благодарность»».
          if (body.on && badge.data.rule.kind === 'donation') db.supportBadgeGiven(who.id);
          if (changed) {
            db.auditAdd(staff, body.on ? 'badgeGive' : 'badgeTake', `@${who.username}`, badge.id);
            // The player's client asks for notices and plays the award scene.
            if (body.on) rooms.notifyUser(who.id);
          }
          return send(res, 200, { changed });
        }
        // A donation badge's thanks to one of its owners, changed after it was given.
        if (parts[2] && parts[3] === 'note' && method === 'PUT') {
          const body = await readJson(req, z.object({ username: z.string().max(64), note: z.string().max(BADGE_NOTE_MAX) }));
          const who = db.userByName(body.username.replace(/^@+/, '').toLowerCase());
          if (!who || !db.setBadgeNote(who.id, parts[2], body.note.trim())) throw new HttpError(404, 'notFound');
          db.auditAdd(staff, 'badgeThanks', `@${who.username}`, parts[2]);
          return send(res, 200, { ok: true });
        }
      }
      // The moderators and what each may do (admin only).
      if (parts[1] === 'staff' && !parts[2] && method === 'GET') {
        if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
        return send(res, 200, { staff: db.listModerators() });
      }
      // The log of what staff did, and taking an action back from it.
      if (parts[1] === 'log' && !parts[2] && method === 'GET') {
        if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
        return send(res, 200, { log: db.auditList() });
      }
      if (parts[1] === 'log' && parts[2] && parts[3] === 'undo' && method === 'POST') {
        if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
        const id = Number(parts[2]);
        const found = Number.isInteger(id) ? db.auditUndoOf(id) : null;
        if (!found) throw new HttpError(404, 'notFound');
        const u = found.undo;
        const who = db.user(u.userId);
        if (!who) throw new HttpError(404, 'notFound');
        if (u.kind === 'unban') db.unbanUser(u.userId);
        else if (u.kind === 'reban') {
          db.banUser(u.userId, staff.id, u.reason, u.until, false);
          rooms.accountBanned(u.userId);
        } else if (u.kind === 'moderator') db.setModerator(u.userId, u.on);
        else if (u.kind === 'lift') db.sanctionLift(u.userId, u.sanction);
        else if (u.kind === 'profile') db.saveProfile(u.userId, u.profile);
        else db.setStaffPerms(u.userId, u.perms);
        db.auditMarkUndone(id);
        db.auditAdd(staff, 'undo', `@${who.username}`, found.action);
        return send(res, 200, { ok: true });
      }
      // The player's marks of the last month and the hint for the next step.
      if (parts[1] === 'users' && parts[2] && parts[3] === 'history' && method === 'GET') {
        need(staff, 'punish');
        if (!db.user(parts[2])) throw new HttpError(404, 'notFound');
        const marks = db.punishmentMarks(parts[2]);
        return send(res, 200, { marks, next: nextStep(marks.length) });
      }
      if (parts[1] === 'users' && parts[2] && method === 'POST') {
        const target = db.user(parts[2]);
        if (!target) throw new HttpError(404, 'notFound');
        // Admins can't be touched; moderators only by admins.
        if (target.role === 'admin' || (target.role === 'moderator' && staff.role !== 'admin') || target.id === staff.id) throw new HttpError(403, 'forbidden');
        if (parts[3] === 'ban') {
          need(staff, 'ban');
          const body = await readJson(req, z.object({ reason: z.string().max(300), minutes: z.number().int().min(1).max(525_600 * 10).nullable(), ip: z.boolean() }));
          const until = body.minutes === null ? null : Date.now() + body.minutes * 60_000;
          db.banUser(target.id, staff.id, body.reason.trim() || '-', until, body.ip);
          db.auditAdd(staff, 'ban', `@${target.username}`, `${body.reason.trim() || '-'} · ${until ? new Date(until).toISOString().slice(0, 16) : 'forever'}${body.ip ? ' · IP' : ''}`, { kind: 'unban', userId: target.id });
          rooms.accountBanned(target.id);
          console.log(`[admin] @${staff.username} banned @${target.username}${until ? ` until ${new Date(until).toISOString()}` : ' permanently'}${body.ip ? ' (+IP)' : ''}`);
          return send(res, 200, { ok: true });
        }
        if (parts[3] === 'kick') {
          need(staff, 'kick');
          const n = rooms.kickEverywhere(target.id);
          if (n) console.log(`[admin] @${staff.username} sent @${target.username} out of ${n} subspace(s)`);
          db.auditAdd(staff, 'kick', `@${target.username}`, `${n}`);
          return send(res, 200, { ok: true, kicked: n });
        }
        if (parts[3] === 'unban') {
          need(staff, 'ban');
          const was = db.activeBan(target.id);
          db.unbanUser(target.id);
          db.auditAdd(staff, 'unban', `@${target.username}`, was?.reason ?? '', was ? { kind: 'reban', userId: target.id, reason: was.reason, until: was.until } : null);
          return send(res, 200, { ok: true });
        }
        // ── what the staff can put on a player short of a ban ──
        const reasonBody = z.object({ reason: z.string().trim().min(1).max(300) });
        if (parts[3] === 'warn') {
          need(staff, 'punish');
          const body = await readJson(req, reasonBody);
          db.noticeAdd(target.id, 'warning', body.reason);
          rooms.notifyUser(target.id);
          db.auditAdd(staff, 'warn', `@${target.username}`, body.reason);
          return send(res, 200, { ok: true });
        }
        if (parts[3] === 'mute' || parts[3] === 'restrict') {
          need(staff, 'punish');
          const body = await readJson(req, reasonBody.extend({ kind: z.string().optional(), minutes: z.number().int() }));
          const kind = parts[3] === 'mute' ? 'mute' : body.kind ?? '';
          if (!isSanctionKind(kind) || (parts[3] === 'restrict' && kind === 'mute') || !(SANCTION_MINUTES as readonly number[]).includes(body.minutes)) throw new HttpError(400, 'invalid');
          const until = Date.now() + body.minutes * 60_000;
          db.sanctionAdd(target.id, kind, body.reason, until, staff.username);
          // A mute shows itself in the chat; the rest is told once, here, so the player knows what is shut and why.
          if (kind !== 'mute') {
            db.noticeAdd(target.id, 'sanction', body.reason, `${kind}|${until}`);
            rooms.notifyUser(target.id);
          }
          db.auditAdd(staff, kind === 'mute' ? 'mute' : 'restrict', `@${target.username}`, `${kind} · ${body.minutes} min · ${body.reason}`, { kind: 'lift', userId: target.id, sanction: kind });
          return send(res, 200, { ok: true });
        }
        if (parts[3] === 'unrestrict') {
          need(staff, 'punish');
          const body = await readJson(req, z.object({ kind: z.enum(SANCTION_KINDS) }));
          db.sanctionLift(target.id, body.kind);
          db.auditAdd(staff, 'unrestrict', `@${target.username}`, body.kind);
          return send(res, 200, { ok: true });
        }
        if (parts[3] === 'rename') {
          need(staff, 'punish');
          const body = await readJson(req, reasonBody);
          const old = target.username;
          const fresh = db.renameToStandIn(target.id);
          db.setMustRename(target.id, true);
          db.noticeAdd(target.id, 'rename', body.reason, fresh);
          rooms.notifyUser(target.id);
          db.auditAdd(staff, 'rename', `@${old}`, `@${fresh} · ${body.reason}`);
          return send(res, 200, { ok: true });
        }
        if (parts[3] === 'reset') {
          need(staff, 'punish');
          const body = await readJson(req, reasonBody.extend({ what: z.enum(RESET_KINDS) }));
          if (!isResetKind(body.what)) throw new HttpError(400, 'invalid');
          if (body.what === 'matia') {
            if (!db.resetMatiaName(target.id)) throw new HttpError(404, 'notFound');
            db.auditAdd(staff, 'reset', `@${target.username}`, `matia · ${body.reason}`);
          } else {
            const before = db.resetProfile(target.id, body.what);
            db.auditAdd(staff, 'reset', `@${target.username}`, `${body.what} · ${body.reason}`, { kind: 'profile', userId: target.id, profile: before });
          }
          db.noticeAdd(target.id, 'reset', body.reason, body.what);
          rooms.notifyUser(target.id);
          return send(res, 200, { ok: true });
        }
        if (parts[3] === 'moderator') {
          if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
          const body = await readJson(req, z.object({ on: z.boolean() }));
          db.setModerator(target.id, body.on);
          db.auditAdd(staff, 'moderator', `@${target.username}`, body.on ? 'on' : 'off', { kind: 'moderator', userId: target.id, on: !body.on });
          return send(res, 200, { ok: true });
        }
        // The switches of one moderator (admin only); null puts them back on the ready set.
        if (parts[3] === 'perms') {
          if (staff.role !== 'admin') throw new HttpError(403, 'forbidden');
          if (target.role !== 'moderator') throw new HttpError(400, 'invalid');
          const body = await readJson(req, z.object({ perms: z.array(z.string()).max(STAFF_PERMS.length).nullable() }));
          if (body.perms && !body.perms.every(isStaffPerm)) throw new HttpError(400, 'invalid');
          const before = db.storedPerms(target.id);
          db.setStaffPerms(target.id, body.perms);
          db.auditAdd(staff, 'perms', `@${target.username}`, body.perms ? cleanPerms(body.perms).join(', ') || '-' : 'default', { kind: 'perms', userId: target.id, perms: before });
          return send(res, 200, { ok: true });
        }
      }
    }

    // ── how players look next to their guestbook entries (no account needed, like the guestbooks) ──
    if (parts[0] === 'looks' && !parts[1] && method === 'GET') {
      const ids = [...new Set((url.searchParams.get('ids') ?? '').split(',').filter(Boolean))].slice(0, LOOKS_MAX);
      const looks: Record<string, UserLook> = {};
      for (const id of ids) {
        if (!db.user(id)) continue;
        const { avatar, frame } = db.profile(id);
        looks[id] = { avatar, frame, matia: db.activeMatia(id) };
      }
      return send(res, 200, { looks });
    }

    // ── the guestbook on Anti-void's main page ──
    if (parts[0] === 'guestbook') {
      if (method === 'GET' && !parts[1]) {
        const limit = Math.min(LIMITS.maxGuestbookEntries, Number(url.searchParams.get('limit') ?? LIMITS.maxGuestbookEntries) || 20);
        return send(res, 200, { entries: db.guestbookList(HOME_BOOK, limit) });
      }
      const user = requireUser(req);
      if (method === 'POST' && !parts[1]) {
        unlessShut(user.id, 'guestbook');
        const draft = await readJson(req, guestbookDraft);
        if (draft.drawing) unlessShut(user.id, 'drawings');
        const text = draft.text.trim();
        if (!text && !draft.drawing) throw new HttpError(400, 'invalid');
        const last = db.guestbookLastPost(HOME_BOOK, user.id);
        if (last !== null && Date.now() - last < GUESTBOOK_COOLDOWN_MS && !isStaff(user)) throw new HttpError(429, 'tooFast', { retryAt: last + GUESTBOOK_COOLDOWN_MS });
        for (const a of [draft.portrait, draft.drawing]) if (a && !(await assets.has(a))) throw new HttpError(400, 'invalid');
        const me = db.listMatias(user.id).find((m) => m.character.id === user.activeMatiaId)?.character;
        const entry = {
          id: newServerId('g_'),
          authorId: user.id,
          username: user.username,
          matiaName: me?.name ?? '',
          text,
          portrait: draft.portrait,
          drawing: draft.drawing,
          link: draft.link ? normalizeHandle(draft.link) : null,
          createdAt: new Date().toISOString(),
        };
        db.guestbookAdd(HOME_BOOK, entry);
        return send(res, 200, { entry });
      }
      if (method === 'DELETE' && parts[1]) {
        const entry = db.guestbookGet(HOME_BOOK, parts[1]);
        if (!entry) throw new HttpError(404, 'notFound');
        if (entry.authorId !== user.id) {
          if (!isStaff(user)) throw new HttpError(403, 'forbidden');
          need(user, 'guestbook');
          db.auditAdd(user, 'guestbook', `@${entry.username}`, entry.text);
        }
        db.guestbookRemove(HOME_BOOK, entry.id);
        return send(res, 200, { ok: true });
      }
    }

    throw new HttpError(404, 'notFound');
  }

  return {
    userFromToken,
    photoTick: () => {
      photo.tick();
      gifts.tick();
    },
    gifts,
    async handle(req, res) {
      for (const [name, value] of Object.entries(securityHeaders(req, false))) res.setHeader(name, value);
      res.setHeader('Access-Control-Allow-Origin', SERVER.corsOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      if (req.method === 'OPTIONS') return void res.writeHead(204).end();
      try {
        await route(req, res);
      } catch (err) {
        if (err instanceof HttpError) return send(res, err.status, { error: err.code, ...err.extra });
        console.error(err);
        send(res, 500, { error: 'server' });
      }
    },
  };
}
