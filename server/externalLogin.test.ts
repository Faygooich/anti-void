import { createHash, createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.TRUST_PROXY = '1';
});
import { checkTelegram, GoogleLogin, LoginHandoff, telegramBotId, type ExternalLoginSettings } from './externalLogin';
import { startTestServer, type TestServer } from './testServer';

const BOT = '123456789:AAFakeBotTokenForTestsOnly_xxxxxxxxx';
const PASSWORD = 'Long-enough-pass-7';

/** Data as Telegram's widget would sign it for this bot. */
function signed(fields: Record<string, string | number>, token = BOT) {
  const check = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const hash = createHmac('sha256', createHash('sha256').update(token).digest()).update(check).digest('hex');
  return { ...fields, hash };
}
const now = () => Math.floor(Date.now() / 1000);

describe('Telegram data', () => {
  it('takes data signed for this bot and gives the Telegram id', () => {
    expect(checkTelegram(signed({ id: 4242, first_name: 'Аня', username: 'anya', auth_date: now() }), BOT)).toBe('4242');
  });
  it('refuses another bot, a changed field, old data', () => {
    expect(checkTelegram(signed({ id: 4242, auth_date: now() }, '1:other'), BOT)).toBeNull();
    expect(checkTelegram({ ...signed({ id: 4242, auth_date: now() }), id: 1 }, BOT)).toBeNull();
    expect(checkTelegram(signed({ id: 4242, auth_date: now() - 2 * 24 * 3600 }), BOT)).toBeNull();
    expect(checkTelegram({ id: 4242, auth_date: now(), hash: 'zz' }, BOT)).toBeNull();
  });
  it('the bot id is the token head', () => {
    expect(telegramBotId(BOT)).toBe(123456789);
    expect(telegramBotId('nope')).toBeNull();
  });
});

describe('one-time sign-in codes', () => {
  it('a code opens once and only for a minute', () => {
    const h = new LoginHandoff();
    const c = h.put('u1', 1000);
    expect(h.take(c, 2000)).toBe('u1');
    expect(h.take(c, 2000)).toBeNull();
    const late = h.put('u1', 1000);
    expect(h.take(late, 1000 + 61_000)).toBeNull();
  });
});

// ── through the API, with a stand-in for Google's token endpoint ──
let server: TestServer | null = null;
let fakeGoogle: Server | null = null;
let googleSub = 'g-sub-1';
let googleAud = 'client-1.apps.googleusercontent.com';

const idToken = (claims: Record<string, unknown>) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

beforeEach(async () => {
  fakeGoogle = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const q = new URLSearchParams(body);
      if (q.get('code') !== 'good-code' || !q.get('code_verifier')) {
        res.writeHead(400).end('{}');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id_token: idToken({ iss: 'https://accounts.google.com', aud: googleAud, exp: now() + 600, sub: googleSub }) }));
    });
  });
  await new Promise<void>((r) => fakeGoogle!.listen(0, '127.0.0.1', r));
  Object.assign(process.env, {
    TELEGRAM_LOGIN_BOT_TOKEN: BOT,
    GOOGLE_CLIENT_ID: 'client-1.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'secret-1',
    GOOGLE_TOKEN_URL: `http://127.0.0.1:${(fakeGoogle.address() as AddressInfo).port}/token`,
  });
  googleSub = 'g-sub-1';
  googleAud = 'client-1.apps.googleusercontent.com';
  server = await startTestServer();
});
afterEach(async () => {
  await server?.close();
  server = null;
  await new Promise<void>((r) => fakeGoogle!.close(() => r()));
  for (const k of ['TELEGRAM_LOGIN_BOT_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_TOKEN_URL']) delete process.env[k];
});

/** Follows Google's way by hand: start, then come back with `code` and the state from the address. */
async function googleRound(s: TestServer, start: { status: number; body: Record<string, unknown> }, code = 'good-code') {
  expect(start.status).toBe(200);
  const state = new URL(String(start.body.url)).searchParams.get('state');
  const back = await fetch(`${s.url}/api/auth/google/callback?code=${code}&state=${state}`, { redirect: 'manual' });
  expect(back.status).toBe(302);
  return new URL(back.headers.get('location')!, 'http://x').searchParams.get('login');
}

describe('Telegram through the API', () => {
  it('the site says which ways are on', async () => {
    const info = await server!.call('GET', '/api/info');
    expect(info.body.logins).toEqual({ telegram: 123456789, google: true });
  });

  it('link with the password, then sign in with Telegram alone', async () => {
    const s = server!;
    const me = await s.account('tgfan');
    const data = signed({ id: 777, first_name: 'T', auth_date: now() });
    expect((await s.call('POST', '/api/me/logins/telegram', { token: me.token, body: { password: 'wrong-one', data } })).status).toBe(403);
    expect((await s.call('POST', '/api/auth/telegram', { body: { data } })).body.error).toBe('notLinked');
    const linked = await s.call('POST', '/api/me/logins/telegram', { token: me.token, body: { password: PASSWORD, data } });
    expect(linked.status).toBe(200);
    expect((linked.body.user as { logins: string[] }).logins).toEqual(['telegram']);
    const login = await s.call('POST', '/api/auth/telegram', { body: { data } });
    expect(login.status).toBe(200);
    expect((login.body.user as { username: string }).username).toBe('tgfan');
    // The same Telegram can't be tied to a second account.
    const other = await s.account('another');
    expect((await s.call('POST', '/api/me/logins/telegram', { token: other.token, body: { password: PASSWORD, data } })).body.error).toBe('loginTaken');
    // Untied: it no longer opens the account.
    expect((await s.call('DELETE', '/api/me/logins/telegram', { token: me.token })).status).toBe(200);
    expect((await s.call('POST', '/api/auth/telegram', { body: { data } })).body.error).toBe('notLinked');
  });

  it('forged data opens nothing; a banned account stays shut', async () => {
    const s = server!;
    const me = await s.account('banme');
    const data = signed({ id: 900, auth_date: now() });
    await s.call('POST', '/api/me/logins/telegram', { token: me.token, body: { password: PASSWORD, data } });
    expect((await s.call('POST', '/api/auth/telegram', { body: { data: { ...data, id: 901 } } })).body.error).toBe('loginFailed');
    s.db.banUser(me.id, 'boss', 'test', null, false);
    expect((await s.call('POST', '/api/auth/telegram', { body: { data } })).body.error).toBe('accountBanned');
  });
});

describe('Google through the API', () => {
  it('link (password first), then sign in by a one-time code', async () => {
    const s = server!;
    const me = await s.account('gfan');
    expect((await s.call('POST', '/api/me/logins/google', { token: me.token, body: { password: 'nope' } })).status).toBe(403);
    expect(await googleRound(s, await s.call('POST', '/api/me/logins/google', { token: me.token, body: { password: PASSWORD } }))).toBe('linked');
    expect(s.db.user(me.id)!.logins).toEqual(['google']);

    const code = await googleRound(s, await s.call('POST', '/api/auth/google/start'));
    expect(code).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    const got = await s.call('POST', '/api/auth/exchange', { body: { code } });
    expect(got.status).toBe(200);
    expect((got.body.user as { username: string }).username).toBe('gfan');
    // A code opens once.
    expect((await s.call('POST', '/api/auth/exchange', { body: { code } })).status).toBe(401);
  });

  it('an untied Google, a refused code, a reused state, a token for another app', async () => {
    const s = server!;
    expect(await googleRound(s, await s.call('POST', '/api/auth/google/start'))).toBe('notLinked');
    expect(await googleRound(s, await s.call('POST', '/api/auth/google/start'), 'bad-code')).toBe('failed');
    const start = await s.call('POST', '/api/auth/google/start');
    await googleRound(s, start);
    const state = new URL(String(start.body.url)).searchParams.get('state');
    const again = await fetch(`${s.url}/api/auth/google/callback?code=good-code&state=${state}`, { redirect: 'manual' });
    expect(again.headers.get('location')).toBe('/?login=expired');
    googleAud = 'someone-else';
    expect(await googleRound(s, await s.call('POST', '/api/auth/google/start'))).toBe('failed');
  });

  it('a Google account tied to one player cannot be tied to another', async () => {
    const s = server!;
    const a = await s.account('first');
    const b = await s.account('second');
    expect(await googleRound(s, await s.call('POST', '/api/me/logins/google', { token: a.token, body: { password: PASSWORD } }))).toBe('linked');
    expect(await googleRound(s, await s.call('POST', '/api/me/logins/google', { token: b.token, body: { password: PASSWORD } }))).toBe('taken');
  });

  it('the address sent to Google asks for PKCE and only openid', () => {
    const settings: ExternalLoginSettings = { telegramToken: null, googleClientId: 'c', googleSecret: 's', publicUrl: 'https://anti-void.ru', googleAuthUrl: 'https://accounts.google.com/o/oauth2/v2/auth', googleTokenUrl: 'x' };
    const u = new URL(new GoogleLogin(settings).start({ mode: 'login' }, 'http://evil.example'));
    expect(u.searchParams.get('redirect_uri')).toBe('https://anti-void.ru/api/auth/google/callback');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('scope')).toBe('openid');
  });
});

describe('without keys', () => {
  it('both ways are off and their routes are not there', async () => {
    await server!.close();
    for (const k of ['TELEGRAM_LOGIN_BOT_TOKEN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) delete process.env[k];
    server = await startTestServer();
    expect((await server.call('GET', '/api/info')).body.logins).toEqual({ telegram: null, google: false });
    expect((await server.call('POST', '/api/auth/google/start')).status).toBe(404);
    expect((await server.call('POST', '/api/auth/telegram', { body: { data: signed({ id: 1, auth_date: now() }) } })).status).toBe(404);
  });
});
