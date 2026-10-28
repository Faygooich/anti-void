// The variables window gathers itself: variables used in rules and texts show up with no «+ Добавить»,
// «используется в N местах» opens the places, an old Russian name is renamed everywhere at once.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ HEADED=1 node e2e/var-list.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/var-list';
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
const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const room = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace);
const rowNames = () => page.$$eval('.var-def .var-def-name', (els) => els.map((e) => e.textContent));
const clickText = async (text, scope = 'body') => {
  const ok = await page.evaluate(
    (text, scope) => {
      const el = [...document.querySelectorAll(`${scope} button`)].find((b) => b.textContent.trim().includes(text));
      el?.click();
      return !!el;
    },
    text,
    scope,
  );
  if (!ok) fail(`no button «${text}»`);
  await sleep(400);
};

try {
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

  // Rules that use variables nobody added to any list: an old Russian name among them.
  await page.evaluate(async () => {
    const m = await import('/src/model/subspace.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const counter = m.createSpatialObject('Стойка', 0, 2);
    counter.id = 'o_counter';
    counter.rules = [
      {
        id: 'pay',
        name: 'Оплата',
        enabled: true,
        trigger: { type: 'interact' },
        conditions: [{ type: 'variable', scope: 'player', name: 'монетки', op: 'gte', value: 3 }],
        actions: [
          { type: 'setVar', scope: 'player', name: 'монетки', op: 'sub', value: 3 },
          { type: 'setVar', scope: 'subspace', name: 'takings', op: 'add', value: 3 },
        ],
        cooldown: 0,
      },
      { id: 'menu', name: 'Меню', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'showText', text: 'У тебя {player.монетки}', seconds: 2 }], cooldown: 0 },
    ];
    const sign = m.createSpatialObject('Выручка {room.takings}', 2, 2);
    sign.id = 'o_sign';
    client.createObject(counter);
    client.createObject(sign);
    await new Promise((r) => setTimeout(r, 600));
    window.__antiVoid.game.enterEditor();
    await new Promise((r) => setTimeout(r, 600));
  });
  await sleep(600);
  // «Полный», then the {x} button of the editor's header.
  await clickText('Полный');
  await page.click('button[aria-label="Переменные"]');
  await sleep(1000);

  const players = await rowNames();
  log('player tab:', players.join(', '));
  if (!players.includes('монетки')) fail('монетки is not in the list by itself');
  if (await page.$('.var-defs + .row input')) fail('a «+ Добавить» row is still there');
  await clickText('используется в', '.var-def');
  const places = await page.$$eval('.var-place', (els) => els.map((e) => e.textContent));
  log('places:', places.join(' | '));
  if (places.length !== 2) fail(`places: ${places.length}`);
  await shot('01-player-tab');

  await clickText('в сабспейсе', '.segmented');
  const shared = await rowNames();
  log('subspace tab:', shared.join(', '));
  if (!shared.includes('takings')) fail('takings is not in the list by itself');
  await shot('02-subspace-tab');

  await clickText('у игрока', '.segmented');
  await clickText('переименовать', '.var-def');
  await page.type('.var-def input[aria-label="Новое имя"]', 'кофе');
  await sleep(300);
  const latin = await page.$$eval('.var-def .field-issue', (els) => els.map((e) => e.textContent));
  log('for «кофе»:', latin.join(' | '));
  await shot('03-rename-latin');
  await page.click('.var-def input[aria-label="Новое имя"]', { count: 3 });
  await page.type('.var-def input[aria-label="Новое имя"]', 'coins');
  await page.keyboard.press('Enter');
  await sleep(800);
  const s = await room();
  const json = JSON.stringify(s.objects);
  if (json.includes('монетки')) fail('монетки is still in the rules');
  if (!json.includes('{player.coins}')) fail('the text was not renamed');
  log('after rename:', (await rowNames()).join(', '));
  await shot('04-renamed');

  // «Как это работает»: the guide in three tabs.
  await clickText('Как это работает');
  await sleep(700);
  for (const [i, tab] of ['Переменные', 'Подстановки', 'Индикаторы'].entries()) {
    await page.evaluate((tab) => [...document.querySelectorAll('.segmented button')].reverse().find((b) => b.textContent.includes(tab))?.click(), tab);
    await sleep(400);
    await shot(`guide-${i + 1}`);
  }
  const guide = await page.$$eval('.guide-body', (els) => els.map((e) => e.textContent.length));
  if (!guide.length || guide[0] < 200) fail('no guide');
  await page.keyboard.press('Escape');
  await sleep(400);

  // A step's variable name: typed, the room's names offered under it.
  await page.keyboard.press('Escape');
  await sleep(400);
  await page.evaluate(() => window.__antiVoid.game.select('o_counter'));
  await sleep(800);
  await clickText('Поведение', '.editor-tabs-row');
  await sleep(600);
  await clickText('Открыть логику');
  await sleep(1200);
  // The first rule folded: its arrow opens it.
  await page.evaluate(() => {
    const rule = document.querySelector('.rule');
    const buttons = [...rule.querySelectorAll('button')];
    buttons[buttons.length - 1].click();
  });
  await sleep(800);
  await shot('05a-logic');
  const fields = await page.$$('.var-name-field input');
  log('variable name fields:', fields.length);
  if (!fields.length) fail('no variable name field in the rules');
  else {
    const f = (await page.$('.var-name-field input[value="takings"]')) ?? fields[0];
    await f.click({ count: 3 });
    await page.keyboard.type('ta');
    await sleep(400);
    const offered = await page.$$eval('.var-suggest .token-hint-name', (els) => els.map((e) => e.textContent));
    log('offered:', offered.join(', '));
    if (!offered.includes('takings')) fail('takings is not offered');
    await shot('05-step-name');
    await page.keyboard.type('ке');
    await sleep(300);
    const issue = await page.$$eval('.var-name-field .field-issue', (els) => els.map((e) => e.textContent));
    log('typed «taке»:', issue.join(' | '));
    if (!issue.length) fail('no line for a non-Latin new name');
    await shot('06-step-name-bad');
  }
} catch (e) {
  fail(e.stack ?? String(e));
}
if (errors.length) log('page errors:', errors.slice(0, 5));
await browser.close();
log(process.exitCode ? 'FAILED' : 'OK');
