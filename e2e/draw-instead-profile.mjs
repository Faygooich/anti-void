// The pencil in a profile: the avatar drawn instead of chosen, saved with the profile.
// Needs the server edition with a fresh DATA_DIR:
//   npm run build && PORT=8197 DATA_DIR=<empty dir> OPEN_REGISTRATION=1 npm run server
//   BASE=http://127.0.0.1:8197/ node e2e/draw-instead-profile.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8197/';
const OUT = 'e2e/out/draw-instead';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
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
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const shot = async (name) => {
  await sleep(350);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(500);
};

const user = `draw_${Math.random().toString(36).slice(2, 7)}`;
const reg = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: user, password: 'secret-pass-123' }) });
const session = await reg.json();
check(reg.ok, `registered @${user}`);
await page.goto(`${BASE}?e2e=1`);
await page.evaluate((s) => localStorage.setItem('anti-void.session', JSON.stringify(s)), session);
await page.goto(`${BASE}?e2e=1`);
await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) === 'auth') {
  // The session isn't kept under that key: sign in through the form.
  await page.type('input[autocomplete="username"]', user);
  await page.type('input[type="password"]', 'secret-pass-123');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'auth', { timeout: 20000 });
}
await page.evaluate(async () => {
  const a = window.__antiVoid;
  if (a.screen.get().name !== 'matiaCreate' && a.screen.get().name !== 'matiaEditor') a.createMatia({ kind: 'home' });
  await new Promise((r) => setTimeout(r, 600));
  await a.finishMatia({ ...a.screen.get().character, name: 'Рисую' }, { kind: 'home' });
});
await sleep(1500);
await page.evaluate((u) => window.__antiVoid.openProfile(u), user);
await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
await clickText('Редактировать');
const r = await page.$eval('.pf-avatar', (e) => {
  const b = e.getBoundingClientRect();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
});
await page.mouse.click(r.x, r.y);
await page.waitForFunction(() => document.querySelector('.pf-pop-avatar .draw-open-btn'), { timeout: 5000 });
await shot('20-profile-avatar-panel');
await page.click('.pf-pop-avatar .draw-open-btn');
await page.waitForFunction(() => document.querySelector('.draw-dialog .draw-canvas'), { timeout: 10000 });
await sleep(500);
const c = await page.$eval('.draw-dialog .draw-canvas', (el) => {
  el.scrollIntoView({ block: 'nearest' });
  const b = el.getBoundingClientRect();
  return { x: b.x, y: b.y, w: b.width, h: b.height };
});
await page.mouse.move(c.x + c.w * 0.2, c.y + c.h * 0.2);
await page.mouse.down();
for (let i = 1; i <= 15; i++) await page.mouse.move(c.x + c.w * (0.2 + 0.04 * i), c.y + c.h * (0.2 + 0.04 * i));
await page.mouse.up();
await shot('21-profile-drawing');
await clickText('Готово', '.draw-dialog button');
const shown = await page.waitForFunction(() => document.querySelector('.pf-avatar-clip img'), { timeout: 10000 }).then(() => true, () => false);
check(shown, 'the drawing became the avatar');
await shot('22-profile-avatar-drawn');
await clickText('Сохранить', '.pf-savebar button');
const saved = await page.waitForFunction(() => !document.querySelector('.pf-savebar'), { timeout: 10000 }).then(() => true, () => false);
check(saved, 'the profile saved');
const v = await page.evaluate((u) => window.__antiVoid.loadProfile(u), user);
check(!!v?.profile?.avatar?.asset, `the saved profile has the avatar ${v?.profile?.avatar?.asset?.slice(0, 8)}`);
await shot('23-profile-saved');

if (errors.length) log('page errors:', errors);
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);
