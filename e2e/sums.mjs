// Sums in braces in the real game: an NPC's «Идёт к точке» takes {player.pos.x} in X and Z (the «{»
// list opens under the field and names the player's place), the point is kept as typed, and a name
// nobody knows in a sum gets the red line.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5197 --config e2e/out/vite.sums.config.ts
//   BASE=http://127.0.0.1:5197/ node e2e/sums.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/sums';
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
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 820 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = async (name) => {
  await sleep(400);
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
  await sleep(500);
};
const selectAll = async (el) => {
  await el.click();
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
};
const point = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('o_npc').npc.brain.states[0].activity.point);

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Лиса' }, { kind: 'home' });
    await a.createSubspace('Хоррор', `horror${Math.random().toString(36).slice(2, 8)}`, null);
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
  await sleep(1500);
  log('in the room');

  await page.evaluate(async () => {
    const m = await import('/src/model/subspace.ts');
    const a = window.__antiVoid;
    const npc = m.createNpcObject({ ...a.matias.get()[0], name: 'Моб' }, 0, -4, 'Моб');
    npc.id = 'o_npc';
    a.screen.get().session.client.createObject(npc);
    await new Promise((r) => setTimeout(r, 500));
  });
  await clickText('Меню');
  await clickText('Редактор');
  await sleep(1000);
  await clickText('Полный', '.editor-mode button');
  await page.evaluate(() => window.__antiVoid.game.select('o_npc'));
  await sleep(700);
  await clickText('Поведение', '.editor-tabs-row button');
  await clickText('Открыть логику');
  await sleep(800);
  if (!(await page.$('.npc-logic'))) fail('no NPC logic window');

  // The first state: «Идёт к точке».
  await shot('00-logic');
  const sheetOpen = !!(await page.$('.npc-sheet select'));
  log('sheet already open:', sheetOpen);
  const card = await page.evaluate(() => {
    const r = document.querySelector('.npc-state').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  log('card at', JSON.stringify(card));
  if (!sheetOpen) {
    await page.mouse.click(card.x, card.y);
    await sleep(900);
    await shot('00b-after-click');
    log('sheet after click:', !!(await page.$('.npc-sheet')), 'selects:', (await page.$$('.npc-sheet select')).length);
  }
  // The activity picker is a drawn drop-down: set the activity the way it would.
  await page.evaluate(() => {
    const c = window.__antiVoid.screen.get().session.client;
    const o = c.state.getObject('o_npc');
    const states = o.npc.brain.states.map((st, i) => (i === 0 ? { ...st, activity: { kind: 'goTo', point: { x: 0, z: 0 }, gait: 'run' } } : st));
    c.updateObject({ ...o, npc: { ...o.npc, brain: { ...o.npc.brain, states } } });
  });
  await sleep(600);
  const fields = await page.$$('.npc-sheet input[data-expr]');
  log('expression fields in the sheet:', fields.length);
  if (fields.length < 2) fail('no X/Z fields for the point');
  await shot('01-goto-point');

  // Typing «{» into X opens the list; «player.pos.x» is in it.
  await selectAll(fields[0]);
  await page.keyboard.type('{player.po');
  await sleep(500);
  const hints = await page.evaluate(() => [...document.querySelectorAll('.token-hint-name')].map((e) => e.textContent));
  log('hints:', hints.join(', '));
  if (!hints.includes('player.pos.x')) fail('the «{» list does not offer player.pos.x');
  await shot('02-hints');
  await page.keyboard.press('Enter');
  await sleep(300);
  await page.keyboard.press('Tab');
  await sleep(500);
  // A sum around a token stays as typed.
  await selectAll(fields[0]);
  await page.keyboard.type('{player.pos.x} + 1');
  await page.keyboard.press('Enter');
  await selectAll(fields[1]);
  await page.keyboard.type('{player.pos.z}');
  await page.keyboard.press('Enter');
  await sleep(700);
  const p = await point();
  log('point:', JSON.stringify(p));
  if (p?.x !== '{player.pos.x} + 1' || p?.z !== '{player.pos.z}') fail(`point kept wrong: ${JSON.stringify(p)}`);
  await shot('03-point-kept');

  // A name nobody knows gets the red line.
  await selectAll(fields[1]);
  await page.keyboard.type('{room.nothing * 2}');
  await page.keyboard.press('Enter');
  await sleep(600);
  const issue = await page.evaluate(() => document.querySelector('.npc-sheet .field-issue')?.textContent ?? '');
  log('issue:', issue);
  if (!issue) fail('no red line for an unknown variable in a sum');
  await shot('04-red-line');

  log('errors:', errors.length ? errors.join('\n') : 'none');
  if (errors.length) fail('page errors');
} finally {
  await browser.close();
}
