// Telegram and Google: tying them in «Аккаунт» → «Общее» and signing in with them, in the real game.
// Google is played by a stand-in on GOOGLE_PORT (its page sends the player straight back with a
// code, its token endpoint answers with an id_token); Telegram's widget is stood in for in the page
// with data signed by the same fake bot token the server has:
//   npx vite build && npm run build:server
//   PORT=8097 DATA_DIR=<dir> STATIC_DIR=dist ADMINS=boss \
//     TELEGRAM_LOGIN_BOT_TOKEN=123456789:e2e-fake-token GOOGLE_CLIENT_ID=e2e-client GOOGLE_CLIENT_SECRET=e2e-secret \
//     GOOGLE_AUTH_URL=http://127.0.0.1:8098/auth GOOGLE_TOKEN_URL=http://127.0.0.1:8098/token \
//     node dist-server/server.mjs
//   BASE=http://127.0.0.1:8097/ node e2e/outside-login.mjs
import { createHash, createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8097/';
const API = BASE.replace(/\/$/, '');
const OUT = process.env.OUT ?? 'e2e/out/outside-login';
const BOT = process.env.BOT ?? '123456789:e2e-fake-token';
const GOOGLE_PORT = Number(process.env.GOOGLE_PORT ?? 8098);
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  log(ok ? 'ok  ' : 'FAIL', what);
};
const api = async (method, path, token, body) => {
  const res = await fetch(`${API}/api${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

// ── the stand-in Google: one Google account, sub «e2e-google-<tag>» ──
const tag = Math.random().toString(36).slice(2, 6);
const google = createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/auth') {
    const back = new URL(url.searchParams.get('redirect_uri'));
    back.searchParams.set('code', 'e2e-code');
    back.searchParams.set('state', url.searchParams.get('state'));
    res.writeHead(302, { Location: back.toString() }).end();
    return;
  }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const claims = { iss: 'https://accounts.google.com', aud: new URLSearchParams(body).get('client_id'), exp: Math.floor(Date.now() / 1000) + 600, sub: `e2e-google-${tag}` };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y` }));
  });
});
await new Promise((r) => google.listen(GOOGLE_PORT, '127.0.0.1', r));

/** What Telegram's widget would hand the page for this Telegram account. */
const telegramData = () => {
  const fields = { id: 700000 + Math.floor(Math.random() * 1000), first_name: 'E2E', auth_date: Math.floor(Date.now() / 1000) };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  return { ...fields, hash: createHmac('sha256', createHash('sha256').update(BOT).digest()).update(check).digest('hex') };
};
const tg = telegramData();

const name = `out_${tag}`;
const password = 'Secret-pass-24';
const reg = await api('POST', '/auth/register', null, { consent: 1, username: name, password, age: 18 });
check(reg.status === 200, `an account: ${reg.status}`);
await api('POST', '/tutorial/done', reg.body.token);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: false,
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const errors = [];
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewport({ width: 1280, height: 860 });
  const open = async (q = '') => {
    await page.goto(`${BASE}?e2e=1${q}`, { waitUntil: 'domcontentloaded', timeout: 180000 }).catch((e) => log('goto:', e.message));
    await page.waitForFunction(() => !!window.__antiVoid?.screen.get().name && window.__antiVoid.screen.get().name !== 'loading', { timeout: 120000 }).catch(() => undefined);
  };
  const screen = () => page.evaluate(() => window.__antiVoid?.screen.get().name);
  const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 60000 }, n);
  const shot = (file) => page.screenshot({ path: `${OUT}/${file}.png` });
  const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.trim() ?? null, sel);
  // Telegram's widget, stood in for: the real script may load too, so this goes in right before a click.
  const fakeTelegram = (data) =>
    page.evaluate((d) => {
      window.Telegram = { Login: { auth: (_o, cb) => setTimeout(() => cb(d), 50) } };
    }, data);

  // ── the sign-in screen offers both ways ──
  await open();
  await page.waitForSelector('.login-outside', { timeout: 60000 });
  check(!(await page.$('.login-outside button[data-login]')), 'Google and Telegram are hidden until «Я не из России»');
  await page.click('.login-outside [data-act="login-abroad"]');
  await sleep(800);
  await shot('01-auth-screen');
  const offered = await page.evaluate(() => [...document.querySelectorAll('.login-outside button')].map((b) => b.dataset.login));
  check(offered.join('|') === 'telegram|google', `«или войти через» Telegram and Google: ${offered}`);
  check(!!(await page.$('.login-outside button[data-login="google"] .pen-icon path')) && !!(await page.$('.login-outside button[data-login="telegram"] .login-plane')), 'Google is drawn with the pen, Telegram is the paper plane');

  // An untied Telegram opens nothing and says why.
  await fakeTelegram(tg);
  await page.click('.login-outside button[data-login="telegram"]');
  await page.waitForFunction(() => document.querySelector('.note')?.textContent.includes('не привязан'), { timeout: 15000 }).catch(() => undefined);
  await shot('02-telegram-not-linked');
  check((await screen()) === 'auth' && ((await text('.note')) ?? '').includes('не привязан'), `an untied Telegram: ${await text('.note')}`);

  // ── sign in with the password, «Аккаунт» → «Общее» ──
  await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, password);
  await waitScreen('home');
  await page.evaluate(() => window.__antiVoid.openAccount());
  await waitScreen('account');
  await page.waitForSelector('[data-login-row="google"]', { timeout: 20000 });
  await sleep(800);
  await shot('03-account-ways');
  const rows = await page.evaluate(() => [...document.querySelectorAll('[data-login-row] .login-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  check(rows.length === 2 && rows.every((r) => r.includes('не привязан')), `two rows, nothing tied yet: ${JSON.stringify(rows)}`);

  // Telegram: «Привязать» → the password → «Привязать».
  await page.evaluate(() => [...document.querySelectorAll('[data-login-row="telegram"] button')].find((b) => b.textContent.trim() === 'Привязать')?.click());
  await page.waitForSelector('[data-login-row="telegram"] input[type="password"]', { timeout: 10000 });
  await page.type('[data-login-row="telegram"] input[type="password"]', password);
  await sleep(300);
  await shot('04-telegram-password');
  await fakeTelegram(tg);
  await page.click('[data-login-row="telegram"] [data-act="link-confirm"]');
  await page.waitForFunction(() => document.querySelector('[data-login-row="telegram"] .login-state')?.textContent.trim() === 'привязан', { timeout: 15000 }).catch(() => undefined);
  await sleep(400);
  await shot('05-telegram-linked');
  check((await text('[data-login-row="telegram"] .login-state')) === 'привязан', 'Telegram is tied');

  // Google: the password, then off to (the stand-in) Google and back into the game.
  await page.evaluate(() => [...document.querySelectorAll('[data-login-row="google"] button')].find((b) => b.textContent.trim() === 'Привязать')?.click());
  await page.waitForSelector('[data-login-row="google"] input[type="password"]', { timeout: 10000 });
  await page.type('[data-login-row="google"] input[type="password"]', password);
  await Promise.all([page.waitForNavigation({ timeout: 60000 }).catch(() => undefined), page.click('[data-login-row="google"] [data-act="link-confirm"]')]);
  // Back from Google the address is the game's own (/?login=...), without ?e2e: the page shows the word, then the test opens it with ?e2e again.
  await page.waitForFunction(() => !location.search.includes('login='), { timeout: 60000 }).catch(() => undefined);
  await sleep(2500);
  await shot('06-google-back');
  const clean = !(await page.evaluate(() => location.search.includes('login=')));
  await open();
  await waitScreen('home').catch(() => undefined);
  const me = await api('GET', '/me', reg.body.token);
  check(JSON.stringify(me.body.user.logins) === '["telegram","google"]', `the server keeps both: ${JSON.stringify(me.body.user.logins)}`);
  check(clean, 'the address is clean again');

  // ── signing in with Google, then with Telegram ──
  await page.evaluate(() => window.__antiVoid.logout());
  await waitScreen('auth');
  await page.waitForSelector('.login-outside [data-act="login-abroad"]', { timeout: 20000 });
  await page.click('.login-outside [data-act="login-abroad"]');
  await page.waitForSelector('.login-outside button[data-login="google"]', { timeout: 20000 });
  await Promise.all([page.waitForNavigation({ timeout: 60000 }).catch(() => undefined), page.click('.login-outside button[data-login="google"]')]);
  await page.waitForFunction(() => !location.search.includes('login='), { timeout: 60000 }).catch(() => undefined);
  await sleep(2500);
  await shot('07-google-signed-in');
  await open();
  await waitScreen('home').catch(() => undefined);
  const viaGoogle = await page.evaluate(() => window.__antiVoid.backend.get()?.account.username);
  check(viaGoogle === name, `signed in with Google as @${viaGoogle}`);

  await page.evaluate(() => window.__antiVoid.logout());
  await waitScreen('auth');
  await page.waitForSelector('.login-outside [data-act="login-abroad"]', { timeout: 20000 });
  await page.click('.login-outside [data-act="login-abroad"]');
  await page.waitForSelector('.login-outside button[data-login="telegram"]', { timeout: 20000 });
  await fakeTelegram(tg);
  await page.click('.login-outside button[data-login="telegram"]');
  await waitScreen('home').catch(() => undefined);
  const viaTelegram = await page.evaluate(() => window.__antiVoid.backend.get()?.account.username);
  check(viaTelegram === name, `signed in with Telegram as @${viaTelegram}`);

  // ── untie Telegram ──
  await page.evaluate(() => window.__antiVoid.openAccount());
  await waitScreen('account');
  await page.waitForSelector('[data-login-row="telegram"]', { timeout: 20000 });
  await page.evaluate(() => [...document.querySelectorAll('[data-login-row="telegram"] button')].find((b) => b.textContent.trim() === 'Отвязать')?.click());
  await page.waitForFunction(() => document.querySelector('[data-login-row="telegram"] .login-state')?.textContent.trim() === 'не привязан', { timeout: 15000 }).catch(() => undefined);
  check((await text('[data-login-row="telegram"] .login-state')) === 'не привязан', 'Telegram is untied');

  // ── a phone ──
  await page.setViewport({ width: 390, height: 780 });
  await sleep(600);
  await shot('08-account-phone');
  const phone = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth }));
  check(phone.scroll <= phone.inner + 1, `a phone: nothing runs off to the side (${JSON.stringify(phone)})`);

  check(errors.length === 0, `no page errors: ${errors.slice(0, 3).join(' | ') || 'none'}`);
} finally {
  await browser.close().catch(() => undefined);
  google.close();
}
log(failed ? `${failed} check(s) FAILED` : 'all checks passed');
process.exit(failed ? 1 : 0);
