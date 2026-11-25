// «Новогоднее оформление» in «Настройки» (31.12-4.01): switched off, the decorations go and the
// gifts' things stay. Pages edition on a local Vite:
//   BASE=http://127.0.0.1:5197/ HEADED=1 node e2e/ny-decor-off.mjs
// Checks on 31.12: the switch is offered (not on 30.12); off: no garland, no falling snow, plain
// paper, the usual site icon, no snow in a subspace; on again: all back. Shots in e2e/out/ny-decor-off/.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/ny-decor-off';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
};

const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const at = async (iso) => {
  await page.goto(`${BASE}?e2e=1&seasonAt=${iso}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
  await page.evaluate(() => {
    try {
      localStorage.removeItem('anti-void.nyDecor');
    } catch {}
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
  await sleep(3000);
};
const home = () =>
  page.evaluate(() => ({
    garland: !!document.querySelector('.ny-garland'),
    snow: !!document.querySelector('.season-snow'),
    dusk: document.body.dataset.dusk ?? null,
    paper: document.body.style.background || null,
    icon: document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? null,
  }));
const openSettings = async () => {
  // «Настройки» on the home screen, «Настройки F9» in the game's «Меню» (not «Настройки сабспейса»)
  await page.evaluate(() => [...document.querySelectorAll('button, [role=menuitem]')].find((b) => /^Настройки(\s*F9)?$/.test(b.textContent.trim()))?.click());
  await sleep(800);
};
const decorToggle = () => page.evaluateHandle(() => [...document.querySelectorAll('label.toggle')].find((l) => l.textContent.includes('Новогоднее оформление')) ?? null).then((h) => h.asElement());
const closeSettings = async () => {
  await page.keyboard.press('Escape');
  await sleep(1200);
};

try {
  await at('2026-12-30T12:00');
  await openSettings();
  check(!(await decorToggle()), 'on 30.12 the switch is not offered');
  await closeSettings();

  await at('2026-12-31T12:00');
  const on = await home();
  log('  on:', JSON.stringify(on));
  check(on.garland && on.snow && on.dusk === 'night', 'the event home: garland, snow, night paper');
  await page.screenshot({ path: `${OUT}/1-on.png` });
  await openSettings();
  const toggle = await decorToggle();
  check(!!toggle, 'on 31.12 «Новогоднее оформление» is in «Настройки»');
  await page.screenshot({ path: `${OUT}/2-settings.png` });
  await toggle.click();
  await sleep(500);
  await closeSettings();
  const off = await home();
  log('  off:', JSON.stringify(off));
  check(!off.garland && !off.snow && !off.dusk && !off.paper, 'off: no garland, no snow, the usual paper');
  check(!String(off.icon).includes('data:') && !String(off.icon).includes('kolpak'), `off: the usual site icon (${String(off.icon).slice(0, 40)})`);
  await page.screenshot({ path: `${OUT}/3-off.png` });

  // Remembered on this device: after a reload still off.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
  await sleep(2500);
  check(!(await home()).garland, 'still off after a reload');

  // A subspace: no snow in it.
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
    await a.createSubspace('Без снега', `nosnow${Date.now() % 100000}`, null);
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(3000);
  const roomSnow = await page.evaluate(() => window.__antiVoid.game.ambience.seasonSnow);
  check(roomSnow === false, 'off: no snow in the subspace');
  await page.screenshot({ path: `${OUT}/4-room-off.png` });

  // Switched on again (from the game's «Меню» → «Настройки»): the snow comes back in the room.
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Меню')?.click());
  await sleep(600);
  await openSettings();
  const again = await decorToggle();
  check(!!again, 'the switch is in the game\'s «Настройки» too');
  await again.click();
  await sleep(500);
  await closeSettings();
  await page.keyboard.press('Escape');
  await sleep(2500);
  check((await page.evaluate(() => window.__antiVoid.game.ambience.seasonSnow)) === true, 'on again: the snow falls in the subspace');
  await page.screenshot({ path: `${OUT}/5-room-on.png` });
} catch (e) {
  failures++;
  log('FAILED', e.stack ?? e);
  await page.screenshot({ path: `${OUT}/fail.png` }).catch(() => undefined);
}
console.log(errors.length ? 'PAGE ERRORS\n' + [...new Set(errors)].slice(0, 10).join('\n') : 'no page errors');
console.log(failures ? `${failures} FAILED` : 'ALL GREEN');
await browser.close();
process.exit(failures ? 1 : 0);
