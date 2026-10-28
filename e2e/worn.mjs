// Things on the head in the real game: «Дать предмет» → «На голову» puts a pixel-art hat on the
// Матия's head; with «Класть сверху» each E stacks one more on top (up to 30); G and the phone's
// «Выкинуть» take them off the top one by one; a pixel-art cup in the hand stays sharp.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5292
//   BASE=http://127.0.0.1:5292/ node e2e/worn.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5292/';
const OUT = 'e2e/out/worn';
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
await page.setViewport({ width: 900, height: 560 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

// `?touch`: the phone interface, to see «Выкинуть» beside «Прыжок».
await page.goto(`${BASE}?e2e=1&touch`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  const c = a.screen.get().character;
  await a.finishMatia({ ...c, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Шляпы', `hats${Math.random().toString(36).slice(2, 8)}`, null);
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
const goTo = (x, z) => page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x, z), x, z);
const mine = () => page.evaluate(() => {
  const c = window.__antiVoid.screen.get().session.client;
  return c.heldItems.get()[c.selfId] ?? null;
});
const count = async () => {
  const m = await mine();
  return m ? (m.under?.length ?? 0) + 1 : 0;
};

// Tiny pixel pictures: a 12×8 hat and a 8×10 cup, stored like uploads.
await page.evaluate(async () => {
  const draw = async (w, h, rows, name) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    const colours = { k: '#2a1c14', r: '#c0392b', y: '#f1c40f', w: '#ffffff', b: '#6b4226' };
    rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (colours[ch]) {
        g.fillStyle = colours[ch];
        g.fillRect(x, y, 1, 1);
      }
    }));
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    return (await window.__antiVoid.persistence.assets.importFile(blob, name, 'image')).id;
  };
  window.__hat = await draw(12, 8, ['   kkkkkk   ', '  krrrrrrk  ', '  krrrrrrk  ', '  kyyyyyyk  ', '  krrrrrrk  ', 'kkkkkkkkkkkk', 'krrrrrrrrrrk', 'kkkkkkkkkkkk'], 'hat.png');
  window.__cup = await draw(8, 10, ['        ', 'kkkkkk  ', 'kwwwwkkk', 'kbbbbk k', 'kwwwwk k', 'kwwwwkkk', 'kwwwwk  ', 'kwwwwk  ', 'kkkkkk  ', '        '], 'cup.png');
});

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const hats = m.createSpatialObject('Шляпы', -2, -1);
  hats.id = 'o_hats';
  hats.rules = [{ id: 'hat', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'giveItem', name: 'шляпа', image: window.__hat, droppable: true, slot: 'head', pixelArt: true, stack: true }], cooldown: 0 }];
  const cups = m.createSpatialObject('Чашки', 3, -1);
  cups.id = 'o_cups';
  cups.rules = [{ id: 'cup', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'giveItem', name: 'чашка', image: window.__cup, droppable: true, slot: 'hand', pixelArt: true }], cooldown: 0 }];
  for (const o of [hats, cups]) client.createObject(o);
  await new Promise((r) => setTimeout(r, 900));
});

await goTo(-2, -0.2);
await sleep(700);
await press('KeyE');
if ((await count()) !== 1 || !(await mine())?.onHead) fail(`no hat on the head: ${JSON.stringify(await mine())}`);
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-0.5, 1));
await sleep(900);
await shot('01-one-hat');
await goTo(-2, -0.2);
await sleep(500);
for (let i = 0; i < 4; i++) await press('KeyE');
if ((await count()) !== 5) fail(`5 hats expected: ${await count()}`);
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-0.5, 1));
await sleep(900);
await shot('02-five-hats');
// The phone's «Выкинуть» shows for a droppable thing and takes the top one.
const drop = await page.$('.touch-drop');
if (!drop) fail('no «Выкинуть» button on the phone');
else {
  await drop.click();
  await sleep(500);
  if ((await count()) !== 4) fail(`«Выкинуть» should leave 4: ${await count()}`);
}
await shot('03-after-drop');
await goTo(-2, -0.2);
await sleep(500);
for (let i = 0; i < 30; i++) await press('KeyE');
await sleep(800);
if ((await count()) !== 30) fail(`the stack should stop at 30: ${await count()}`);
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-0.5, 3));
await sleep(900);
await shot('04-thirty');
// The cup in the hand replaces the stack.
await goTo(3, -0.2);
await sleep(500);
await press('KeyE');
const cup = await mine();
if (cup?.name !== 'чашка' || cup.onHead || cup.under) fail(`cup: ${JSON.stringify(cup)}`);
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(1.5, 1));
await sleep(900);
await shot('05-pixel-cup');
await press('KeyG');
if (await mine()) fail('G left the cup');
if ((await page.$('.touch-drop'))) fail('«Выкинуть» stays with empty hands');

if (errors.length) fail(`page errors: ${errors.slice(0, 5).join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
