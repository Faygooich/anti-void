// Логика, фаза 7 on a server: an achievement earned in the café reaches the player's profile (the
// «Достижения» block, grouped by room, one hidden), the leaderboard keeps the regular after they
// leave and come back. Needs the server edition: `npm run server` (8080) and `npm run dev` (5173).
//   BASE=http://127.0.0.1:5173/ node e2e/trophies.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { placeRecipe } from './lib/recipes.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const OUT = 'e2e/out/trophies';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};
const tag = Math.random().toString(36).slice(2, 7);
const NAME = `e2e_trophy_${tag}`;

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));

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
async function typeInto(selector, value, index = 0) {
  const el = (await page.$$(selector))[index];
  await el.click();
  await el.evaluate((e) => e.select());
  await page.keyboard.press('Backspace');
  await el.type(value);
}
async function pressButton(label) {
  const handles = await page.$$('button');
  let target = null;
  for (const h of handles) if ((await h.evaluate((b) => b.textContent.trim())) === label) target = h;
  await target.click();
}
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
const goTo = (x, z) => page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x, z), x, z);

// ── a new account, a Матия, a room ──
await page.goto(`${BASE}?e2e=1`);
await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'auth') {
  await page.evaluate(() => window.__antiVoid.logout());
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'auth', { timeout: 20000 });
}
await clickText('Регистрация');
await typeInto('input[autocomplete="username"]', NAME);
await typeInto('input[type="password"]', 'secret-pass', 0);
await typeInto('input[type="password"]', 'secret-pass', 1);
await sleep(200);
await pressButton('Регистрация');
await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'auth', { timeout: 20000 });
log('registered', NAME);
await page.evaluate(async (handle) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  await a.createSubspace('Кафе «Пустота»', handle, null);
}, `cafe_${tag}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

// ── the café from its recipe; nine cappuccinos already, the tenth bought ──
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await clickText('Полный', '.editor-mode button');
await placeRecipe(page, 'cafe');
await sleep(1500);
const counter = await byName('Стойка');
const board = await byName('Постоянные гости');
await page.evaluate(`(() => { const c = ${C}; c.setPlayerVar(c.selfId, 'капучино_всего', 9); })()`);
await sleep(600);
await clickText('Готово');
await sleep(1200);
await goTo(counter.position.x, counter.position.z + 0.9);
await sleep(700);
await press('KeyE');
await sleep(600);
await press('Enter');
await sleep(1500);
const card = await page.evaluate(() => document.querySelector('.ach-card')?.textContent ?? '');
if (!card.includes('Выпил 10 капучино')) fail(`no achievement card: ${card}`);

// ── out and back: the board still has the regular (from the database now) ──
await page.evaluate(() => window.__antiVoid.home());
await sleep(2500);
await page.evaluate(async (handle) => {
  await window.__antiVoid.openAt(handle);
  window.__antiVoid.enterPeeked();
}, `cafe_${tag}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(3000);
const rows = await page.evaluate((id) => window.__antiVoid.screen.get().session?.client.boards.get()[id] ?? null, board.id);
log('board after coming back:', JSON.stringify(rows));
if (!rows || rows[0]?.username !== NAME || rows[0]?.value !== 10) fail('the board lost the regular');

// ── the profile: add «Достижения», hide nothing, then hide the achievement ──
await page.evaluate((name) => window.__antiVoid.openProfile(name), NAME);
await sleep(2500);
await clickText('Редактировать');
await sleep(600);
await clickText('Блок', '.pf-add-block-btn');
await clickText('Достижения', '.pf-block-kind');
await sleep(800);
await page.evaluate(() => document.querySelector('[data-block="achievements"]')?.scrollIntoView({ block: 'center' }));
await sleep(500);
await shot('01-profile-editing');
await clickText('Сохранить', '.pf-savebar button');
await sleep(2000);
await page.evaluate(() => document.querySelector('[data-block="achievements"]')?.scrollIntoView({ block: 'center' }));
await sleep(500);
const shown = await page.evaluate(() => document.querySelector('[data-block="achievements"]')?.textContent ?? '');
log('block:', shown);
if (!shown.includes('Выпил 10 капучино') || !shown.includes('Кафе «Пустота»')) fail('the profile block does not show the achievement');
await shot('02-profile-block');

// Hidden: the eye beside it, saved; gone from the block.
await clickText('Редактировать');
await sleep(600);
await page.evaluate(() => document.querySelector('.pf-ach .pf-ach-eye')?.click());
await sleep(400);
await shot('03-profile-hiding');
await clickText('Сохранить', '.pf-savebar button');
await sleep(2000);
const after = await page.evaluate(() => document.querySelector('[data-block="achievements"]')?.textContent ?? '');
log('block after hiding:', after);
if (after.includes('Выпил 10 капучино')) fail('the hidden achievement is still shown');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
