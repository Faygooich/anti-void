// The drop-down lists of the game open like the ones of «Мои сабспейсы» (a drawn field with a chevron,
// a paper list with a tick): «Ваша Матия» in the game, a choice in the HUD menu and one in the
// settings window (the list must stay over the window). Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ HEADED=1 node e2e/dropdown.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/dropdown';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};
const check = (ok, msg) => (ok ? log('ok  ', msg) : fail(msg));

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
const clickText = (sel, text) =>
  page.evaluate(
    (sel, text) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().startsWith(text));
      el?.click();
      return !!el;
    },
    sel,
    text,
  );
/** The list that is open: its rows, where it stands and what is on top at its middle. */
const list = () =>
  page.evaluate(() => {
    const pop = document.querySelector('.dd-pop');
    if (!pop) return null;
    const r = pop.getBoundingClientRect();
    const mid = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20));
    return {
      rows: [...pop.querySelectorAll('[role="option"]')].map((o) => o.textContent.trim()),
      chosen: pop.querySelector('[aria-selected="true"]')?.textContent.trim(),
      box: [r.left, r.top, r.right, r.bottom].map(Math.round),
      onTop: !!mid?.closest('.dd-pop'),
      bg: getComputedStyle(pop).backgroundColor,
    };
  });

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

  // 1. «Ваша Матия»: solid paper, the chevron turns over.
  await page.click('.hud-your-matia');
  await sleep(1000);
  const matia = await page.evaluate(() => {
    const pop = document.querySelector('.matia-switch-pop');
    const chev = document.querySelector('.hud-your-matia .subs-pick-chev');
    return { bg: pop && getComputedStyle(pop).backgroundColor, turn: chev && getComputedStyle(chev).transform };
  });
  log('matia switch', JSON.stringify(matia));
  check(matia.turn && matia.turn !== 'none' && matia.turn.startsWith('matrix(') && Number(matia.turn.split(',')[1]) < -0.9, 'its chevron turned over');
  await shot('01-your-matia');
  await page.keyboard.press('Escape');
  await sleep(500);

  // 2. A choice in the HUD menu.
  await clickText('.hud-br .btn', 'Меню');
  await sleep(900);
  await page.click('.menu-pop .dd-btn');
  await sleep(1000);
  const a = await list();
  log('hud choice', JSON.stringify(a));
  check(a && a.rows.length >= 2 && a.chosen, 'the HUD menu choice opens a list with a tick');
  check(a?.onTop, 'the list is on top');
  check(a && a.box[0] >= 0 && a.box[2] <= 1366 && a.box[1] >= 0 && a.box[3] <= 820, 'the list is on the screen');
  await shot('02-hud-choice');
  const other = a.rows.find((r) => r !== a.chosen);
  await clickText('.dd-pop [role="option"]', other);
  await sleep(600);
  check((await list()) === null, 'the list closes on a pick');
  check((await page.$eval('.menu-pop .dd-btn .dd-text', (e) => e.textContent.trim())) === other, 'the field shows the pick');

  // 3. A choice inside the settings window: the list stays over it, Esc closes only the list.
  await page.keyboard.press('F9');
  await sleep(1200);
  await shot('03a-after-f9');
  await page.click('.dialog .dd-btn');
  await sleep(1000);
  const b = await list();
  log('settings choice', JSON.stringify(b));
  check(b?.onTop, 'over the settings window the list is on top');
  await shot('03-in-dialog');
  await page.keyboard.press('Escape');
  await sleep(600);
  check((await list()) === null, 'Esc closes the list');
  check(!!(await page.$('.dialog')), 'and leaves the window open');

  // 4. The keyboard: the arrow opens the list on the chosen row, the arrows walk it, Enter picks.
  await page.focus('.dialog .dd-btn');
  await page.keyboard.press('ArrowDown');
  await sleep(700);
  const c = await page.evaluate(() => document.activeElement?.getAttribute('aria-selected'));
  check(c === 'true', 'the arrow opens the list with the chosen row in focus');
  // Down and back up to the same row: the language stays Russian for what follows.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await sleep(700);
  check((await list()) === null, 'Enter picks and closes');
  check(await page.evaluate(() => document.activeElement?.classList.contains('dd-btn')), 'the focus comes back to the field');

  // 5. The editor: a choice inside the logic window, and the picker of an action.
  await page.keyboard.press('Escape');
  await sleep(600);
  await page.evaluate(async () => {
    const m = await import('/src/model/subspace.ts');
    const { ACTIONS } = await import('/src/interaction/actions.ts');
    const client = window.__antiVoid.screen.get().session.client;
    const o = m.createSpatialObject('Стойка', 0, 1.5);
    o.id = 'o_counter';
    o.rules = [{ id: 'r1', name: 'Кофе', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [ACTIONS.showHud.create()], cooldown: 0 }];
    client.createObject(o);
    await new Promise((r) => setTimeout(r, 600));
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
  await sleep(1200);
  await page.click('.rule .rule-chev');
  await sleep(900);
  await shot('04-logic');
  await page.click('.action-picker-btn');
  await sleep(1000);
  await shot('05-action-picker');
  const open = await page.evaluate(() => {
    const m = document.querySelector('.action-picker-menu');
    const c = document.querySelector('.action-picker-btn .icon');
    return { menu: !!m, turn: c && getComputedStyle(c).transform };
  });
  check(open.menu && open.turn?.startsWith('matrix(0, -1'), 'the action picker opens with its chevron turned over');
  await page.keyboard.press('Escape');
  await sleep(600);
  const dd = await page.$('.rule .dd-btn');
  if (dd) {
    await dd.click();
    await sleep(1000);
    const d = await list();
    log('rule choice', JSON.stringify(d));
    check(d?.onTop && d.rows.length > 1, 'a choice of the logic window opens a list on top');
    await shot('06-rule-choice');
  } else log('no dropdown in the first rule, skipped');
} catch (e) {
  fail(e.stack ?? String(e));
}
if (errors.length) log('page errors:', errors.slice(0, 5));
await browser.close();
