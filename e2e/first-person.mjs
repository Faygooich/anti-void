// First person: zoom in past the closest orbit and the camera steps into the Матия's eyes;
// walk, look around by dragging, zoom back out. Screenshots of the glide both ways.
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/first-person.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/first-person';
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
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Глаза', `eyes${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const view = () =>
  page.evaluate(() => {
    const g = window.__antiVoid.game;
    const c = g.engine.camera;
    return { fp: g.stores.firstPerson.get(), fov: c.fov, y: c.position.y, selfVisible: g.avatar.root.visible };
  });

await page.mouse.move(640, 400);
await page.screenshot({ path: `${OUT}/0-orbit.png` });
// Zoom to the closest orbit, then keep going.
for (let i = 0; i < 9; i++) {
  await page.mouse.wheel({ deltaY: -100 });
  await sleep(60);
}
await sleep(700);
let v = await view();
log('after wheel in', v);
check(!v.fp, 'the closest orbit alone does not step in');
await page.mouse.wheel({ deltaY: -100 });
await page.mouse.wheel({ deltaY: -100 });
let elapsed = 0;
for (const ms of [120, 250, 400, 900]) {
  await sleep(ms - elapsed);
  elapsed = ms;
  await page.screenshot({ path: `${OUT}/1-in-${ms}ms.png` });
}
v = await view();
log('first person', v);
check(v.fp, 'first person on');
check(v.fov > 60, 'wide lens');
check(!v.selfVisible, 'own figure hidden');

// Walk forward and look around with a held drag (headless has no pointer lock).
await page.keyboard.down('KeyW');
await sleep(900);
await page.keyboard.up('KeyW');
await sleep(300);
await page.screenshot({ path: `${OUT}/2-walked.png` });
await page.mouse.move(640, 400);
await page.mouse.down();
for (let i = 1; i <= 12; i++) {
  await page.mouse.move(640 + i * 20, 400);
  await sleep(16);
}
await page.mouse.up();
await sleep(300);
await page.screenshot({ path: `${OUT}/3-looked.png` });

// Zoom back out.
await page.mouse.wheel({ deltaY: 100 });
await page.mouse.wheel({ deltaY: 100 });
await sleep(200);
await page.screenshot({ path: `${OUT}/4-out-200ms.png` });
await sleep(900);
await page.screenshot({ path: `${OUT}/5-orbit-again.png` });
v = await view();
log('back out', v);
check(!v.fp, 'first person off');
check(v.selfVisible, 'own figure back');
check(Math.abs(v.fov - 30) < 0.5, 'orbit lens back');

check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
