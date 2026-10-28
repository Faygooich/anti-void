// The spawn point: set by a click on the floor or typed in, with markers for every coordinate
// in the open editor forms. Uses the Pages edition: npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/spawn-point.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/spawn';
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
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Спавн', `spawn${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(600);
};
const spawn = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.spawn);
const editorState = () => page.evaluate(() => window.__antiVoid.game.stores.editor.get());

// An object whose rules send the Матия somewhere, and a Blinkie to another room with its own arrival.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const lever = m.createSpatialObject('рычаг', -2, -1);
  lever.id = 'o_lever';
  lever.rules = [
    { id: 'r1', enabled: true, trigger: { type: 'click' }, conditions: [{ type: 'always' }], actions: [{ type: 'moveMatia', x: 3, z: 2 }, { type: 'moveObject', relative: true, x: 0, y: 1.5, z: 1 }], cooldown: 1 },
  ];
  client.createObject(lever);
  const blinkie = m.createBlinkieObject('блинки', 2, -2);
  blinkie.id = 'o_blinkie';
  const go = blinkie.rules[0].actions[0];
  Object.assign(go, { handle: '@other_room', customArrival: true, x: -3, z: 3 });
  client.createObject(blinkie);
  await new Promise((r) => setTimeout(r, 800));
});

// The editor, room tab: the spawn marker stands at the Матия's feet, the spawn section is open.
await clickText('Меню');
await clickText('Редактор');
await sleep(1500);
await clickText('Комната');
await sleep(800);
await shot('01-room-tab-spawn-marker');

// Pick with a click: the ghost follows the cursor, a click on the floor sets the spawn.
await clickText('Установить точку спавна');
let e = await editorState();
if (!e.placing || e.pickWhat !== 'floor') fail(`pick not armed: ${JSON.stringify(e)}`);
// Aim at a floor spot through the camera.
const target = { x: 3, z: 2.5 };
const px = await page.evaluate((t) => {
  const g = window.__antiVoid.game;
  const v = new (g.engine.camera.position.constructor)(t.x, 0, t.z).project(g.engine.camera);
  const r = g.engine.canvas.getBoundingClientRect();
  return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
}, target);
await page.mouse.move(px.x - 40, px.y - 20);
await page.mouse.move(px.x, px.y, { steps: 6 });
await sleep(500);
await shot('02-picking-ghost');
await page.mouse.click(px.x, px.y);
await sleep(1000);
const s1 = await spawn();
log('spawn after click', s1);
if (Math.abs(s1.x - target.x) > 0.15 || Math.abs(s1.y - target.z) > 0.15) fail(`spawn not at the clicked spot: ${JSON.stringify(s1)}`);
e = await editorState();
if (e.placing) fail('pick still armed after a click');
await shot('03-spawn-moved');

// Esc cancels an armed pick.
await clickText('Установить точку спавна');
await page.keyboard.press('Escape');
await sleep(300);
e = await editorState();
if (e.placing) fail('Esc did not cancel the pick');

// Typing moves it too.
const xInput = await page.$('.object-panel input[inputmode=decimal]');
await xInput.click({ count: 3 });
await page.keyboard.press('Backspace');
await xInput.type('-4');
await page.keyboard.press('Enter');
await sleep(1200);
const s2 = await spawn();
log('spawn after typing', s2);
if (Math.abs(s2.x + 4) > 0.01) fail(`typed X not applied: ${JSON.stringify(s2)}`);
await shot('04-spawn-typed');

// The lever's form: its own position, "Move Матия" and "Move object" markers.
await page.evaluate(() => window.__antiVoid.game.select('o_lever'));
await sleep(1200);
await clickText('Взаимодействие', '.section > button');
await sleep(800);
await shot('05-lever-markers');

// The Blinkie: its arrival in another room, drawn here with the room's @id in the label.
await page.evaluate(() => window.__antiVoid.game.select('o_blinkie'));
await sleep(1500);
await shot('06-blinkie-markers');

// A poster: its spot and a "Move object" target both lie on its own wall.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const poster = m.createWallObject('постер', 'north', -1, 1.8);
  poster.id = 'o_poster';
  poster.rules = [{ id: 'r2', enabled: true, trigger: { type: 'click' }, conditions: [{ type: 'always' }], actions: [{ type: 'moveObject', relative: true, x: 2.5, y: 0.5, z: 0 }], cooldown: 1 }];
  client.createObject(poster);
  await new Promise((r) => setTimeout(r, 800));
  window.__antiVoid.game.select('o_poster');
});
await sleep(1500);
await shot('06b-poster-markers');

// Out of the editor: no markers; a new arrival lands around the spawn.
await clickText('Готово');
await sleep(800);
await shot('07-editor-closed');
const landed = await page.evaluate(() => {
  const g = window.__antiVoid.game;
  g.arriveAt(null);
  return { x: g.player.x, z: g.player.z };
});
const s3 = await spawn();
const d = Math.hypot(landed.x - s3.x, landed.z - s3.y);
log('arrived at', landed, 'distance from spawn', d.toFixed(2));
if (d > 1.3) fail('arrival not around the spawn point');

if (errors.length) fail(`page errors:\n${errors.join('\n')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
