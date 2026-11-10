// «Показать индикатор» bound to a variable, in the real game: «Кофе: 1» at the top of the screen,
// then the number changes by itself as the variable does (no second step), and «Убрать индикатор»
// picks it from the room's indicators. Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ HEADED=1 node e2e/hud-var.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/hud-var';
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
const plates = () => page.$$eval('.hud-panel .hud-label', (els) => els.map((e) => e.textContent));
const client = 'window.__antiVoid.screen.get().session.client';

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

  await page.evaluate(async () => {
    const m = await import('/src/model/subspace.ts');
    const { ACTIONS } = await import('/src/interaction/actions.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const hud = ACTIONS.showHud.create();
    const counter = m.createSpatialObject('Стойка', 0, 1.5);
    counter.id = 'o_counter';
    counter.rules = [
      {
        id: 'drink',
        name: 'Кофе',
        enabled: true,
        trigger: { type: 'interact' },
        conditions: [],
        actions: [{ type: 'setVar', scope: 'player', name: 'coffee', op: 'add', value: 1 }, { ...hud, label: 'Кофе', var: { scope: 'player', name: 'coffee' } }],
        cooldown: 0,
      },
      { id: 'bye', name: 'Хватит', enabled: true, trigger: { type: 'click' }, conditions: [], actions: [{ type: 'hideHud', key: hud.key, audience: 'self' }], cooldown: 0 },
    ];
    client.createObject(counter);
    await new Promise((r) => setTimeout(r, 600));
    window.__antiVoid.game.player.teleportFree(0, 0.6);
  });
  await sleep(800);
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('KeyE');
  await sleep(1200);
  const first = await plates();
  log('after E:', first.join(' | '));
  if (first[0] !== 'Кофе: 1') fail(`plate: ${first.join(',')}`);
  await shot('01-plate');

  // The variable changes by hand: the plate follows by itself, no step shows it again.
  await page.evaluate(`(() => { const c = ${client}; c.setPlayerVar(c.selfId, 'coffee', 7); })()`);
  await sleep(1000);
  const later = await plates();
  log('after the variable changed:', later.join(' | '));
  if (later[0] !== 'Кофе: 7') fail(`plate did not follow: ${later.join(',')}`);
  await shot('02-plate-live');

  // The step's card in the editor.
  await page.evaluate(async () => {
    window.__antiVoid.game.enterEditor();
    await new Promise((r) => setTimeout(r, 600));
    window.__antiVoid.game.select('o_counter');
  });
  await sleep(800);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Полный')?.click());
  await sleep(400);
  await page.evaluate(() => [...document.querySelectorAll('.editor-tabs-row button')].find((b) => b.textContent.includes('Поведение'))?.click());
  await sleep(400);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Открыть логику'))?.click());
  await sleep(1000);
  await page.evaluate(() => {
    const buttons = [...document.querySelector('.rule').querySelectorAll('button')];
    buttons[buttons.length - 1].click();
  });
  await sleep(800);
  await page.evaluate(() => {
    const field = [...document.querySelectorAll('.rule-field')].find((f) => f.textContent.includes('Подпись'));
    field?.scrollIntoView({ block: 'center' });
  });
  await sleep(400);
  const fields = await page.$$eval('.rule-field', (els) => els.map((e) => e.querySelector('span, label')?.textContent?.trim()).filter(Boolean));
  log('fields:', fields.join(' | '));
  if (fields.some((f) => /Имя индикатора/.test(f))) fail('«Имя индикатора» is still there');
  await shot('03-step-card');

  // «Убрать индикатор» lists the room's indicators by their words and object.
  const options = await page.evaluate(() => {
    const rules = [...document.querySelectorAll('.rule')];
    const last = rules[rules.length - 1];
    const buttons = [...last.querySelectorAll('button')];
    buttons[buttons.length - 1].click();
    return new Promise((r) =>
      setTimeout(() => {
        // The choice is a drawn Dropdown: open it and read the rows of its list.
        const field = [...last.querySelectorAll('.rule-field')].find((f) => f.textContent.includes('Какой'))?.querySelector('.dd-btn');
        field?.click();
        setTimeout(() => r([...document.querySelectorAll('.dd-pop [role="option"]')].map((o) => o.textContent)), 300);
      }, 600),
    );
  });
  log('hide options:', options.join(' | '));
  if (!options.includes('«Кофе» - Стойка')) fail('the indicator is not offered by its words');
  await shot('04-hide-card');
} catch (e) {
  fail(e.stack ?? String(e));
}
if (errors.length) log('page errors:', errors.slice(0, 5));
await browser.close();
log(process.exitCode ? 'FAILED' : 'OK');
