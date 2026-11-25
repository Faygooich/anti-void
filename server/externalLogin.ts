/**
 * Signing in with Telegram and Google, next to the name and password (which always stay).
 *
 * Telegram: the Login Widget hands the page the player's Telegram data signed with the bot's
 * token; the server checks the signature (HMAC-SHA256 with SHA-256 of the token as the key) and
 * keeps only the numeric Telegram id. Nothing is asked of Telegram's servers.
 *
 * Google: OAuth 2.0 with PKCE. The server makes the address to send the player to, keeps the
 * state and the verifier in memory for 10 minutes, then trades the code for an id_token straight
 * at Google's token endpoint (over TLS, so the token's payload can be read without checking its
 * signature, as Google's own docs allow) and keeps only the account's `sub`.
 *
 * Without keys in the environment a way is off and its buttons are hidden.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const LOGIN_PROVIDERS = ['telegram', 'google'] as const;
export type LoginProvider = (typeof LOGIN_PROVIDERS)[number];
export const isLoginProvider = (s: string): s is LoginProvider => (LOGIN_PROVIDERS as readonly string[]).includes(s);

export interface ExternalLoginSettings {
  telegramToken: string | null;
  googleClientId: string | null;
  googleSecret: string | null;
  /** The site's own address for Google's return (https://anti-void.ru); null: taken from the request. */
  publicUrl: string | null;
  googleAuthUrl: string;
  googleTokenUrl: string;
}

export function externalLoginSettingsFromEnv(env: NodeJS.ProcessEnv = process.env): ExternalLoginSettings {
  const s = (v: string | undefined) => (v && v.trim() ? v.trim() : null);
  return {
    telegramToken: s(env.TELEGRAM_LOGIN_BOT_TOKEN),
    googleClientId: s(env.GOOGLE_CLIENT_ID),
    googleSecret: s(env.GOOGLE_CLIENT_SECRET),
    publicUrl: s(env.PUBLIC_URL)?.replace(/\/+$/, '') ?? null,
    // Overridable only so the tests can stand in for Google.
    googleAuthUrl: s(env.GOOGLE_AUTH_URL) ?? 'https://accounts.google.com/o/oauth2/v2/auth',
    googleTokenUrl: s(env.GOOGLE_TOKEN_URL) ?? 'https://oauth2.googleapis.com/token',
  };
}

// ── Telegram ─────────────────────────────────────────────────
/** What the Login Widget gives the page: id, names, photo, auth_date and the hash over them. */
export const telegramDataSchema = z
  .record(z.string().max(32), z.union([z.string().max(512), z.number()]))
  .refine((d) => Object.keys(d).length <= 12 && typeof d.hash === 'string' && d.id !== undefined && d.auth_date !== undefined);
export type TelegramData = z.infer<typeof telegramDataSchema>;

/** How old a Telegram sign-in may be (the widget reuses one the player made earlier the same day). */
export const TELEGRAM_MAX_AGE_S = 24 * 60 * 60;

/** The bot's number, which the widget on the page needs (the part of the token before the colon). */
export const telegramBotId = (token: string): number | null => {
  const id = Number(token.split(':')[0]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** The Telegram id when the data really comes from Telegram for this bot and is fresh; else null. */
export function checkTelegram(data: TelegramData, botToken: string, nowMs = Date.now()): string | null {
  const { hash, ...rest } = data;
  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) return null;
  const check = Object.keys(rest)
    .sort()
    .map((k) => `${k}=${rest[k]}`)
    .join('\n');
  const key = createHash('sha256').update(botToken).digest();
  const mine = createHmac('sha256', key).update(check).digest();
  if (!timingSafeEqual(mine, Buffer.from(hash, 'hex'))) return null;
  const at = Number(rest.auth_date);
  const now = nowMs / 1000;
  if (!Number.isFinite(at) || at > now + 300 || now - at > TELEGRAM_MAX_AGE_S) return null;
  const id = String(rest.id);
  return /^\d{1,20}$/.test(id) ? id : null;
}

// ── Google ───────────────────────────────────────────────────
export type GoogleIntent = { mode: 'login' } | { mode: 'link'; userId: string };

interface Pending {
  intent: GoogleIntent;
  verifier: string;
  redirectUri: string;
  until: number;
}

const PENDING_MS = 10 * 60_000;
const PENDING_MAX = 5_000;
const b64url = (b: Buffer) => b.toString('base64url');

export class GoogleLogin {
  private pending = new Map<string, Pending>();

  constructor(private readonly settings: ExternalLoginSettings) {}

  get on(): boolean {
    return !!(this.settings.googleClientId && this.settings.googleSecret);
  }

  /** The address of Google's page to send the player to. `origin` is this site's, for the return. */
  start(intent: GoogleIntent, origin: string, nowMs = Date.now()): string {
    if (!this.on) throw new Error('Google sign-in is off');
    for (const [k, p] of this.pending) if (p.until <= nowMs) this.pending.delete(k);
    // A flood of starts only pushes out the oldest; nobody's own start is lost to a stranger's for long.
    while (this.pending.size >= PENDING_MAX) this.pending.delete(this.pending.keys().next().value!);
    const state = b64url(randomBytes(24));
    const verifier = b64url(randomBytes(32));
    const redirectUri = `${this.settings.publicUrl ?? origin}/api/auth/google/callback`;
    this.pending.set(state, { intent, verifier, redirectUri, until: nowMs + PENDING_MS });
    const q = new URLSearchParams({
      client_id: this.settings.googleClientId!,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid',
      state,
      code_challenge: b64url(createHash('sha256').update(verifier).digest()),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return `${this.settings.googleAuthUrl}?${q}`;
  }

  /** Takes the state back (once). Null when it is unknown or too old. */
  take(state: string, nowMs = Date.now()): Pending | null {
    const p = this.pending.get(state);
    if (!p) return null;
    this.pending.delete(state);
    return p.until > nowMs ? p : null;
  }

  /** Trades the code for the Google account's `sub`; null when Google says no or the answer is off. */
  async finish(code: string, p: Pending, nowMs = Date.now()): Promise<string | null> {
    const s = this.settings;
    let body: { id_token?: unknown };
    try {
      const res = await fetch(s.googleTokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: s.googleClientId!, client_secret: s.googleSecret!, redirect_uri: p.redirectUri, grant_type: 'authorization_code', code_verifier: p.verifier }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return null;
      body = (await res.json()) as { id_token?: unknown };
    } catch {
      return null;
    }
    if (typeof body.id_token !== 'string') return null;
    let claims: { iss?: unknown; aud?: unknown; exp?: unknown; sub?: unknown };
    try {
      claims = JSON.parse(Buffer.from(body.id_token.split('.')[1] ?? '', 'base64url').toString('utf8')) as typeof claims;
    } catch {
      return null;
    }
    if (claims.iss !== 'https://accounts.google.com' && claims.iss !== 'accounts.google.com') return null;
    if (claims.aud !== s.googleClientId) return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 < nowMs) return null;
    return typeof claims.sub === 'string' && /^[0-9A-Za-z_-]{1,255}$/.test(claims.sub) ? claims.sub : null;
  }
}

/**
 * A finished Google sign-in waits here for a minute under a one-time code: the page gets the code
 * in its address and trades it for the session, so the session token never sits in an address.
 */
export class LoginHandoff {
  private codes = new Map<string, { userId: string; until: number }>();

  put(userId: string, nowMs = Date.now()): string {
    for (const [k, v] of this.codes) if (v.until <= nowMs) this.codes.delete(k);
    const code = b64url(randomBytes(24));
    this.codes.set(code, { userId, until: nowMs + 60_000 });
    return code;
  }

  take(code: string, nowMs = Date.now()): string | null {
    const v = this.codes.get(code);
    if (!v) return null;
    this.codes.delete(code);
    return v.until > nowMs ? v.userId : null;
  }
}
