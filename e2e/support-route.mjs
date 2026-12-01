// anti-void.ru/support: opens the receipt without an account (as ЮKassa's moderator sees it), «Дальше» then
// asks to sign in; for a player the home link puts /support in the address and the browser's «Назад»
// closes it; the way back from ЮKassa (/support?order=…) ends on «Спасибо!».
//   PORT=8151 DATA_DIR=<empty dir> STATIC_DIR=<built client> SUPPORT_DEMO=1 node <built server.mjs>
//   BASE=http://localhost:8151/ node e2e/support-route.mjs        HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = (process.env.BASE ?? 'http://localhost:8151/').replace(/\/$/, '');
const OUT = 'e2e/out/support-route';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const errors = [];
const fresh = async (name) => {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1366, height: 860 });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  return page;
};

try {
  // 1. No account: the receipt and the wall at /support; «Дальше» asks to sign in, «Войти» leads to the sign-in screen.
  const visitor = await fresh('visitor');
  const slash = await fetch(`${BASE}/support/`, { redirect: 'manual' });
  check(slash.status === 301 && slash.headers.get('location') === '/support', `/support/ goes to /support (${slash.status})`);
  await visitor.goto(`${BASE}/support?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await visitor.waitForSelector('.sup-receipt', { timeout: 120000 });
  await sleep(2000);
  check(true, 'the receipt opens at /support without an account');
  await visitor.screenshot({ path: `${OUT}/visitor.png` });
  await visitor.click('.sup-next');
  await sleep(500);
  const ask = await visitor.$eval('.sup-login', (e) => e.textContent).catch(() => '');
  check(ask.includes('войдите'), `«Дальше» asks to sign in (${ask})`);
  await visitor.evaluate(() => [...document.querySelectorAll('.sup-login button')][0].click());
  // The receipt is there before the game has booted; the sign-in screen comes once it has.
  await visitor.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 120000 }).catch(() => null);
  await sleep(500);
  const after = await visitor.evaluate(() => ({ path: location.pathname, open: !!document.querySelector('.sup'), screen: window.__antiVoid?.screen.get().name }));
  check(after.path === '/' && !after.open && after.screen === 'auth', `«Войти» closes it onto the sign-in screen (${JSON.stringify(after)})`);

  // 2. A player: the home link puts /support in the address; the browser's «Назад» closes it, «Вперёд» opens it again.
  const player = await fresh('player');
  await player.goto(`${BASE}/?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await player.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 120000 });
  let r = await player.evaluate(() => window.__antiVoid.authenticate('register', 'routekot', 'secret-pass-77'));
  if (r?.error === 'auth_usernameTaken') r = await player.evaluate(() => window.__antiVoid.authenticate('login', 'routekot', 'secret-pass-77'));
  await player.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  await sleep(3000);
  await player.evaluate(() => document.querySelector('.baward')?.click());
  await player.keyboard.press('Escape');
  await sleep(500);
  await player.click('.support-pop > button');
  await player.waitForSelector('.support-site', { timeout: 5000 });
  await player.click('.support-site');
  await sleep(1200);
  check(await player.evaluate(() => location.pathname === '/support' && !!document.querySelector('.sup')), 'the home link opens it at /support');
  await player.goBack();
  await sleep(800);
  check(await player.evaluate(() => location.pathname === '/' && !document.querySelector('.sup')), 'the browser’s «Назад» closes it');
  await player.goForward();
  await sleep(1200);
  check(await player.evaluate(() => location.pathname === '/support' && !!document.querySelector('.sup')), '«Вперёд» opens it again');
  await player.evaluate(() => [...document.querySelectorAll('.sup-back button')][0].click());
  await sleep(800);
  check(await player.evaluate(() => location.pathname === '/' && !document.querySelector('.sup')), 'its «Назад» closes it and the address');

  // 3. Back from ЮKassa: /support?order=… waits for the payment and says «Спасибо!»; the address loses the order.
  const order = await player.evaluate(async () => {
    const res = await fetch('/api/support/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${window.__antiVoid.backend.get().token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 100, anon: false, hideAmount: false, sticker: null }),
    });
    return res.json();
  });
  await player.goto(`${BASE}/support?order=${order.id}&e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await player.waitForSelector('.sup-thanks', { timeout: 60000 }).catch(() => null);
  const back = await player.evaluate(() => ({ thanks: !!document.querySelector('.sup-thanks'), search: location.search, path: location.pathname }));
  check(back.thanks && back.path === '/support' && !back.search.includes('order'), `back from ЮKassa: «Спасибо!» (${JSON.stringify(back)})`);
  await player.screenshot({ path: `${OUT}/returned.png` });
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
if (errors.length) {
  failures++;
  log('page errors:', errors.join(' | '));
}
await browser.close();
log(failures ? `FAILED (${failures})` : 'OK');
process.exit(failures ? 1 : 0);
