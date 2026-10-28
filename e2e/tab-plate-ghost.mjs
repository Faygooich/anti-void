// The «Мои / Доступные мне / Публичные» plate riding to a tab of another width: its outline must stay
// one line. The old shape kept a moment under the new one (surfaces.ts setMasks) was stretched to the new
// width and showed as a second oval inside the outline. Counts the layers of the plate's masks right
// after each switch and screenshots the bar then.
//   PORT=8191 DATA_DIR=<empty dir> node dist-server/server.mjs ; DEV_API=http://127.0.0.1:8191 npx vite --port 5197
//   BASE=http://localhost:5197/ node e2e/tab-plate-ghost.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5197/';
const OUT = 'e2e/out/tab-plate-ghost';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ok', what);
  else {
    failures++;
    log('  FAIL', what);
  }
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
const user = `ghost${Math.random().toString(36).slice(2, 7)}`;
const err = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-1'), user);
if (err) throw new Error(JSON.stringify(err));
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 40000 });
await page.evaluate(() => window.__antiVoid.openWorlds());
await page.waitForSelector('.world-bar .segmented button');
await new Promise((r) => setTimeout(r, 1500));
mkdirSync(OUT, { recursive: true });

const bar = await page.$('.world-bar .segmented');
for (const [i, name] of [[1, 'shared'], [2, 'public'], [0, 'mine'], [1, 'shared-again']]) {
  const layers = await page.evaluate(async (i) => {
    const root = document.querySelector('.world-bar .segmented');
    const plate = root.querySelector('.segmented-thumb');
    const count = (k) => plate.style.getPropertyValue(k).split('), url(').length;
    const before = plate.style.getPropertyValue('--sk-ring-mask');
    root.querySelectorAll('button')[i].click();
    // Until the new shape is set (decoded), then as it is set.
    const t0 = performance.now();
    while (plate.style.getPropertyValue('--sk-ring-mask') === before && performance.now() - t0 < 1000) await new Promise((r) => requestAnimationFrame(r));
    return { ring: count('--sk-ring-mask'), fill: count('--sk-fill-mask'), ms: Math.round(performance.now() - t0) };
  }, i);
  await bar.screenshot({ path: `${OUT}/${name}.png` });
  log(`  ${name}: new shape after ${layers.ms} ms, ring ${layers.ring} layer(s), fill ${layers.fill}`);
  check(layers.ring === 1, `${name}: the plate's line is one line`);
  await new Promise((r) => setTimeout(r, 600));
}
check(!errors.length, `no page errors ${errors.join('; ')}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'ALL OK');
process.exit(failures ? 1 : 0);
