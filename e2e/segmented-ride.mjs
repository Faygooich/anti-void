// The «Мои / Доступные мне / Публичные» plate: does it ride smoothly? Samples every frame while the
// tabs are switched - the time between frames and where the plate is.
// Needs a server with a fresh DATA_DIR and the dev server pointed at it:
//   PORT=8091 DATA_DIR=<empty dir> npm run server
//   DEV_API=http://127.0.0.1:8091 npx vite --port 5197 --host 127.0.0.1
//   BASE=http://127.0.0.1:5197/ node e2e/segmented-ride.mjs          HEADED=1 to watch
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}?e2e=1`, { timeout: 120000 }).catch(() => page.goto(`${BASE}?e2e=1`, { timeout: 120000 }));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 120000 });
const user = `ride${Math.random().toString(36).slice(2, 7)}`;
const err = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), user);
if (err) throw new Error(JSON.stringify(err));
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 40000 });
await page.evaluate(async (u) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((r) => setTimeout(r, 500));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  for (let i = 0; i < 4; i++) {
    await a.createSubspace(`Комната ${i}`, `${u}r${i}`, null);
    await new Promise((r) => setTimeout(r, 800));
    a.home();
    await new Promise((r) => setTimeout(r, 800));
  }
  a.openWorlds();
}, user);
await page.waitForSelector('.world-bar .segmented button');
await new Promise((r) => setTimeout(r, 2000));
log('on the subspaces screen');

const run = (order) =>
  page.evaluate(async (order) => {
    const root = document.querySelector('.world-bar .segmented');
    const plate = root.querySelector('.segmented-thumb');
    const buttons = [...root.querySelectorAll('button')];
    const out = [];
    for (const i of order) {
      const frames = [];
      let masks = 0;
      let lastMask = plate.style.getPropertyValue('--sk-fill-mask');
      const t0 = performance.now();
      buttons[i].click();
      await new Promise((done) => {
        const tick = (t) => {
          const m = plate.style.getPropertyValue('--sk-fill-mask');
          if (m !== lastMask) {
            masks++;
            lastMask = m;
          }
          frames.push([Math.round(t - t0), Math.round(new DOMMatrix(getComputedStyle(plate).transform).m41), plate.offsetWidth]);
          if (t - t0 < 700) requestAnimationFrame(tick);
          else done();
        };
        requestAnimationFrame(tick);
      });
      const gaps = frames.map((f, k) => (k ? f[0] - frames[k - 1][0] : f[0]));
      out.push({ to: i, firstFrame: frames[0][0], maxGap: Math.max(...gaps), n: frames.length, masks, path: frames.slice(0, 14).map((f) => `${f[0]}:${f[1]}/${f[2]}`).join(' ') });
      await new Promise((r) => setTimeout(r, 300));
    }
    return out;
  }, order);

for (const r of await run([1, 2, 0, 2, 1, 0, 1, 2, 0])) log(JSON.stringify(r));
if (errors.length) log('errors', errors);
await browser.close();
