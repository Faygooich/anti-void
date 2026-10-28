// Rebinding the game keys (Menu → Keys, and Keys on the home screen): a slot listens for the
// next key, a key taken from another action says so, the new keys drive the Матия, the HUD
// writes them, and they survive a reload.
// Uses the Pages edition: npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/keybinds.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/keybinds';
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
const errors = [];

const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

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
  await sleep(400);
};
const count = (sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
/** The text of an action's slots in the dialog: [main, spare]. */
const slots = (label) =>
  page.evaluate((l) => {
    const row = [...document.querySelectorAll('.keys-row')].find((r) => r.firstElementChild?.textContent === l);
    return row ? [...row.querySelectorAll('.key-slot')].map((b) => b.textContent) : null;
  }, label);
const clickSlot = (label, i) =>
  page.evaluate(
    (l, n) => [...document.querySelectorAll('.keys-row')].find((r) => r.firstElementChild?.textContent === l).querySelectorAll('.key-slot')[n].click(),
    label,
    i,
  );
const rebind = async (label, i, key) => {
  await clickSlot(label, i);
  await sleep(150);
  await page.keyboard.press(key);
  await sleep(250);
};
const pos = () => page.evaluate(() => ({ x: window.__antiVoid.game.player.x, z: window.__antiVoid.game.player.z }));
const hold = async (key, ms) => {
  await page.keyboard.down(key);
  await sleep(ms);
  await page.keyboard.up(key);
  await sleep(250);
};
const moved = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(() => localStorage.removeItem('anti-void.keys'));

// ── Home screen ───────────────────────────────────────────
await clickText('Настройки', '.link-btn');
await clickText('Клавиши', '.dialog button');
if (!(await count('.keys-row'))) fail('home: no keys dialog');
const up0 = await slots('Вперёд');
if (up0?.join() !== 'W,↑') fail(`home: defaults ${up0}`);
await shot('01-home-dialog');
await page.keyboard.press('Escape');
await sleep(300);
await page.keyboard.press('Escape');
await sleep(300);

await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Клавиши', `keys${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

const hint = await page.evaluate(() => document.querySelector('.hud-tc .hint-pill')?.textContent ?? '');
if (!hint.startsWith('WASD - идти · Shift - бежать · Пробел - прыжок · E')) fail(`controls hint: ${hint}`);

// ── In the game: Menu → Keys ──────────────────────────────
await clickText('Меню');
await clickText('Настройки', '.menu-pop button');
await clickText('Клавиши', '.dialog button');
if (!(await count('.keys-row'))) fail('game: no keys dialog');

await clickSlot('Вперёд', 0);
await sleep(200);
const listening = await slots('Вперёд');
if (listening?.[0] !== 'Нажмите...') fail(`slot not listening: ${listening}`);
await shot('02-listening');
// Esc cancels, the dialog stays.
await page.keyboard.press('Escape');
await sleep(250);
if (!(await count('.keys-row'))) fail('Esc while listening closed the dialog');
if ((await slots('Вперёд'))?.join() !== 'W,↑') fail('Esc changed the key');

await rebind('Вперёд', 0, 'KeyI');
await rebind('Вперёд', 1, 'KeyE'); // taken from Interact
const note = await page.evaluate(() => document.querySelector('.keys-note')?.textContent ?? '');
if (!note.includes('E') || !note.includes('Взаимодействие')) fail(`no theft note: ${note}`);
if ((await slots('Вперёд'))?.join() !== 'I,E') fail(`forward: ${await slots('Вперёд')}`);
if ((await slots('Взаимодействие'))?.join() !== '-,Enter') fail(`interact: ${await slots('Взаимодействие')}`);
await rebind('Скрыть / вернуть интерфейс', 0, 'KeyH');
await rebind('Прыжок', 1, 'Backspace'); // clears (was empty anyway)
await rebind('Открыть чат', 0, 'KeyT');
await shot('03-rebound');
await page.keyboard.press('Escape');
await sleep(400);
await page.keyboard.press('Escape');
await sleep(400);
if (await count('.keys-row')) fail('dialog did not close');

// The Матия obeys the new keys, and W no longer walks.
let p0 = await pos();
await hold('KeyW', 700);
let p1 = await pos();
if (moved(p0, p1) > 0.05) fail(`W still walks: ${moved(p0, p1).toFixed(2)} m`);
await hold('KeyI', 700);
let p2 = await pos();
if (moved(p1, p2) < 0.3) fail(`I did not walk: ${moved(p1, p2).toFixed(2)} m`);
log('walked on I', moved(p1, p2).toFixed(2), 'm');

// F1 does nothing now; H hides and brings back.
await page.keyboard.press('F1');
await sleep(400);
if (!(await count('.hud-br'))) fail('F1 still hides the interface');
await page.keyboard.press('KeyH');
await sleep(400);
if (await count('.hud-br')) fail('H did not hide the interface');
const hiddenHint = await page.evaluate(() => document.querySelector('.hint-pill')?.textContent ?? '');
if (!hiddenHint.startsWith('H -')) fail(`hidden hint: ${hiddenHint}`);
await shot('04-hidden-h');
await page.keyboard.press('KeyH');
await sleep(400);
if (!(await count('.hud-br'))) fail('H did not bring the interface back');

// T opens the chat, and typing "h" in it doesn't hide anything.
await page.keyboard.press('KeyT');
await sleep(300);
if (!(await page.evaluate(() => document.activeElement?.tagName === 'INPUT'))) fail('T did not open the chat');
await page.keyboard.type('hi');
await sleep(200);
if (!(await count('.hud-br'))) fail('typing h in the chat hid the interface');
await page.keyboard.press('Escape');
await sleep(300);

const chatHint = await page.evaluate(() => document.querySelector('.chat-system')?.textContent ?? '');
if (chatHint && !chatHint.includes('T')) fail(`chat hint: ${chatHint}`);

// The menu writes the new key.
await clickText('Меню');
const menuKbd = await page.evaluate(() => document.querySelector('.menu-kbd')?.textContent);
if (menuKbd !== 'H') fail(`menu kbd: ${menuKbd}`);
await shot('05-menu');
await page.keyboard.press('Escape');
await clickText('Меню');

// Kept after a reload.
await page.reload();
await page.waitForFunction(() => window.__antiVoid?.screen.get().name, { timeout: 60000 });
const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('anti-void.keys') ?? '{}'));
if (saved.up?.join() !== 'KeyI,KeyE' || saved.hideUi?.[0] !== 'KeyH') fail(`not saved: ${JSON.stringify(saved)}`);

// Restore defaults.
log('after reload on', await page.evaluate(() => window.__antiVoid.screen.get().name));
await page.goto(`${BASE}?e2e=1`);
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
{
  await clickText('Настройки', '.link-btn');
  await clickText('Клавиши', '.dialog button');
  if ((await slots('Вперёд'))?.join() !== 'I,E') fail('home dialog does not show the saved keys');
  await clickText('Вернуть как было', '.dialog button');
  if ((await slots('Вперёд'))?.join() !== 'W,↑' || (await slots('Взаимодействие'))?.join() !== 'E,Enter') fail('reset did not restore');
  await shot('06-reset');
}

if (errors.length) fail(`page errors:\n${errors.join('\n')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
