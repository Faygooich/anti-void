// A leaderboard in its look: the plate in the room (notebook paper, embers, a Lobster title, mono
// rows), its window (the same look, all places on one panel) and the board's «Табличка» section.
// Needs the server edition: a server and `npm run dev` pointing at it.
//   BASE=http://127.0.0.1:5196/ node e2e/boards.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { placeRecipe } from './lib/recipes.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5173/';
const OUT = 'e2e/out/boards';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};
const tag = Math.random().toString(36).slice(2, 7);
const NAME = `e2e_board_${tag}`;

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

const shot = async (name, selector) => {
  if (selector) {
    const el = await page.$(selector);
    if (el) {
      await el.screenshot({ path: `${OUT}/${name}.png` });
      return log('shot', name);
    }
  }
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
const C = 'window.__antiVoid.screen.get().session.client';
const objects = () => page.evaluate(`${C}.state.subspace.objects`);
const byName = async (name) => (await objects()).find((o) => o.name === name);
const closePrompt = async () => {
  await page.keyboard.press('Escape');
  await sleep(600);
};

// ── a new account, a Матия, a room with the café ──
await page.goto(`${BASE}?e2e=1`);
await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'auth') {
  await page.evaluate(() => window.__antiVoid.logout());
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'auth', { timeout: 20000 });
}
// Registered with «Правила» and «Согласие» given (model/consent.ts), then signed in.
await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: NAME, password: 'secret-pass' }) });
const authError = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), NAME, 'secret-pass');
if (authError) throw new Error(authError);
await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'auth', { timeout: 20000 });
log('registered', NAME);
await page.evaluate(async (handle) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  await a.createSubspace('Окна', handle, null);
}, `boards_${tag}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await clickText('Полный', '.editor-mode button');
await placeRecipe(page, 'cafe');
await sleep(1500);
const counter = await byName('Стойка');
await page.evaluate(`(() => { const c = ${C}; c.setVar('кафе_открыто', true); })()`).catch(() => undefined);


// ── the board's look: embers, notebook paper, a Lobster title, mono rows ──
const board = await byName('Постоянные гости');
await page.evaluate(`(() => { const c = ${C}; c.setPlayerVar(c.selfId, 'капучино_всего', 12); })()`);
const styled = structuredClone(board);
styled.sign.look = {
  ...styled.sign.look,
  background: { ...styled.sign.look.background, kind: 'gradient', color: '#2a1410', color2: '#6b2a17', angle: 170 },
  colors: { text: '#2c2a27', accent: '#ff8a4c', panel: '#fff6ea', panelOpacity: 0.92 },
  panels: { ...styled.sign.look.panels, style: 'retro2', shadow: 'hard' },
  font: 'p:lobster',
  rowsFont: 'p:jetbrains-mono',
};
await page.evaluate((o) => window.__antiVoid.screen.get().session.client.updateObject(o), styled);
await sleep(4000);
await page.evaluate((id) => window.__antiVoid.game.select(id), board.id);
await sleep(1200);
const sectionOf = (title) => `[...document.querySelectorAll('.section')].find((s) => s.querySelector(':scope > button span')?.textContent.trim() === '${'${title}'}')`;
await page.evaluate((title) => {
  const s = [...document.querySelectorAll('.section')].find((x) => x.querySelector(':scope > button span')?.textContent.trim() === title);
  if (s && s.dataset.open !== 'true') s.querySelector(':scope > button').click();
}, 'Табличка');
await sleep(700);
await page.evaluate(() => {
  const s = [...document.querySelectorAll('.section')].find((x) => x.querySelector(':scope > button span')?.textContent.trim() === 'Табличка');
  [...s.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Шрифт')?.click();
});
await sleep(800);
const section = await page.evaluate(() => {
  const s = [...document.querySelectorAll('.section')].find((x) => x.querySelector(':scope > button span')?.textContent.trim() === 'Табличка');
  if (!s) return null;
  s.scrollIntoView({ block: 'start' });
  return { text: !!s.querySelector('textarea, input[type="text"]'), rows: [...s.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Строки') };
});
log('board section', JSON.stringify(section));
if (!section || section.text || !section.rows) fail('the board section is not just its look with two fonts');
void sectionOf;
await sleep(500);
await shot('01-editor-board');
await page.evaluate(() => window.__antiVoid.game.stores.editor.set({ ...window.__antiVoid.game.stores.editor.get(), selectedId: null }));
await clickText('Готово');
await sleep(1500);
await page.evaluate((id) => window.__antiVoid.game.stores.board.set(id), board.id);
await page.waitForSelector('.board-card', { timeout: 10000 });
await sleep(1500);
const win = await page.evaluate(() => {
  const c = document.querySelector('.board-card');
  return { style: c.dataset.panelStyle, plate: !!c.querySelector('.board-rows.lt-panel'), rows: c.querySelectorAll('.board-row').length, title: c.querySelector('.prompt-title') ? getComputedStyle(c.querySelector('.prompt-title')).fontFamily : 'no title', rowsFont: c.querySelector('.board-rows') ? getComputedStyle(c.querySelector('.board-rows')).fontFamily : 'no rows', classes: c.className };
});
log('window', JSON.stringify(win));
if (win.style !== 'retro2' || !win.plate || !win.title.includes('Lobster') || !win.rowsFont.includes('JetBrains')) fail('the board window does not wear its plate look');
await shot('02-board-window-screen');
await shot('03-board-window', '.board-card');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
