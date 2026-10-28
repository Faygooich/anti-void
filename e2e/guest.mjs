// Логика, фаза 2 in the real game: the café's steps 1-3 and 9. A greeting by nick at the door,
// the menu at the bottom (Undertale-style box), paying with player coins (else: "Не хватает"),
// the fifth coffee free; plus the live variables panel, the variable list and "Играть как гость".
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/guest.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/guest';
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
  await sleep(500);
};
const goTo = (x, z) => page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x, z), x, z);
const client = () => 'window.__antiVoid.screen.get().session.client';
const myVars = () => page.evaluate(`(() => { const c = ${client()}; return c.playerVars.get()[c.selfId] ?? {}; })()`);
const promptOpen = () => page.evaluate(`${client()}.prompt.get()`);

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  client.setVarDefs([
    { name: 'монетки', scope: 'player', initial: 5, remember: true, description: 'кошелёк гостя' },
    { name: 'заказы', scope: 'player', initial: 0, remember: true },
    { name: 'выручка', scope: 'subspace', initial: 0 },
  ]);
  const door = m.createSpatialObject('Дверь', 0, 3);
  door.id = 'o_door';
  door.rules = [
    { id: 'hello', name: 'Привет', enabled: true, trigger: { type: 'zone', edge: 'in', shape: 'circle', radius: 1.2, w: 2, d: 2 }, conditions: [], actions: [{ type: 'showText', text: 'Добро пожаловать, {игрок.ник}!', seconds: 3, vars: true }], cooldown: 1 },
  ];
  const counter = m.createSpatialObject('Стойка', -2, -1);
  counter.id = 'o_counter';
  counter.rules = [
    {
      id: 'menu',
      name: 'Меню',
      enabled: true,
      trigger: { type: 'interact' },
      conditions: [],
      actions: [
        {
          type: 'showMenu',
          title: 'Кофейня «Пустота»',
          text: 'Что будешь, {игрок.имя}? У тебя {игрок.монетки} монеток.',
          buttons: [
            { label: 'Капучино', price: '3', image: null, signal: 'капучино' },
            { label: 'Чай', price: '2', image: null, signal: 'чай' },
            { label: 'Пирожное', price: '4', image: null, signal: 'пирожное' },
          ],
        },
      ],
      cooldown: 0.5,
    },
    {
      id: 'pay',
      name: 'Оплата капучино',
      enabled: true,
      trigger: { type: 'signal', name: 'капучино' },
      conditions: [{ type: 'variable', scope: 'player', name: 'монетки', op: 'gte', value: 3 }],
      actions: [
        { type: 'setVar', scope: 'player', name: 'монетки', op: 'sub', value: 3 },
        { type: 'setVar', scope: 'player', name: 'заказы', op: 'add', value: 1 },
        { type: 'setVar', scope: 'subspace', name: 'выручка', op: 'add', value: 3 },
        { type: 'showText', text: 'Держи капучино!', seconds: 2 },
      ],
      else: [{ type: 'showText', text: 'Не хватает монеток...', seconds: 2 }],
      cooldown: 0,
    },
  ];
  client.createObject(door);
  client.createObject(counter);
  await new Promise((r) => setTimeout(r, 800));
});

// Step 1: the greeting by nick at the door.
await goTo(0, 0);
await sleep(600);
await goTo(0, 2.6);
await sleep(700);
await shot('01-greeting');

// Steps 2-3: E at the counter opens the menu; capuccino pays 3 of 5 coins.
await goTo(-2, -0.2);
await sleep(800);
await press('KeyE');
await sleep(2600);
if (!(await promptOpen())) fail('no menu after E at the counter');
await shot('02-menu');
await press('Enter');
await sleep(600);
let v = await myVars();
if (v['монетки'] !== 2 || v['заказы'] !== 1) fail(`after paying: ${JSON.stringify(v)}`);
// Again: only 2 coins left, "иначе" says so.
await press('KeyE');
await sleep(2600);
await press('ArrowDown');
await shot('03-menu-moved');
await press('ArrowUp');
await press('Enter');
await sleep(500);
v = await myVars();
if (v['монетки'] !== 2) fail(`paid without money: ${JSON.stringify(v)}`);
await shot('04-not-enough');

// The live variables beside the editor, the list, the rule editor with a variable step.
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Редактор')?.click());
await sleep(1200);
await page.evaluate(() => [...document.querySelectorAll('.editor-mode button')].find((b) => b.textContent.includes('Полный'))?.click());
await sleep(400);
await page.evaluate(() => document.querySelector('.object-panel button[aria-label="Журнал логики"]')?.click());
await sleep(600);
await page.evaluate(() => window.__antiVoid.game.select('o_counter'));
await sleep(800);
await shot('05-live-vars');
await page.evaluate(() => [...document.querySelectorAll('.live-vars .segmented button')].find((b) => b.textContent.includes('Сабспейс'))?.click());
await sleep(400);
await shot('06-live-vars-subspace');
await page.evaluate(() => document.querySelector('.object-panel button[aria-label="Переменные"]')?.click());
await sleep(800);
await shot('07-var-list');
await page.evaluate(() => document.querySelector('.dialog-backdrop button[aria-label="Закрыть"]')?.click());
await sleep(500);
await page.evaluate(() => window.__antiVoid.game.select('o_counter'));
await sleep(600);
await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.includes('Поведение'))?.click()); // the rules are on «Поведение»
await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('.object-panel button')].find((b) => b.textContent.includes('Открыть логику'))?.click());
await sleep(600);
await page.evaluate(() => [...document.querySelectorAll('.rule-sentence')][1]?.click());
await sleep(600);
await page.evaluate(() => {
  const body = document.querySelector('.logic-window-body');
  const rule = [...document.querySelectorAll('.rule')][1];
  body.scrollTop = rule.offsetTop + 260;
});
await sleep(500);
await shot('08-setvar-step');

// Play as a guest: temporary variables, then back.
await page.evaluate(() => document.querySelector('.object-panel button[aria-label="Играть как гость"]')?.click());
await sleep(1200);
v = await myVars();
if (Object.keys(v).length) fail(`a guest test starts with your own variables: ${JSON.stringify(v)}`);
await shot('09-as-guest');
await goTo(-2, -0.2);
await sleep(700);
await press('KeyE');
await sleep(2600);
await press('Enter');
await sleep(600);
v = await myVars();
if (v['монетки'] !== 2) fail(`as a guest: ${JSON.stringify(v)}`);
await page.evaluate(() => [...document.querySelectorAll('.guest-mode-pill button')][0]?.click());
await sleep(1200);
v = await myVars();
if (v['монетки'] !== 2 || v['заказы'] !== 1) fail(`own variables not back after the guest test: ${JSON.stringify(v)}`);

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
