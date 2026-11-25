// «Изменить точку спавна»: the step's form in the editor (mode, point, marker), then a click on the
// object moves the clicker's own spawn (they come back there), «вернуть обычную» drops it, and «для всех»
// moves the room's. Uses the Pages edition: npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/set-spawn.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/set-spawn';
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
  await a.createSubspace('Спавн', `setspawn${Math.random().toString(36).slice(2, 8)}`, null);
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

// A flag: a click sets the clicker's own spawn 3 m beside it; a stone gives the usual one back; a bell moves the room's.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const c = window.__antiVoid.screen.get().session.client;
  const mk = (name, x, z, id, action) => {
    const o = m.createSpatialObject(name, x, z);
    o.id = id;
    o.rules = [{ id: `r_${id}`, enabled: true, trigger: { type: 'click' }, conditions: [{ type: 'always' }], actions: [action], cooldown: 0 }];
    c.createObject(o);
  };
  mk('флажок', -3, -2, 'o_flag', { type: 'setSpawn', mode: 'player', relative: true, x: 0, z: 3, y: 0 });
  mk('камень', 3, -2, 'o_stone', { type: 'setSpawn', mode: 'reset', x: 0, z: 0 });
  mk('колокол', 0, 3, 'o_bell', { type: 'setSpawn', mode: 'room', x: 4, z: 4 });
  await new Promise((r) => setTimeout(r, 800));
});

// The editor: the flag's rule card shows the step, its mode select and the spawn-coloured marker.
await page.evaluate(() => window.__antiVoid.game.enterEditor());
await sleep(1500);
const openLogic = async (id) => {
  await page.evaluate((id) => window.__antiVoid.game.select(id), id);
  await sleep(900);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Полный')?.click());
  await sleep(400);
  await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.includes('Поведение'))?.click());
  await sleep(400);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Открыть логику'))?.click());
  await sleep(1000);
  // The rule's step card opens with its last button.
  await page.evaluate(() => {
    const buttons = [...(document.querySelector('.rule')?.querySelectorAll('button') ?? [])];
    buttons[buttons.length - 1]?.click();
  });
  await sleep(900);
};
await openLogic('o_flag');
const formText = await page.evaluate(() => document.body.textContent ?? '');
for (const w of ['Изменить точку спавна', 'Для кого']) if (!formText.includes(w)) fail(`form lacks «${w}»`);
const fields = await page.$$eval('.rule-field', (els) => els.map((e) => e.querySelector('span, label')?.textContent?.trim()).filter(Boolean));
log('fields:', fields.join(' | '));
const markers = await page.evaluate(() => [...window.__antiVoid.game.markers.owners.values()].flat().map((m) => `${m.label}@${m.x},${m.z}`));
log('markers:', markers.join(' | '));
if (!markers.some((m) => m.startsWith('Изменить точку спавна@-3,1'))) fail('no marker of the step at the flag + 3 m');
await shot('01-flag-step-form');
await page.keyboard.press('Escape');
await sleep(500);
await openLogic('o_stone');
const stoneFields = await page.$$eval('.rule-field', (els) => els.map((e) => e.querySelector('span, label')?.textContent?.trim()).filter(Boolean));
log('reset fields:', stoneFields.join(' | '));
await shot('02-stone-reset-form');
await page.keyboard.press('Escape');
await sleep(400);
await page.evaluate(() => window.__antiVoid.game.exitEditor());
await sleep(800);

// Playing: rules run through the room's authority, as a click would.
const fire = (id) => page.evaluate((id) => window.__antiVoid.screen.get().session.client.interact(id, 'click'), id);
const mySpawn = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.mySpawn.get());
const arrive = () =>
  page.evaluate(() => {
    const g = window.__antiVoid.game;
    g.arriveAt(null);
    return { x: g.player.x, z: g.player.z };
  });

await fire('o_flag');
await sleep(800);
const own = await mySpawn();
log('own spawn', own);
if (!own || Math.abs(own.x + 3) > 0.05 || Math.abs(own.y - 1) > 0.05) fail(`own spawn not 3 m beside the flag: ${JSON.stringify(own)}`);
let at = await arrive();
log('arrived at', at);
if (own && Math.hypot(at.x - own.x, at.z - own.y) > 1.3) fail('arrival not around the own spawn');
await sleep(600);
await shot('03-arrived-at-own-spawn');

await fire('o_stone');
await sleep(800);
if ((await mySpawn()) !== null) fail('«вернуть обычную» kept the own spawn');

await fire('o_bell');
await sleep(800);
const room = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.spawn);
log('room spawn', room);
if (Math.abs(room.x - 4) > 0.05 || Math.abs(room.y - 4) > 0.05) fail(`room spawn not moved: ${JSON.stringify(room)}`);
at = await arrive();
if (Math.hypot(at.x - room.x, at.z - room.y) > 1.3) fail('arrival not around the moved room spawn');
await sleep(600);
await shot('04-arrived-at-room-spawn');

if (errors.length) fail(`page errors:\n${errors.join('\n')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
