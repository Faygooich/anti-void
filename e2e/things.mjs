// Логика, фаза 4 in the real game: the café's steps 6 and 8. E at the counter puts a cup in the
// Матия's hand (seen in its temperament's manner), E at the sink with it takes it and counts it;
// a machine pours temporary copies of a hidden cup; G throws away only what may be thrown away.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/things.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/things';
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
await page.evaluate(async (profile) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  const c = a.screen.get().character;
  await a.finishMatia({ ...c, name: 'Тест', ...(profile ? { profileId: profile } : {}) }, { kind: 'home' });
  await a.createSubspace('Кафе', `cafe${Math.random().toString(36).slice(2, 8)}`, null);
}, process.env.PROFILE ?? null);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const press = async (code) => {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.down(code);
  await sleep(100);
  await page.keyboard.up(code);
  await sleep(500);
};
const goTo = (x, z) => page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x, z), x, z);
const mine = () => page.evaluate(() => {
  const c = window.__antiVoid.screen.get().session.client;
  return c.heldItems.get()[c.selfId] ?? null;
});
const vars = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.variables);
const copies = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.filter((o) => o.temp).length);

// A cup picture drawn here, stored like an upload.
await page.evaluate(async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#3a2a1e';
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(12, 18, 32, 38, 6);
  g.fill();
  g.stroke();
  g.beginPath();
  g.arc(48, 34, 9, -Math.PI / 2, Math.PI / 2);
  g.stroke();
  g.fillStyle = '#6b4226';
  g.fillRect(16, 22, 24, 8);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  const meta = await window.__antiVoid.persistence.assets.importFile(blob, 'cup.png', 'image');
  window.__cup = meta.id;
});

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const cup = window.__cup;
  const counter = m.createSpatialObject('Стойка', -2, -1);
  counter.id = 'o_counter';
  counter.rules = [{ id: 'give', name: 'Чашка', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'giveItem', name: 'чашка', image: cup, droppable: false }], cooldown: 0.5 }];
  const sink = m.createSpatialObject('Мойка', 3, -1);
  sink.id = 'o_sink';
  sink.rules = [
    {
      id: 'wash',
      name: 'Мыть',
      enabled: true,
      trigger: { type: 'useItem', item: 'чашка' },
      conditions: [],
      actions: [
        { type: 'takeItem', item: 'чашка' },
        { type: 'setVar', scope: 'subspace', name: 'вымыто', op: 'add', value: 1 },
        { type: 'showText', text: 'Чисто!', seconds: 2 },
      ],
      cooldown: 0.5,
    },
  ];
  const tmpl = m.createSpatialObject('Чашка', 0, 3);
  tmpl.id = 'o_cup';
  tmpl.visible = false;
  tmpl.sprite = { ...tmpl.sprite, assetId: cup, frameWidth: 64, frameHeight: 64 };
  tmpl.size = { w: 0.35, h: 0.35 };
  const machine = m.createSpatialObject('Кофемашина', 0, -3);
  machine.id = 'o_machine';
  machine.rules = [{ id: 'pour', name: 'Налить', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'spawnCopy', template: 'o_cup', relative: true, x: 0.6, y: 0, z: 0.6, minutes: 0.2 }], cooldown: 0.3 }];
  const ball = m.createSpatialObject('Мячи', 2, 2);
  ball.id = 'o_ball';
  ball.rules = [{ id: 'ball', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'giveItem', name: 'мяч', image: null, droppable: true }], cooldown: 0.5 }];
  for (const o of [counter, sink, tmpl, machine, ball]) client.createObject(o);
  await new Promise((r) => setTimeout(r, 900));
});

// Step 6: the cup in the hand.
await goTo(-2, -0.2);
await sleep(700);
await press('KeyE');
await sleep(600);
if ((await mine())?.name !== 'чашка') fail(`no cup in hand: ${JSON.stringify(await mine())}`);
await shot('01-cup');
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(0.5, 0.5));
await sleep(900);
await shot('02-walking-with-cup');
// G does nothing: this cup may not be thrown away.
await press('KeyG');
if ((await mine())?.name !== 'чашка') fail('G threw away a cup that may not be thrown away');

// Step 8: the sink takes it.
await goTo(3, -0.2);
await sleep(800);
await shot('03-at-sink');
await press('KeyE');
await sleep(600);
if (await mine()) fail(`the sink left the cup: ${JSON.stringify(await mine())}`);
if ((await vars())['вымыто'] !== 1) fail(`washed: ${JSON.stringify(await vars())}`);
await shot('04-washed');

// A ball may be thrown away with G.
await goTo(2, 2.8);
await sleep(700);
await press('KeyE');
await sleep(500);
if ((await mine())?.name !== 'мяч') fail('no ball');
await press('KeyG');
await sleep(400);
if (await mine()) fail('G did not throw the ball away');

// Copies: a click on the machine pours a cup; it is gone after its 12 seconds.
await page.evaluate(() => window.__antiVoid.screen.get().session.client.interact('o_machine', 'click'));
await sleep(500);
await page.evaluate(() => window.__antiVoid.screen.get().session.client.interact('o_machine', 'click'));
await sleep(600);
if ((await copies()) !== 2) fail(`copies: ${await copies()}`);
await goTo(0, -1.5);
await sleep(800);
await shot('05-copies');
await sleep(12_500);
if ((await copies()) !== 0) fail(`copies left after their time: ${await copies()}`);

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
