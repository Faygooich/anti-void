// Логика, фаза 1 in the real game: a counter wakes a coffee machine by a signal, the machine is
// busy for everyone (shared cooldown + "иначе"), E from afar is not believed, the log shows it all;
// plus screenshots of the rule editor (Кому + pipette, sections and search, zone on the floor).
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/logic.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/logic';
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
const press = async (code) => {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.down(code);
  await sleep(120);
  await page.keyboard.up(code);
  await sleep(700);
};
const goTo = (x, z) => page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x, z), x, z);
const obj = (id) => page.evaluate((id) => window.__antiVoid.screen.get().session.client.state.getObject(id), id);
const logLines = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.logicLog.get().map((l) => `${l.objectId}:${l.ruleId}:${l.outcome}`));

// The café: a counter (E: order) and a coffee machine across the room.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const machine = m.createSpatialObject('Кофемашина', 3, -2);
  machine.id = 'o_machine';
  machine.tags = ['кухня'];
  machine.rules = [
    {
      id: 'brew',
      name: 'Варка',
      enabled: true,
      trigger: { type: 'signal', name: 'кофе' },
      conditions: [],
      actions: [{ type: 'showText', text: 'Варю...', seconds: 2 }],
      cooldown: 0,
    },
  ];
  const counter = m.createSpatialObject('Стойка', -1, 0);
  counter.id = 'o_counter';
  counter.rules = [
    {
      id: 'order',
      name: 'Заказ',
      enabled: true,
      trigger: { type: 'interact' },
      conditions: [],
      actions: [
        { type: 'sendSignal', name: 'кофе', target: { kind: 'object', id: 'o_machine' } },
        { type: 'setEnabled', mode: 'off', target: { kind: 'tag', tag: 'кухня' } },
        { type: 'wait', seconds: 3 },
        { type: 'setEnabled', mode: 'on', target: { kind: 'tag', tag: 'кухня' } },
      ],
      else: [{ type: 'showText', text: 'Подождите', seconds: 2 }],
      cooldown: 4,
      sharedCooldown: true,
    },
    {
      id: 'bell',
      name: 'Колокольчик',
      enabled: true,
      trigger: { type: 'zone', edge: 'in', shape: 'rect', radius: 1.5, w: 3, d: 2 },
      conditions: [{ type: 'playerState', state: 'moving', not: true }],
      actions: [{ type: 'showText', text: 'Добро пожаловать!', seconds: 2 }],
      cooldown: 0,
    },
  ];
  client.createObject(machine);
  client.createObject(counter);
  await new Promise((r) => setTimeout(r, 800));
});

// 1. E far away (the host's own tab trusts its distance check too): nothing happens.
await goTo(5, 5);
await sleep(800);
await press('KeyE');
if ((await obj('o_machine')).enabled !== true) fail('E from afar switched the machine');

// 2. At the counter: the signal reaches the machine, the tag target switches it off, then on after the pause.
await goTo(-1, 0.9);
await sleep(900);
await press('KeyE');
await sleep(300);
if ((await obj('o_machine')).enabled !== false) fail('E at the counter did not switch the machine off');
await shot('01-ordered');
await sleep(3300);
if ((await obj('o_machine')).enabled !== true) fail('the pause did not switch the machine back on');
log('log:', (await logLines()).join(' | '));
const lines = await logLines();
if (!lines.includes('o_counter:order:fired')) fail('no "fired" for the order in the log');
if (!lines.includes('o_machine:brew:fired')) fail('no "fired" for the machine in the log');
if (!lines.includes('o_counter:order:resumed')) fail('no "resumed" in the log');

// 3. The editor: the log, the counter's rules with Кому and the zone on the floor.
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await page.evaluate(() => [...document.querySelectorAll('.editor-mode button')].find((b) => b.textContent.includes('Полный'))?.click());
await sleep(400);
await page.evaluate(() => window.__antiVoid.game.select('o_counter'));
await sleep(800);
await page.evaluate(() => document.querySelector('.object-panel button[aria-label="Журнал логики"]')?.click());
await sleep(500);
await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.includes('Поведение'))?.click()); // the rules are on «Поведение»
await sleep(400);
await clickText('Открыть логику');
await page.evaluate(() => document.querySelector('.rule-sentence')?.click());
await sleep(600);
await shot('02-editor-rules');
await page.evaluate(() => {
  document.querySelector('.rule')?.scrollIntoView({ block: 'start' });
});
await sleep(400);
await shot('03-rule-top');
await page.evaluate(() => {
  [...document.querySelectorAll('.rule-part')].find((s) => s.querySelector('.rule-part-word')?.textContent.startsWith('То'))?.scrollIntoView({ block: 'start' });
});
await sleep(400);
await shot('04-rule-then');
await page.evaluate(() => document.querySelector('.action-picker-btn')?.click());
await sleep(500);
await shot('05-action-picker');
await page.keyboard.type('свет');
await sleep(400);
await shot('06-action-search');
await page.keyboard.press('Escape');
await sleep(300);

// The zone of "Колокольчик" on the floor, from above.
await page.evaluate(() => window.__antiVoid.game.select('o_counter'));
await sleep(900);
await shot('07-zone');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
