// Логика, фаза 5 in the real game: the café's steps 5 and 7. A barista NPC (one of your Матии)
// walks to the machine and back and says it arrived; the guest sits at a table and drinks; a
// sign turns smoothly; a ball rolls away when walked into.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/life.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/life';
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
  await a.createSubspace('Кафе', `cafe${Math.random().toString(36).slice(2, 8)}`, null);
});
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
  await sleep(400);
};
const obj = (id) => page.evaluate((id) => window.__antiVoid.screen.get().session.client.state.getObject(id), id);
const vars = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.variables);
const myEmote = () => page.evaluate(() => window.__antiVoid.game.player.emote);

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const a = window.__antiVoid;
  const client = a.screen.get().session.client;
  const me = structuredClone(a.matias.get()[0] ?? a.character.get());
  const barista = m.createSpatialObject('Бариста', -3, -2);
  barista.id = 'o_barista';
  barista.npc = { character: { ...me, name: 'Бариста' } };
  barista.size = { w: 0.7, h: 1.7 };
  barista.anchor = { x: 0.5, y: 0 };
  barista.collision = { ...barista.collision, enabled: false };
  barista.rules = [
    {
      id: 'go',
      name: 'К машине и обратно',
      enabled: true,
      trigger: { type: 'interact' },
      conditions: [],
      actions: [{ type: 'walkRoute', points: [{ x: 1, z: -2 }, { x: 1, z: -3.5 }, { x: -3, z: -2 }], loop: false, speed: 1.4 }],
      cooldown: 1,
    },
    { id: 'there', name: 'Дошёл', enabled: true, trigger: { type: 'arrived' }, conditions: [], actions: [{ type: 'showText', text: 'Ваш кофе!', seconds: 3 }, { type: 'npcEmote', emote: 'wave' }, { type: 'setVar', scope: 'subspace', name: 'рейсов', op: 'add', value: 1 }], cooldown: 0 },
  ];
  const chair = m.createSpatialObject('Стул', 3, 1);
  chair.id = 'o_chair';
  chair.collision = { ...chair.collision, enabled: false };
  chair.rules = [{ id: 'sit', name: 'Сесть', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'sitOn', pose: 'sit', facing: -1 }, { type: 'wait', seconds: 1.2 }, { type: 'matiaEmote', emote: 'drink', activity: '', seconds: 0 }], cooldown: 1 }];
  const sign = m.createSpatialObject('Вертушка', -1, 2);
  sign.id = 'o_spin';
  sign.billboard = 'none';
  sign.rules = [{ id: 'spin', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'turnObject', relative: true, degrees: 180, seconds: 2, ease: 'bounce' }, { type: 'fadeObject', opacity: 0.4, seconds: 2, ease: 'smooth' }], cooldown: 0.5 }];
  const ball = m.createSpatialObject('Мяч', 0.6, 3.5);
  ball.id = 'o_ball';
  ball.size = { w: 0.45, h: 0.45 };
  ball.push = { weight: 'light' };
  for (const o of [barista, chair, sign, ball]) client.createObject(o);
  await new Promise((r) => setTimeout(r, 900));
});

// Step 5: the barista walks its route and says it arrived.
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-3, -1.2));
await sleep(700);
await press('KeyE');
await sleep(1600);
if (!(await obj('o_barista')).path) fail('the barista is not walking');
await shot('01-barista-walking');
await sleep(1800);
await shot('02-barista-at-machine');
await sleep(5200);
const b = await obj('o_barista');
if (b.path) fail('the walk did not end');
if ((await vars())['рейсов'] !== 1) fail(`arrived: ${JSON.stringify(await vars())}`);
await shot('03-barista-back');

// Step 7: sit at the table and drink.
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(3, 1.6));
await sleep(700);
await press('KeyE');
await sleep(500);
if ((await myEmote()) !== 'sitDown') fail(`not sitting: ${await myEmote()}`);
await shot('04-sitting');
await sleep(1500);
await shot('05-drinking');
await sleep(2600);
// The sip is over: still sitting.
if ((await myEmote()) !== 'sitDown') fail(`not sitting after the sip: ${await myEmote()}`);
// Walking gets it up.
await page.keyboard.down('KeyA');
await sleep(500);
await page.keyboard.up('KeyA');
await sleep(400);
if ((await myEmote()) === 'sitDown') fail('walking did not get the Матия up');

// A glide: click the spinner, look mid-way.
await page.evaluate(() => window.__antiVoid.screen.get().session.client.interact('o_spin', 'click'));
await sleep(900);
await shot('06-spinning');
const spin = await obj('o_spin');
if (spin.rotation !== 180 || spin.opacity !== 0.4) fail(`spinner: ${spin.rotation} ${spin.opacity}`);

// The ball: walk into it.
const before = (await obj('o_ball')).position.x;
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(0.3, 3.5));
await sleep(1500);
const afterX = (await obj('o_ball')).position;
log('ball', before, '→', JSON.stringify(afterX));
if (Math.hypot(afterX.x - 0.6, afterX.z - 3.5) < 0.3) fail('the ball did not move');
await shot('07-ball');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
