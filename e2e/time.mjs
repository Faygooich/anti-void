// Логика, фаза 3 in the real game: the café's step 10. At closing time (here: the current minute,
// Moscow) the light goes down and the sign says «Закрыто» with the day's takings filled in; an order
// shows a progress bar, waits, then «Готово!»; the log shows what is waiting.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/time.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/time';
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
  await sleep(400);
};
const vars = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.variables);
const huds = () => page.evaluate(() => window.__antiVoid.game.stores.huds.get().map((h) => `${h.mode}:${h.label}`));

// The café: a sign on the north wall, a counter.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  client.setVariable('выручка', 0);
  client.setVariable('состояние', 'Открыто');
  const sign = m.createWallObject('Вывеска', 'north', 0, 2.2);
  sign.id = 'o_sign';
  sign.size = { w: 2.4, h: 1 };
  sign.sign = { text: '{состояние}\nВыручка: {выручка}', color: '#2b2b33', background: '#ffffff', align: 'center' };
  const counter = m.createSpatialObject('Стойка', -1.5, -3);
  counter.id = 'o_counter';
  counter.rules = [
    {
      id: 'order',
      name: 'Заказ',
      enabled: true,
      trigger: { type: 'interact' },
      conditions: [],
      actions: [
        { type: 'showHud', key: 'кофе', label: 'Кофе готовится', mode: 'progress', seconds: 4, audience: 'self' },
        { type: 'wait', seconds: 4 },
        { type: 'setVar', scope: 'subspace', name: 'выручка', op: 'add', value: 3 },
        { type: 'showHud', key: 'кофе', label: 'Готово!', mode: 'text', seconds: 3, audience: 'self' },
      ],
      cooldown: 0,
    },
  ];
  client.createObject(sign);
  client.createObject(counter);
  await new Promise((r) => setTimeout(r, 800));
});

// An order: the bar, the log's "Ждут", then the takings on the sign.
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-1.5, -2.2));
await sleep(800);
await press('KeyE');
await sleep(600);
if (!(await huds()).includes('progress:Кофе готовится')) fail(`no progress bar: ${await huds()}`);
await page.evaluate(() => {
  // The log (and the live variables) are an editor's: opened by its button, they stay while playing.
  [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Редактор')?.click();
});
await sleep(900);
await page.evaluate(() => document.querySelector('.object-panel button[aria-label="Журнал логики"]')?.click());
await sleep(300);
await page.evaluate(() => [...document.querySelectorAll('.object-panel button')].find((b) => b.textContent.trim() === 'Готово')?.click());
await sleep(900);
await shot('01-brewing');
// The «Готово!» text stays 3 s: watched for while it is up, not only at the end.
let ready = false;
for (let i = 0; i < 9; i++) {
  await sleep(400);
  const now = await huds();
  ready ||= now.includes('text:Готово!');
  if (process.env.DEBUG) log('huds', JSON.stringify(now));
}
if ((await vars())['выручка'] !== 3) fail(`takings: ${JSON.stringify(await vars())}`);
if (!ready) fail('no "Готово!"');
await shot('02-ready');

// Closing time: a clock rule for this very minute (Moscow) fires at once.
await page.evaluate(async () => {
  const client = window.__antiVoid.screen.get().session.client;
  const d = new Date(Date.now() + 3 * 3600_000);
  const sign = structuredClone(client.state.getObject('o_sign'));
  sign.rules = [
    {
      id: 'close',
      name: 'Закрытие',
      enabled: true,
      trigger: { type: 'clock', hour: d.getUTCHours(), minute: d.getUTCMinutes() },
      conditions: [],
      actions: [
        { type: 'setVar', scope: 'subspace', name: 'состояние', op: 'set', value: 'Закрыто' },
        { type: 'setLight', brightness: 0.25, tint: '#7f8cff', vignette: 0.4, fade: 1, audience: 'all' },
      ],
      cooldown: 0,
    },
  ];
  client.updateObject(sign);
});
await sleep(2500);
if ((await vars())['состояние'] !== 'Закрыто') fail(`not closed: ${JSON.stringify(await vars())}`);
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(0, 1));
await sleep(1500);
await shot('03-closed');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
