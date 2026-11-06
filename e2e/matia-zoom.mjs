// The Матия editor's zoom: the wheel brings the camera to the Матия (1x to 6x), it stays put
// while the part or the step changes, the wheel back out returns the whole room.
// Needs the local server and the dev server pointed at it (see scale-marks.mjs):
//   BASE=http://127.0.0.1:5193/ node e2e/matia-zoom.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5193/';
const OUT = process.env.OUT ?? 'e2e/out/matia-zoom';
const USER = 'matiazoom';
const PASS = 'secret-pass';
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
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: 1440, height: 900 });
const app = (fn, ...a) => page.evaluate(fn, ...a);
const waitScreen = (n, timeout = 40000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);

await page.goto(`${BASE}?e2e=1`);
await waitScreen('auth');
const login = await app((u, p) => window.__antiVoid.authenticate('login', u, p), USER, PASS);
if (login) await app((u, p) => window.__antiVoid.authenticate('register', u, p), USER, PASS);
await waitScreen('home');
await app(() => window.__antiVoid.createMatia({ kind: 'home' }));
await waitScreen('editor');
await sleep(1500);

const box = await page.evaluate(() => {
  const r = document.querySelector('.stage-canvas').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.mouse.move(box.x, box.y);
const shot = async (n) => {
  await sleep(2500); // the camera glides
  await page.screenshot({ path: `${OUT}/${n}.png` });
  log('shot', n);
};
await shot('1-whole');
for (let i = 0; i < 4; i++) await page.mouse.wheel({ deltaY: -200 });
await shot('2-closer');
for (let i = 0; i < 30; i++) await page.mouse.wheel({ deltaY: -400 });
await shot('3-max');
// Another part and the next step keep the zoom.
await page.evaluate(() => document.querySelectorAll('.part-pill')[2]?.click());
await sleep(500);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Дальше'))?.click());
await shot('4-kept-next-step');
for (let i = 0; i < 40; i++) await page.mouse.wheel({ deltaY: 400 });
await shot('5-back-out');

log(errors.length ? `page errors: ${errors.join(' | ')}` : 'no page errors');
await browser.close();
