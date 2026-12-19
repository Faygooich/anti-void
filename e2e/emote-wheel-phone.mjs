// The emote wheel on a phone (touch mode) on its side (standing up, a room asks to turn it): a tap on «Эмоции» opens it
// in the middle, a tap on a sector plays that emote and the wheel goes; no key labels on touch.
// Uses the Pages edition: npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/emote-wheel-phone.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/emote-wheel-phone';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (ok, msg) => {
  console.log(ok ? 'ok' : 'FAIL', msg);
  if (!ok) process.exitCode = 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: false,
  protocol: 'webDriverBiDi',
  protocolTimeout: 300000,
  timeout: 300000,
  args: ['-remote-allow-system-access'],
});
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: 844, height: 390 });
await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.evaluate(() => localStorage.setItem('anti-void.inputMode', 'touch'));
await page.reload();
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 90000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Колесо', `ewp${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

for (const [name, w, h] of [['landscape', 844, 390], ['small', 740, 360]]) {
  await page.setViewport({ width: w, height: h });
  await sleep(800);
  await page.evaluate(() => document.querySelector('[data-emotes-button]').click());
  await sleep(700);
  const info = await page.evaluate(() => {
    const r = document.querySelector('.emote-wheel-ring')?.getBoundingClientRect();
    return { r: r && { l: r.left, t: r.top, w: r.width, h: r.height }, n: document.querySelectorAll('.emote-wheel .ew-sector').length, kbd: document.querySelectorAll('.emote-wheel .ew-kbd').length, touch: document.documentElement.classList.contains('touch') };
  });
  log(name, JSON.stringify(info));
  check(info.touch && info.n === 3 && info.kbd === 0, `${name}: three sectors, no key labels`);
  check(!!info.r && info.r.l >= 0 && info.r.t >= 0 && info.r.l + info.r.w <= w && info.r.t + info.r.h <= h, `${name}: the wheel fits the screen`);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  // A tap on the third sector (bottom right): Помахать for the calm one.
  const at = await page.evaluate(() => {
    const r = document.querySelector('.emote-wheel-ring').getBoundingClientRect();
    const k = r.width / 460, a = -Math.PI / 2 + ((Math.PI * 2) / 3) * 2;
    return { x: r.left + (230 + 152 * Math.cos(a)) * k, y: r.top + (230 + 152 * Math.sin(a)) * k };
  });
  await page.mouse.click(at.x, at.y);
  await sleep(150);
  const played = await page.evaluate(() => window.__antiVoid.game.avatar.emote ?? null);
  check(played === 'wave', `${name}: a tap on sector 3 plays it (${played})`);
  await sleep(700);
  check(!(await page.evaluate(() => !!document.querySelector('.emote-wheel:not(.float-out)'))), `${name}: the wheel closes`);
  await sleep(2500);
}

const real = errors.filter((e) => !e.includes('downloadable font'));
if (real.length) check(false, `page errors: ${real.join(' | ')}`);
await browser.close();
log(process.exitCode ? 'FAILED' : 'PASSED');
