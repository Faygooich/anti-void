// «На сайте» in the admin: a player who only sits on the home screen shows as on the site, drops
// out when signing out, and the list's «Все | Онлайн | В игре» and the top chips follow. Needs its
// own server whose ADMINS has the admin's name:
//   PORT=8160 DATA_DIR=<empty dir> ADMINS=socboss npm run server
//   BASE=http://localhost:8160/ ADMIN=socboss node e2e/site-presence.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8160/';
const ADMIN = process.env.ADMIN ?? 'socboss';
const OUT = 'e2e/out/site-presence';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c, w) => (c ? log('  ok', w) : (failures++, log('  FAIL', w)));
const PASS = 'secret-pass-123';

const account = async (name) => {
  let r = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password: PASS }) });
  if (!r.ok) r = await fetch(`${BASE}api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: PASS }) });
  return r.json();
};
const api = (s, path, init = {}) => fetch(`${BASE}api${path}`, { ...init, headers: { authorization: `Bearer ${s.token}`, 'content-type': 'application/json', ...(init.headers ?? {}) } });
const boss = await account(ADMIN);
const sitter = `sit_${Math.random().toString(36).slice(2, 7)}`;
const visitor = `vis_${Math.random().toString(36).slice(2, 7)}`;
const ss = await account(sitter);
const vs = await account(visitor);
check(!!boss.token && !!ss.token && !!vs.token, 'accounts');
const userRow = async (name) => (await (await api(boss, `/admin/users?q=${name}`)).json()).users.find((u) => u.username === name);
const stats = async () => (await api(boss, '/admin/stats')).json();

// The bare API: a beat makes one here, away drops at once and keeps the moment.
check((await api(vs, '/me/here', { method: 'POST' })).ok, 'a player may beat');
let v = await userRow(visitor);
check(v.onSite === true && v.playingIn.length === 0, 'after a beat: onSite');
check((await stats()).siteOnline >= 1, 'stats count those on the site');
check((await api(boss, '/admin/stats')).ok && (await api(vs, '/admin/users')).status === 403, 'a player cannot read the admin list');
await api(vs, '/me/here?away=1', { method: 'POST' });
v = await userRow(visitor);
check(v.onSite === false && typeof v.lastSiteAt === 'number' && Date.now() - v.lastSiteAt < 60_000, 'after away: not on the site, last seen kept');
await api(vs, '/me/here', { method: 'POST' }); // back for the screenshots

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADLESS === '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 860 });
const URL_ = `${BASE}?e2e=1`;
const fail = async (e) => {
  await page.screenshot({ path: `${OUT}/0-fail.png` });
  throw e;
};
const signIn = async (name) => {
  await page.goto(URL_);
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  await page.evaluate(async () => {
    if (window.__antiVoid.backend.get()) await window.__antiVoid.logout();
    localStorage.clear();
  });
  await page.goto(URL_);
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) === 'auth') {
    await page.type('input[autocomplete="username"]', name);
    await page.type('input[type="password"]', PASS);
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(() => window.__antiVoid?.backend.get() && !['boot', 'connecting', 'auth'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 }).catch(fail);
  await page.evaluate(() => localStorage.setItem(`anti-void.tutorial.${window.__antiVoid.backend.get().account.id}`, 'done'));
  await page.goto(URL_);
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 }).catch(fail);
  await sleep(1500);
};
const clickText = (sel, text) => page.evaluate((s, t) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t).click(), sel, text);

try {
  // A player who only sits on the home screen.
  await signIn(sitter);
  check(!(await page.evaluate(() => document.hidden)), 'the tab is visible');
  let s = await userRow(sitter);
  check(s.onSite === true, 'sitting on the home screen = on the site');
  await page.evaluate(() => window.__antiVoid.logout());
  await sleep(1000);
  s = await userRow(sitter);
  check(s.onSite === false && Date.now() - s.lastSiteAt < 60_000, 'signing out = gone, last seen kept');

  // The admin's list.
  await signIn(ADMIN);
  await page.evaluate(() => window.__antiVoid.openAdmin());
  await page.waitForFunction(() => document.body.innerText.includes('на сайте:'), { timeout: 20000 }).catch(fail);
  await sleep(800);
  const text = await page.evaluate(() => document.body.innerText);
  check(/на сайте: [1-9]/.test(text), 'chip «на сайте: N»');
  check(text.includes('На сайте'), 'a row says «На сайте»');
  check(/был\(а\) на сайте (только что|\d+ мин назад)/.test(text), 'the one who left: «был(а) на сайте только что»');
  await page.screenshot({ path: `${OUT}/1-all.png` });
  await clickText('.segmented button', 'Онлайн');
  await sleep(400);
  const online = await page.evaluate(() => document.body.innerText);
  check(online.includes(`@${visitor}`) && !online.includes(`@${sitter}`), '«Онлайн»: who is here, not who left');
  await page.screenshot({ path: `${OUT}/2-online.png` });
  await clickText('.segmented button', 'В игре');
  await sleep(400);
  check(!(await page.evaluate((n) => document.body.innerText.includes(n), `@${visitor}`)), '«В игре»: those only on the site are not there');
  await page.screenshot({ path: `${OUT}/3-playing.png` });
} finally {
  await browser.close();
}
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);
