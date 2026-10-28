// The editor's «{» list and the line under a field for a {…} that names nothing, in the real game.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ HEADED=1 node e2e/tokens.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/tokens';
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
    const client = window.__antiVoid.screen.get().session.client;
    client.setVarDefs([{ name: 'coins', scope: 'player', initial: 5, description: 'монетки' }]);
    client.setVariable('score', 7);
    const o = m.createSpatialObject('Стойка', 0, 2);
    o.id = 'o_counter';
    o.localVars = { cups: 2 };
    o.rules = [{ id: 'r', name: 'Счёт', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'setVar', scope: 'subspace', name: 'score', op: 'add', value: 1 }], cooldown: 0 }];
    client.createObject(o);
    await new Promise((r) => setTimeout(r, 500));
    window.__antiVoid.game.enterEditor();
    await new Promise((r) => setTimeout(r, 800));
    window.__antiVoid.game.select('o_counter');
  });
  await sleep(1200);

  // The object's name: a plain field of the editor.
  const field = 'label.field input[value="Стойка"]';
  await page.waitForSelector(field, { timeout: 10000 });
  await page.click(field, { count: 3 });
  await page.keyboard.type('Стойка {');
  await sleep(500);
  const rows = await page.$$eval('.token-hint .token-hint-name', (els) => els.map((e) => e.textContent));
  log('rows:', rows.join(', '));
  for (const want of ['player.nick', 'player.coins', 'room.score', 'object.cups', 'time', 'date']) if (!rows.includes(want)) fail(`no ${want} in the list`);
  await shot('01-list');

  await page.keyboard.type('ro');
  await sleep(300);
  const filtered = await page.$$eval('.token-hint .token-hint-name', (els) => els.map((e) => e.textContent));
  log('after «ro»:', filtered.join(', '));
  if (filtered[0] !== 'room.score') fail('room.score is not first after «ro»');
  await shot('02-filtered');
  await page.keyboard.press('Enter');
  await sleep(400);
  const name = await page.evaluate(() => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.id === 'o_counter').name);
  log('name now:', name);
  if (name !== 'Стойка {room.score}') fail(`inserted: ${name}`);
  if (await page.$('.token-hints')) fail('the list stays open after Enter');

  await page.keyboard.type(' {room.scroe}');
  await sleep(500);
  const issues = await page.$$eval('.field-issue', (els) => els.map((e) => e.textContent));
  log('issues:', issues.join(' | '));
  if (!issues.some((i) => i.includes('{room.scroe}'))) fail('no line for {room.scroe}');
  await shot('03-issue');

  // Not in the chat.
  await page.evaluate(() => window.__antiVoid.game.exitEditor());
  await sleep(800);
  const chat = await page.$('.chat-input');
  if (chat) {
    await chat.click();
    await page.keyboard.type('{');
    await sleep(400);
    if (await page.$('.token-hints')) fail('the list opened in the chat');
  }
} catch (e) {
  fail(e.stack ?? String(e));
}
if (errors.length) log('page errors:', errors.slice(0, 5));
await browser.close();
log(process.exitCode ? 'FAILED' : 'OK');
