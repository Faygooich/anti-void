// Логика, фаза 7 in the real game: the café from its recipe keeps a leaderboard of its regulars and
// gives «Выпил 10 капучино»; the achievements window, the board's form, the card at the top, the
// line in the chat, the board read up close. (The profile block needs the server: see the report.)
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/regulars.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { placeRecipe } from './lib/recipes.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/regulars';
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
await page.setViewport({ width: 1440, height: 860 });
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
  await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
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
  await sleep(100);
  await page.keyboard.up(code);
  await sleep(400);
};
const C = 'window.__antiVoid.screen.get().session.client';
const objects = () => page.evaluate(`${C}.state.subspace.objects`);
const byName = async (name) => (await objects()).find((o) => o.name === name);
const myVars = () => page.evaluate(`(() => { const c = ${C}; return c.playerVars.get()[c.selfId] ?? {}; })()`);
const goTo = (x, z) => page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x, z), x, z);

// The café from its recipe: its achievement and its board come along.
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await clickText('Полный', '.editor-mode button');
await placeRecipe(page, 'cafe');
await sleep(1500);
const achievements = await page.evaluate(`${C}.state.subspace.achievements`);
log('achievements:', achievements.map((a) => a.name).join(', '));
if (!achievements.some((a) => a.name === 'Выпил 10 капучино')) fail('the recipe brought no achievement');
const board = await byName('Постоянные гости');
if (!board?.board || board.board.name !== 'капучино_всего') fail(`no board: ${JSON.stringify(board?.board)}`);

// The achievements window.
await page.click('.object-panel button[aria-label="Достижения"]');
await page.waitForSelector('.ach-row', { timeout: 5000 });
await sleep(500);
await shot('01-achievements-window');
await page.evaluate(() => document.querySelector('.dialog-backdrop button[aria-label="Закрыть"]')?.click());
await sleep(500);

// The board's form.
await page.evaluate((id) => window.__antiVoid.game.select(id), board.id);
await sleep(900);
await page.evaluate(() => [...document.querySelectorAll('.object-panel .section > button')].find((b) => b.textContent.includes('Таблица лидеров'))?.scrollIntoView({ block: 'start' }));
await sleep(500);
await shot('02-board-form');

// A rule shows the achievement by name.
const counter = await byName('Стойка');
await page.evaluate((id) => window.__antiVoid.game.select(id), counter.id);
await sleep(800);
await clickText('Поведение', '.editor-tabs-row button'); // the rules live on the card's «Поведение» tab
const summary = await page.evaluate(() => [...document.querySelectorAll('.rule-summary')].map((b) => b.textContent).join(' | '));
if (!summary.includes('выдать достижение «Выпил 10 капучино»')) fail(`no sentence with the achievement: ${summary.slice(0, 300)}`);

// Nine cappuccinos already (set by hand, as an editor can), the tenth bought now.
await page.evaluate(`(() => { const c = ${C}; c.setPlayerVar(c.selfId, 'капучино_всего', 9); })()`);
await sleep(600);
await clickText('Готово');
await sleep(1200);
await goTo(counter.position.x, counter.position.z + 0.9);
await sleep(700);
await press('KeyE');
await sleep(600);
await press('Enter');
await sleep(1200);
const v = await myVars();
log('vars:', JSON.stringify(v));
if (v['капучино_всего'] !== 10) fail(`cappuccinos: ${v['капучино_всего']}`);
const card = await page.evaluate(() => document.querySelector('.ach-card')?.textContent ?? '');
log('card:', card);
if (!card.includes('Выпил 10 капучино')) fail('no achievement card');
await shot('03-achievement-card');
const chat = await page.evaluate(() => window.__antiVoid.game.stores.chat.get().filter((l) => l.system === 'achievement').map((l) => `${l.text} ${l.title}`));
log('chat:', chat.join(' | '));
if (!chat.some((l) => l.includes('Выпил 10 капучино'))) fail('no chat line');

// The board: the regular on top, drawn in the room; read up close.
await sleep(900);
const rows = await page.evaluate((id) => window.__antiVoid.screen.get().session.client.boards.get()[id] ?? [], board.id);
log('board:', JSON.stringify(rows));
if (rows[0]?.value !== 10 || rows[0]?.name !== 'Фейга') fail('the board does not show the regular');
await goTo(board.position.x, board.position.z + 2.2);
await sleep(1400);
await shot('04-board-in-room');
await goTo(board.position.x, board.position.z + 0.9);
await sleep(600);
await press('KeyE');
await sleep(700);
if (!(await page.$('.board-card'))) fail('E at the board opened no card');
await shot('05-board-card');
await press('Escape');
await sleep(400);
if (await page.$('.board-card')) fail('Esc did not close the board');

// A second time nothing is given again.
await page.evaluate(`(() => { const c = ${C}; c.setPlayerVar(c.selfId, 'капучино_всего', 11); })()`);
await sleep(800);
const again = await page.evaluate(() => window.__antiVoid.game.stores.chat.get().filter((l) => l.system === 'achievement').length);
if (again !== 1) fail(`given again: ${again}`);

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
