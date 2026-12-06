// «Переместить Матию» with a height: she must come out at that height (and fall from there), lower
// than she stood or higher. She starts on a 2 m platform; the rule moves her off it and onto it.
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ node e2e/move-matia-y.mjs   HEADED=1 to watch
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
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
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 820 });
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
  await a.createSubspace('Высота', `movey${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
await sleep(1500);
log('in the room');

// A 2 m platform 4 x 4 m round the middle, and an invisible button on it.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const box = m.createSpatialObject('Платформа', 0, 0);
  box.id = 'o_box';
  box.collision = { enabled: true, width: 4, depth: 4, shapes: [{ kind: 'box', x: 0, y: 1, z: 0, w: 4, h: 2, d: 4, yaw: 0 }] };
  client.createObject(box);
  const btn = m.createSpatialObject('Кнопка', 0.6, 0);
  btn.id = 'o_btn';
  btn.position = { x: 0.6, y: 2, z: 0 };
  btn.collision = { ...btn.collision, enabled: false };
  client.createObject(btn);
  await new Promise((r) => setTimeout(r, 900));
});

const run = async (name, to) => {
  await page.evaluate(async (to) => {
    const client = window.__antiVoid.screen.get().session.client;
    const btn = client.state.subspace.objects.find((o) => o.id === 'o_btn');
    const move = { type: 'moveMatia', relative: false, ...to };
    client.updateObject({ ...btn, rules: [{ id: 'mv', name: 'mv', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [move], cooldown: 0.2 }] });
    await new Promise((r) => setTimeout(r, 400));
    const g = window.__antiVoid.game;
    g.player.teleportFree(0, 0);
    g.player.y = 2.5;
    g.player.vy = 0;
    document.activeElement instanceof HTMLElement && document.activeElement.blur();
  }, to);
  await sleep(1200);
  const before = await page.evaluate(() => window.__antiVoid.game.player.y);
  // Watch her height every frame from the press on.
  await page.evaluate(() => {
    const g = window.__antiVoid.game;
    window.__ys = [];
    const tick = () => {
      window.__ys.push([+g.player.x.toFixed(2), +g.player.y.toFixed(2), +g.player.z.toFixed(2)]);
      if (window.__ys.length < 120) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.keyboard.down('KeyE');
  await sleep(100);
  await page.keyboard.up('KeyE');
  await sleep(2500);
  const ys = await page.evaluate(() => window.__ys);
  // The first frame at the new spot: its height.
  const i = ys.findIndex(([x, , z]) => Math.abs(x - to.x) < 0.05 && Math.abs(z - to.z) < 0.05);
  const first = i >= 0 ? ys[i][1] : null;
  const last = ys[ys.length - 1];
  log(name, `stood ${before.toFixed(2)}, came out at ${first}, then ${JSON.stringify(last)}; frames ${JSON.stringify(ys.slice(Math.max(0, i - 2), i + 6))}`);
  return { first, last };
};

const lower = await run('lower y=1 off the platform', { x: 4, y: 1, z: 0 });
if (lower.first === null || Math.abs(lower.first - 1) > 0.15) fail(`lower: came out at ${lower.first}, not 1`);
// Under a 4.5 m ceiling: as high as her head lets her (4.5 less her height).
const higher = await run('higher y=3 off the platform', { x: 4, y: 3, z: 0 });
if (higher.first === null || Math.abs(higher.first - 3) > 0.15) fail(`higher: came out at ${higher.first}, not 3`);
// No height (Y 0 in the editor): at once on what is under the point, no fall.
const floor = await run('no height off the platform', { x: 4, z: 0 });
if (floor.first !== 0) fail(`no height off the platform: came out at ${floor.first}, not on the floor`);
const onBox = await run('no height on the platform', { x: 1, z: 1 });
if (onBox.first !== 2) fail(`no height on the platform: came out at ${onBox.first}, not on it (2)`);

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
