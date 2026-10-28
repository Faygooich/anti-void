// The room editor's panel: «Простой» by default, the list / new object / object card views and
// their tabs, «Полный» showing the rest. Screenshots for the author on a laptop and a phone.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/editor-simple.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/editor-simple';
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
await page.setViewport({ width: 1366, height: 768 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
// A fresh browser profile: nothing remembered, so the editor must start simple.
await page.evaluate(() => localStorage.removeItem('anti-void.editorMode'));
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Простой', `simple${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await sleep(350);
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
const texts = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim()), sel);
const view = () => page.evaluate(() => document.querySelector('[data-editor-view]')?.getAttribute('data-editor-view'));

// A few objects so the list is not empty.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  client.createObject(m.createSpatialObject('Столик', -1, 0));
  client.createObject(m.createSpatialObject('Кресло', 1, 0.5));
  client.createObject(m.createWallObject('Картина', 'north', 0, 1.6));
  await new Promise((r) => setTimeout(r, 600));
});

await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
if (!(await page.$('.object-panel[data-editor-mode="simple"]'))) fail('the editor did not start in «Простой»');
const tools = await page.evaluate(() => [...document.querySelectorAll('.editor-tools button')].map((b) => b.getAttribute('aria-label') ?? b.textContent.trim()));
log('simple tools:', tools.join(' | '));
if (tools.some((t) => ['Журнал', 'Достижения'].some((n) => t.includes(n)))) fail('full-only tools in «Простой»');
await shot('01-simple-list');

await clickText('Новый объект');
if ((await view()) !== 'add') fail('no «add» view');
const kinds = await texts('[data-editor-view="add"] .profile-card strong');
log('simple kinds:', kinds.join(', '));
if (kinds.some((k) => /Таблица/.test(k))) fail('full-only kinds in «Простой»');
if (!kinds.includes('NPC')) fail('no NPC in «Простой»');
await shot('02-simple-add');
await page.click('[data-editor-view="add"] button[aria-label="Назад"]').catch(() => clickText('Назад'));
await sleep(500);

// The object's card: tabs Вид | Место | Поведение.
await page.evaluate(() => {
  const o = window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.name === 'Столик');
  window.__antiVoid.game.select(o.id);
});
await sleep(900);
if ((await view()) !== 'object') fail('no object view');
const simpleTabs = await texts('.editor-tabs-row .segmented button');
log('simple tabs:', simpleTabs.join(' | '));
if (simpleTabs.length !== 3) fail(`simple tabs: ${simpleTabs.join(',')}`);
await shot('03-simple-look');
await clickText('Место', '.editor-tabs-row button');
await shot('04-simple-place');
await clickText('Поведение', '.editor-tabs-row button');
await shot('05-simple-behavior');

// «Простой»: rules right in the card. A new rule says hello; the lists hold only the simple kinds.
await clickText('Добавить правило', '.simple-rules button');
await sleep(500);
const triggerOptions = await page.evaluate(() => [...document.querySelectorAll('.simple-rules .rule-part')[0].querySelectorAll('select option')].map((o) => o.textContent));
log('simple triggers:', triggerOptions.join(', '));
if (triggerOptions.length !== 7) fail(`simple triggers: ${triggerOptions.length}`);
await shot('05b-simple-rule');
await page.click('.simple-rules .action-picker-btn');
await sleep(400);
const actionItems = await texts('.simple-rules .action-picker-list .object-list-item');
log('simple actions:', actionItems.length, actionItems.slice(0, 6).join(', '), '...');
if (actionItems.some((a) => /переменн|сигнал|достижени|меню/i.test(a))) fail('full-only actions in «Простой»');
await shot('05c-simple-actions');
await page.keyboard.press('Escape');
await sleep(300);
const rules = await page.evaluate(() => {
  const o = window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.name === 'Столик');
  return o.rules;
});
if (rules.length !== 1 || rules[0].trigger.type !== 'interact' || rules[0].actions[0]?.type !== 'showText') fail(`the new rule: ${JSON.stringify(rules)}`);
// A rule made in «Полный» (a variable) is only read here.
await page.evaluate(() => {
  const client = window.__antiVoid.screen.get().session.client;
  const o = client.state.subspace.objects.find((x) => x.name === 'Столик');
  const full = { ...structuredClone(o.rules[0]), id: 'r_full', name: 'Счётчик', actions: [{ type: 'setVar', scope: 'player', name: 'кликов', op: 'add', value: 1 }] };
  client.updateObject({ ...o, rules: [...o.rules, full] });
});
await sleep(800);
const locked = await page.$('.simple-rules .rule-locked');
if (!locked) fail('the full rule is not shown as locked');
await page.evaluate(() => document.querySelector('.simple-rules .rule-locked')?.scrollIntoView());
await shot('05d-simple-locked');

// «Полный»: the fourth tab and the full tools.
await clickText('Полный', '.editor-mode button');
await sleep(500);
const fullTabs = await texts('.editor-tabs-row .segmented button');
log('full tabs:', fullTabs.join(' | '));
if (fullTabs.length !== 4) fail(`full tabs: ${fullTabs.join(',')}`);
await clickText('Вид', '.editor-tabs-row button');
await shot('06-full-look');
await clickText('Место', '.editor-tabs-row button');
await shot('07-full-place');
await clickText('Поведение', '.editor-tabs-row button');
await shot('08-full-behavior');
await clickText('Ещё', '.editor-tabs-row button');
await shot('09-full-more');
const remembered = await page.evaluate(() => localStorage.getItem('anti-void.editorMode'));
if (remembered !== 'full') fail(`mode not remembered: ${remembered}`);

await page.click('[data-editor-view="object"] .editor-view-head button');
await sleep(600);
if ((await view()) !== 'list') fail('«←» did not return to the list');
await shot('10-full-list');
await clickText('Комната', '.editor-tabs button');
await shot('11-room');

// A phone: the same panel, narrower.
await clickText('Объекты', '.editor-tabs button');
await clickText('Простой', '.editor-mode button');
await page.setViewport({ width: 844, height: 390 });
await sleep(900);
await shot('12-phone-list');
await page.evaluate(() => {
  const o = window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.name === 'Столик');
  window.__antiVoid.game.select(o.id);
});
await sleep(900);
await shot('13-phone-object');

if (errors.length) fail(`page errors: ${errors.slice(0, 5).join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
