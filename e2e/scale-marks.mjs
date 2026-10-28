// The Матия editor's size marks: a diorama of an ordinary room around the Матия at true size.
// Shots at heights 60 %, 100 % and 150 %, then the same on a phone's width.
// Needs the local server and the dev server pointed at it:
//   PORT=8081 DATA_DIR=<dir> npm run server
//   DEV_API=http://127.0.0.1:8081 npx vite --port 5193 --host 127.0.0.1
//   BASE=http://127.0.0.1:5193/ node e2e/scale-marks.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5193/';
const OUT = process.env.OUT ?? 'e2e/out/scale-marks';
const USER = 'scalemarks';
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
// The proportions live on the second step.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Дальше'))?.click());
await sleep(800);

const setHeight = async (percent) => {
  await page.evaluate((p) => {
    const label = [...document.querySelectorAll('.slider span')].find((s) => s.textContent.trim() === 'Рост');
    const field = label.closest('.slider').querySelector('.slider-value');
    field.focus();
    field.value = '';
    return p;
  }, percent);
  await page.keyboard.type(String(percent));
  await page.keyboard.press('Enter');
  await sleep(2500); // the camera glides to the new framing
};

for (const [w, h, tag] of [
  [1440, 900, 'desk'],
  [390, 844, 'phone'],
]) {
  await page.setViewport({ width: w, height: h });
  await sleep(800);
  for (const p of [60, 100, 150]) {
    await setHeight(p);
    await page.evaluate(() => document.querySelector('.stage-canvas').scrollIntoView({ block: 'center' }));
    await sleep(300);
    await page.screenshot({ path: `${OUT}/${tag}-${p}.png` });
    log('shot', tag, p);
  }
}

// Walking turns the Матия every few seconds: the room stays put.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'бежит')?.click());
await sleep(1800);
await page.screenshot({ path: `${OUT}/phone-run.png` });
log('shot run');

log(errors.length ? `page errors: ${errors.join(' | ')}` : 'no page errors');
await browser.close();
