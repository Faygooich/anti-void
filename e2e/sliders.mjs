// Every slider on the site is the one `RangeBar` / `Slider` from ui/primitives/controls: shots of the
// music panel (volume) and the room editor's sliders, desktop and a phone (MOBILE=1).
//   BASE=http://127.0.0.1:8097/ node e2e/sliders.mjs        HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8097/';
const MOBILE = process.env.MOBILE === '1';
const OUT = (process.env.OUT ?? 'e2e/out/sliders') + (MOBILE ? '-mobile' : '');
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await (await browser.createBrowserContext()).newPage();
await page.setViewport(MOBILE ? { width: 740, height: 360 } : { width: 1280, height: 800 });
page.on('pageerror', (e) => log('PAGEERROR', e.message));
const waitScreen = (name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && e.getClientRects().length), { timeout: 15000 }, text, selector);
  await page.evaluate((t, s) => [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && e.getClientRects().length).sort((a, b) => a.textContent.length - b.textContent.length)[0].click(), text, selector);
  await sleep(500);
};
const sfx = Math.random().toString(36).slice(2, 6);
await page.goto(`${BASE}?e2e=1${MOBILE ? '&touch' : ''}`);
await waitScreen('auth', 120000);
await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-42'), `sl_${sfx}`);
await waitScreen('home');
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((r) => setTimeout(r, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
});
await sleep(1500);
await page.evaluate((h) => window.__antiVoid.createSubspace("Слайдеры", h, null), `room_${sfx}`);
await waitScreen('game');
await sleep(2500);
await clickText('Музыка', '.hud button, button').catch((e) => log('no music button', e.message));
await sleep(800);
await page.screenshot({ path: `${OUT}/music.png` });
await page.keyboard.press('Escape');
await sleep(400);
const counts = await page.evaluate(() => document.querySelectorAll('input[type=range]').length);
log('range inputs now on screen', counts);
await browser.close();
