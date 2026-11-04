// The F-keys that open windows: F2 screenshot, F4 music, F6 editor, F7 graphics, F9 settings, and that
// F1 still hides the interface (then only F2 works), and a rebound key follows. Pages edition:
//   npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/f-keys.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/f-keys';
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
  protocolTimeout: 600000,
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Клавиши', `fk${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const press = async (key) => {
  await page.keyboard.press(key);
  await sleep(700);
};
const dialog = () => page.evaluate(() => document.querySelector('[role="dialog"]')?.getAttribute('aria-label') ?? null);
const music = () => page.evaluate(() => !!document.querySelector('.music-panel'));
const editing = () => page.evaluate(() => window.__antiVoid.game.stores.editor.get().active);
const check = (what, ok) => (ok ? log('ok  ', what) : fail(what));
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

await press('F2');
check('F2 opens the screenshot window', (await dialog()) === 'Сделать скриншот');
await shot('f2');
await press('Escape');
check('Esc closes it', (await dialog()) === null);

await press('F9');
check('F9 opens settings', (await dialog()) === 'Настройки');
await press('F9');
check('F9 again closes them', (await dialog()) === null);

await press('F7');
check('F7 opens graphics', (await dialog()) === 'Настройки графики');
await shot('f7');
await press('F7');
check('F7 again closes it', (await dialog()) === null);
await press('F9');
check('F9 after F7 opens the main page, not graphics', (await dialog()) === 'Настройки');
await press('F9');

await press('F4');
check('F4 opens the music panel', await music());
await press('F4');
check('F4 again closes it', !(await music()));

await press('F6');
check('F6 enters the editor', await editing());
await press('F6');
check('F6 again leaves it', !(await editing()));

await press('F1');
await press('F9');
check('hidden interface: F9 opens nothing', (await dialog()) === null);
await press('F2');
check('hidden interface: F2 still works', (await dialog()) === 'Сделать скриншот');
await press('Escape');
await press('F1');

// A rebound key: F2's action goes to a letter, F2 does nothing.
await page.evaluate(async () => {
  const m = await import('/src/game/input/keybinds.ts');
  m.setKeyBind('screenshot', 0, 'KeyP');
});
await press('F2');
check('after rebinding F2 is free', (await dialog()) === null);
await press('p');
check('the new key opens the screenshot window', (await dialog()) === 'Сделать скриншот');
await press('Escape');

if (errors.length) fail(`page errors: ${errors.slice(0, 3).join(' | ')}`);
await browser.close();
log(process.exitCode ? 'FAILED' : 'done');
