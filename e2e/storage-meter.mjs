// «Память» in «Аккаунт»: the memory meter (the password meter's pill) for a new player as the server
// reports it, then 40% / 80% / 95% / the staff with the server's answer faked in the page.
// Needs the local server and the dev server pointed at it:
//   PORT=8097 DATA_DIR=<dir> node <bundled server>
//   DEV_API=http://127.0.0.1:8097 npx vite --port 5199 --host 127.0.0.1
//   BASE=http://127.0.0.1:5199/ node e2e/storage-meter.mjs        GIF=1 also films the ink pouring in
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5199/';
const API = process.env.API ?? 'http://127.0.0.1:8097';
const OUT = process.env.OUT ?? 'e2e/out/storage-meter';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MB = 1024 * 1024;
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  log(ok ? 'ok  ' : 'FAIL', what);
};

// The server's own answer for a fresh account.
const name = `mem_${Math.random().toString(36).slice(2, 6)}`;
const password = 'Secret-pass-24';
const reg = await fetch(`${API}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password }) }).then((r) => r.json());
const token = reg.token ?? reg.session?.token;
const real = await fetch(`${API}/api/me/storage`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json());
check(real.used === 0 && real.limit === 300 * MB, `GET /api/me/storage for a new player: ${JSON.stringify(real)}`);
const anon = await fetch(`${API}/api/me/storage`);
check(anon.status === 401, `GET /api/me/storage without an account: ${anon.status}`);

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
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: 1280, height: 800 });
// The dev server may reload the page once while it optimizes its dependencies.
await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 }).catch((e) => log('goto:', e.message));
await sleep(3000);
await page.waitForFunction(() => !!window.__antiVoid && !!document.querySelector('input[autocomplete="username"]'), { timeout: 120000 });
const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 40000 }, n);
const r = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, password);
log('login', JSON.stringify(r));
await waitScreen('home');

// «Память» is the card's first section (the password meter is in the next one).
const label = () => page.evaluate(() => {
  const s = document.querySelector('.card section');
  return (s?.querySelector('.pw-meter-label') ?? s?.querySelector('.muted'))?.textContent.trim();
});
const tone = () => page.evaluate(() => document.querySelector('.card section')?.querySelector('.pw-meter')?.className ?? 'no meter');
const clip = () =>
  page.evaluate(() => {
    const r = document.querySelector('.card section').getBoundingClientRect();
    return { x: Math.floor(r.x) - 12, y: Math.floor(r.y) - 12, width: Math.ceil(r.width) + 24, height: Math.ceil(r.height) + 24 };
  });
/** Opens «Аккаунт» afresh with /api/me/storage answering `fake` (null: the real server). */
const open = async (fake) => {
  await page.evaluate((f) => {
    const w = window;
    w.__realFetch ??= w.fetch.bind(w);
    w.fetch = (url, init) => (f && String(url).includes('/api/me/storage') ? Promise.resolve(new Response(JSON.stringify(f), { headers: { 'Content-Type': 'application/json' } })) : w.__realFetch(url, init));
    w.__antiVoid.home();
  }, fake);
  await waitScreen('home');
  await page.evaluate(() => window.__antiVoid.openAccount());
  await waitScreen('account');
  await page.waitForFunction(() => !!document.querySelector('.card section .pw-meter-label, .card section .muted'), { timeout: 10000 });
};
const shot = async (n) => {
  await sleep(1200);
  await page.screenshot({ path: `${OUT}/${n}.png`, clip: await clip() });
  log('shot', n);
};

await open(null);
check((await label()) === '0 / 300 МБ', `new player: «${await label()}»`);
await shot('0-new');

const states = [
  ['1-40', { used: 120 * MB, limit: 300 * MB }, '120 / 300 МБ', 'pw-strong'],
  ['2-80', { used: 241.4 * MB, limit: 300 * MB }, '241 / 300 МБ', 'pw-medium'],
  ['3-95', { used: 287 * MB, limit: 300 * MB }, '287 / 300 МБ', 'pw-weak'],
  ['4-small', { used: 3.46 * MB, limit: 300 * MB }, '3,5 / 300 МБ', 'pw-strong'],
];
for (const [n, fake, text, cls] of states) {
  await open(fake);
  check((await label()) === text && (await tone()).includes(cls), `${n}: «${await label()}» ${await tone()}`);
  await shot(n);
}
await open({ used: 1234 * MB, limit: null });
check((await label()) === 'Занято 1234 МБ, без лимита' && (await tone()) === 'no meter', `staff: «${await label()}»`);
await shot('5-staff');

if (process.env.GIF === '1') {
  // The ink pouring in as «Аккаунт» opens, at 80%.
  await open({ used: 241.4 * MB, limit: 300 * MB });
  await page.evaluate(() => window.__antiVoid.home());
  await waitScreen('home');
  const dir = `${OUT}/frames/pour`;
  mkdirSync(dir, { recursive: true });
  await page.evaluate(() => window.__antiVoid.openAccount());
  await waitScreen('account');
  await page.waitForFunction(() => !!document.querySelector('.card section .pw-meter-label'), { timeout: 10000 });
  const c = await clip();
  const times = [];
  const end = Date.now() + 2200;
  while (Date.now() < end) {
    const t = Date.now();
    await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png`, clip: c });
    times.push(t);
  }
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed pour', times.length, 'frames');
}

check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
await browser.close();
log(failed ? `${failed} FAILED` : 'all ok');
process.exit(failed ? 1 : 0);
