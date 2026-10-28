// Церетэл in the real game, with the user's own art: the lotus seat, the cap as its own part
// (over the head at rest, behind it in the wind), arms and cap draw order, every emote. Loads a
// .subspace Матия, walks, runs, stops, plays each emote and saves close-ups of key moments.
// Uses the Pages edition (no account): node node_modules/vite/bin/vite.js --mode pages --port 5190 --host 127.0.0.1
//   FILE=path/to/matia.subspace BASE=http://127.0.0.1:5190/ node e2e/cereteel.mjs      HEADED=1 to watch
import { mkdirSync, readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5190/';
const OUT = process.env.OUT ?? 'e2e/out/cereteel';
const FILE = process.env.FILE;
if (!FILE) throw new Error('FILE=<a .subspace with the Матия> is required');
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

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
const bytes = [...readFileSync(FILE)];
const profile = await page.evaluate(async (bytes) => {
  const a = window.__antiVoid;
  const { readSubspace } = await import('/src/fileformat/readSubspace.ts');
  const read = await readSubspace(new Blob([new Uint8Array(bytes)]), a.persistence.assets);
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...read.character, id: a.screen.get().character.id }, { kind: 'home' });
  await a.createSubspace('Церетэл', `cer${Math.random().toString(36).slice(2, 7)}`, null);
  return read.character.profileId;
}, bytes);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
log('in the room as', profile);
await sleep(2500);

/** A close-up around the Матия (its feet projected to the screen). */
async function shot(name) {
  const box = await page.evaluate(() => {
    const g = window.__antiVoid.game;
    const cam = g.engine.camera;
    const root = g.avatar.root;
    const p = root.getWorldPosition(root.position.clone());
    const top = p.clone();
    top.y += g.avatar.height * 1.05;
    const s = (v) => {
      const q = v.clone().project(cam);
      return { x: (q.x * 0.5 + 0.5) * innerWidth, y: (-q.y * 0.5 + 0.5) * innerHeight };
    };
    const a = s(p);
    const b = s(top);
    const h = Math.max(80, a.y - b.y) * 1.2;
    return { x: Math.max(0, a.x - h * 0.75), y: Math.max(0, b.y - h * 0.12), width: h * 1.5, height: h * 1.1 };
  });
  await page.screenshot({ path: `${OUT}/${name}.png`, clip: box });
}

await shot('00-idle');
const speed = () => page.evaluate(() => { const v = window.__antiVoid.game.avatar; return v.animator?.lastInput?.speed ?? null; });
// Walk left a little (away from the wall behind the spawn), then run back and forth.
await page.keyboard.down('KeyA');
await sleep(700);
await shot('01-walk-a');
await sleep(130);
await shot('02-walk-b');
await page.keyboard.up('KeyA');
await page.keyboard.down('KeyD');
await page.keyboard.down('ShiftLeft');
await sleep(250);
await shot('03-run-start');
await sleep(350);
await shot('04-run');
await sleep(200);
await shot('04-run-b');
await page.keyboard.up('ShiftLeft');
await page.keyboard.up('KeyD');
await sleep(200);
await shot('05-stop-cap-returning');
await sleep(250);
await shot('05-stop-cap-returning-b');
await sleep(1500);
await shot('06-settled');

// A jump: the cap pops up off the head and lands back on it a beat after him, with a bounce.
await page.keyboard.down(' ');
await sleep(80);
await page.keyboard.up(' ');
for (const [name, ms] of [['07-jump-up', 200], ['07-jump-top', 200], ['07-jump-down', 200], ['07-jump-landed', 150], ['07-jump-cap-lands', 150]]) {
  await sleep(ms);
  await shot(name);
}
await sleep(1500);

const moments = {
  behold: [0.2, 1.3, 2.0, 2.5, 2.8, 3.0],
  poof: [0.4, 0.8, 1.35, 1.7],
  selfApplause: [0.5, 1.15, 1.4, 2.9, 3.05],
  beckon: [0.6, 1.7],
  coinFlip: [0.5, 1.0, 1.8],
  crown: [0.7, 1.3, 1.7, 2.5],
};
for (const [id, times] of Object.entries(moments)) {
  await page.evaluate((id) => window.__antiVoid.game.emote(id), id);
  const t0 = Date.now();
  for (const t of times) {
    const wait = t * 1000 - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    await shot(`${id}-${t.toFixed(2)}`);
  }
  await sleep(3500);
}

if (errors.length) log('page errors:', errors.slice(0, 5));
await browser.close();
log(errors.length ? 'page errors' : 'done');
process.exit(errors.length ? 1 : 0);
