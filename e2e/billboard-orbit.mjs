// A sprite turning to the camera stays on its spot however the camera turns, even late in a long
// object list: it used to step towards the viewer by its place in the whole list (4 mm × index), so
// the 120th object stood half a metre off its spot and swung round it. Two sprites on one spot still
// keep apart (the later in front). Shots from three sides.
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/billboard-orbit.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/billboard-orbit';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 820 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Карусель', `orbit${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  // 120 small things along the back wall, then a table with a cup and a second cup on the same spot.
  for (let i = 0; i < 120; i++) {
    const o = m.createSpatialObject(`п${i}`, -4.5 + (i % 30) * 0.3, -3.5 - Math.floor(i / 30) * 0.1);
    o.size = { w: 0.1, h: 0.1 };
    o.collision = { ...o.collision, enabled: false };
    client.createObject(o);
  }
  const table = m.createSpatialObject('Столик', 1, 1);
  table.id = 'o_table';
  table.billboard = 'none';
  table.tilt = { x: -90, z: 0 };
  table.anchor = { x: 0.5, y: 0.5 };
  table.size = { w: 1.4, h: 0.9 };
  table.position = { x: 1, y: 0.8, z: 1 };
  client.createObject(table);
  for (const id of ['o_cup', 'o_cup2']) {
    const cup = m.createSpatialObject('Чашка', 1, 1);
    cup.id = id;
    cup.scale = 0.34;
    cup.position = { x: 1, y: 0.8, z: 1 };
    cup.collision = { ...cup.collision, enabled: false };
    client.createObject(cup);
  }
  await new Promise((r) => setTimeout(r, 1500));
});
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-2, 3));
await sleep(800);

const off = () =>
  page.evaluate(() => {
    const g = window.__antiVoid.game;
    const view = (id) => [...g.objects.drawables()].find((d) => d.id === id);
    const p = (id) => {
      const v = view(id);
      const w = v.mesh.getWorldPosition(v.mesh.position.clone().set(0, 0, 0));
      v.mesh.parent.localToWorld(w.copy(v.mesh.position));
      return Math.hypot(w.x - 1, w.z - 1);
    };
    const d = (id) => {
      const v = view(id);
      return v.mesh.position.z;
    };
    return { cup: p('o_cup'), cup2: p('o_cup2'), step: d('o_cup2') - d('o_cup') };
  });
const turn = (deg) => page.evaluate((deg) => window.__antiVoid.game.cameraCtl.rotateBy((deg * Math.PI) / 180), deg);

for (const [i, deg] of [0, 60, 60].entries()) {
  await turn(deg);
  await sleep(900);
  const o = await off();
  log(`view ${i}: cup off its spot ${(o.cup * 1000).toFixed(1)} mm, second cup ${(o.cup2 * 1000).toFixed(1)} mm, step ${(o.step * 1000).toFixed(1)} mm`);
  if (o.cup > 0.01 || o.cup2 > 0.01) fail(`a cup stands ${o.cup.toFixed(3)} / ${o.cup2.toFixed(3)} m off its spot`);
  if (!(o.step > 0)) fail('the later cup is not in front of the earlier one');
  await page.screenshot({ path: `${OUT}/0${i}-view.png` });
}

// The old step for comparison: the cup's place in the list (122) times the old 4 mm.
await page.evaluate(() => {
  const v = [...window.__antiVoid.game.objects.drawables()].find((d) => d.id === 'o_cup');
  v.mesh.position.z = 122 * 0.004;
});
for (const [i, deg] of [0, -60, -60].entries()) {
  await turn(deg);
  await sleep(900);
  const o = await off();
  log(`old step, view ${i}: cup off its spot ${(o.cup * 1000).toFixed(1)} mm`);
  await page.screenshot({ path: `${OUT}/1${i}-old.png` });
}

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
