// Phones and tablets on their side: the home menu, the profile and the game, next to a PC of the
// same height. Shots go to e2e/out/land/<pass>-<screen>-<what>.png.
//   (dev site on 5173)  node e2e/landscape.mjs [pass]        HEADED=1 to watch
// Touch screens are emulated as fingers ((hover: none) and (pointer: coarse)); SCREENS=a,b picks some.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const PASS = process.argv[2] ?? 'now';
const OUT = 'e2e/out/land';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ALL = [
  ['phone', 844, 390, true],
  ['phone-small', 740, 360, true],
  ['tab-s10', 1333, 800, true],
  ['tab-small', 1024, 600, true],
  ['pc', 1366, 768, false],
];
const pick = process.env.SCREENS?.split(',');
const SCREENS = pick ? ALL.filter((s) => pick.includes(s[0])) : ALL;
const PASSWORD = 'secret-pass-123';
const USER = `land_${Math.random().toString(36).slice(2, 7)}`;

const launch = (touch) =>
  puppeteer.launch({
    browser: 'firefox',
    executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
    headless: process.env.HEADED !== '1',
    protocol: 'webDriverBiDi',
    args: ['-remote-allow-system-access'],
    extraPrefsFirefox: touch ? { 'ui.primaryPointerCapabilities': 1, 'ui.allPointerCapabilities': 1 } : {},
    timeout: 400000,
    protocolTimeout: 400000,
  });

const r = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: USER, password: PASSWORD }) });
log('registered', USER, r.status);

for (const touch of [true, false]) {
  const screens = SCREENS.filter((s) => s[3] === touch);
  if (!screens.length) continue;
  const browser = await launch(touch);
  const page = await browser.newPage();
  page.on('pageerror', (e) => log('  PAGE ERROR', e.message));
  await page.setViewport({ width: screens[0][1], height: screens[0][2] });
  await page.goto(`${BASE}?e2e=1`, { timeout: 300000 });
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'auth') await page.evaluate(() => window.__antiVoid.logout());
  await sleep(500);
  const err = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), USER, PASSWORD);
  if (err) throw new Error(err);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await sleep(1500);
  await page.evaluate(() => [...document.querySelectorAll('.tut-invite button')].at(-1)?.click());
  if (touch)
    await page.evaluate(async () => {
      const a = window.__antiVoid;
      a.createMatia({ kind: 'home' });
      await new Promise((r) => setTimeout(r, 500));
      await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
    });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  for (const [name, w, h] of screens) {
    await page.setViewport({ width: w, height: h });
    await sleep(1500);
    await page.evaluate(() => scrollTo(0, 0));
    const home = await page.evaluate(() => {
      const s = document.scrollingElement;
      const col = document.querySelector('.home');
      const sc = [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY));
      return { touch: document.documentElement.classList.contains('touch'), docScroll: s.scrollHeight - s.clientHeight, home: col && Math.round(col.getBoundingClientRect().height), scrollers: sc.map((e) => `${e.className}`.slice(0, 40) + ':' + (e.scrollHeight - e.clientHeight)) };
    });
    log(name, 'home', JSON.stringify(home));
    await page.screenshot({ path: `${OUT}/${PASS}-${name}-home.png` });
    await page.evaluate((u) => window.__antiVoid.openProfile(u), USER);
    await sleep(2000);
    await page.screenshot({ path: `${OUT}/${PASS}-${name}-profile.png` });
    await page.evaluate(() => document.querySelector('.profile-close')?.click());
    await sleep(600);
    // «Настройки» with «Устройство» in it.
    await page.evaluate(() => [...document.querySelectorAll('.home-links .link-btn')][0]?.click());
    await sleep(1200);
    await page.screenshot({ path: `${OUT}/${PASS}-${name}-settings.png` });
    await page.keyboard.press('Escape');
    await sleep(600);
  }
  // The game: a fresh room of our own, on every screen.
  await page.evaluate(() => window.__antiVoid.createSubspace('Альбом', `land${Math.random().toString(36).slice(2, 8)}`, null));
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(3000);
  for (const [name, w, h] of screens) {
    await page.setViewport({ width: w, height: h });
    await sleep(2000);
    await page.screenshot({ path: `${OUT}/${PASS}-${name}-game.png` });
  }
  if (touch) {
    // The joystick under the chat, and the chat open with a few lines in it.
    await page.evaluate(() => localStorage.setItem('anti-void.touchControls', 'joystick'));
    await page.reload({ timeout: 300000 });
    await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 90000 });
    await sleep(3000);
    for (const [name, w, h] of screens) {
      await page.setViewport({ width: w, height: h });
      await sleep(1500);
      await page.screenshot({ path: `${OUT}/${PASS}-${name}-joy.png` });
    }
  }
  await browser.close();
}

// A Galaxy Tab S10 Lite with its S Pen: Android, but the browser says it hovers with a fine pointer.
if (!pick || pick.includes('tab-pen')) {
  const browser = await launch(false);
  const page = await browser.newPage();
  await page.setViewport({ width: 1333, height: 800 });
  const check = async (ua, what) => {
    await page.setUserAgent(ua);
    await page.goto(`${BASE}?e2e=1`, { timeout: 300000 });
    await page.waitForFunction(() => window.__antiVoid?.screen.get().name !== 'boot', { timeout: 60000 });
    const r = await page.evaluate(() => ({ touch: document.documentElement.classList.contains('touch'), hover: matchMedia('(hover: hover)').matches, ua: navigator.userAgent.slice(0, 60) }));
    log(what, JSON.stringify(r));
  };
  await check('Mozilla/5.0 (Linux; Android 15; SM-X236B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'tab-pen chrome');
  await check('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Safari/537.36', 'tab-pen samsung desktop-mode (no touch points here, so PC expected)');
  await check('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'windows pc');
  await browser.close();
}
log('done');
