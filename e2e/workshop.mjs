// Логика, фаза 6 «Мастерская» in the real game: the café is placed from its recipe (e2e fixture) and works from
// step 1 to 8 (9 and 10 are the clock and a week: unit tests); the wide logic window with the
// rules as sentences, the signal map, a recorded rule, linked copies.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/workshop.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { placeRecipe } from './lib/recipes.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/workshop';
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
await page.setViewport({ width: Number(process.env.W ?? 1440), height: Number(process.env.H ?? 860) });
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
  await a.finishMatia({ ...a.screen.get().character, name: 'Бариста' }, { kind: 'home' });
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
const vars = () => page.evaluate(`${C}.state.subspace.variables`);
const myVars = () => page.evaluate(`(() => { const c = ${C}; return c.playerVars.get()[c.selfId] ?? {}; })()`);
const held = () => page.evaluate(`(() => { const c = ${C}; return c.heldItems.get()[c.selfId] ?? null; })()`);
const goTo = (x, z) => page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x, z), x, z);
const near = async (name, dz = 0.9) => {
  const o = await byName(name);
  await goTo(o.position.x, o.position.z + dz);
  await sleep(600);
};

// ── the editor in «Полный»; the café from its recipe (now an e2e fixture) ──
await clickText('Меню');
await clickText('Редактор');
await sleep(1200);
await clickText('Полный', '.editor-mode button');
await sleep(500);
await shot('01-editor-full');
await placeRecipe(page, 'cafe');
await sleep(1500);
const placed = await objects();
log('placed:', placed.map((o) => o.name).join(', '));
if (placed.length !== 8) fail(`the café placed ${placed.length} objects`);
if (new Set(placed.map((o) => o.group?.id)).size !== 1) fail('the café is not one group');
const defs = await page.evaluate(`${C}.state.subspace.varDefs.map((d) => d.name)`);
for (const name of ['монетки', 'заказы', 'выручка', 'вымыто', 'машина_занята']) if (!defs.includes(name)) fail(`no variable ${name}`);

// ── the logic window ──
const counter = await byName('Стойка');
await page.evaluate((id) => window.__antiVoid.game.select(id), counter.id);
await sleep(800);
await clickText('Поведение', '.editor-tabs-row button'); // the rules live on the card's «Поведение» tab
await clickText('Открыть логику');
await page.waitForSelector('.logic-window', { timeout: 5000 });
await sleep(700);
await shot('02-logic-window');
// Open «Оплата капучино» by its sentence.
await page.evaluate(() => {
  const wrap = [...document.querySelectorAll('.rule-wrap')].find((w) => w.querySelector('.rule-name')?.value === 'Оплата капучино');
  wrap?.querySelector('.rule-sentence')?.click();
});
await sleep(700);
await page.evaluate(() => {
  const wrap = [...document.querySelectorAll('.rule-wrap')].find((w) => w.querySelector('.rule-name')?.value === 'Оплата капучино');
  wrap?.scrollIntoView({ block: 'start' });
});
await sleep(500);
await shot('03-rule-open');
const sentence = await page.evaluate(() => [...document.querySelectorAll('.rule-sentence')].map((s) => s.textContent));
log('sentences:', sentence.slice(0, 3).join(' | '));
if (!sentence.some((s) => s.includes('сигнал «варить»') && s.includes('«Кофемашина»'))) fail('no sentence for the payment');

// The signal map.
await page.click('.logic-window button[aria-label="Карта сигналов над комнатой"]');
await sleep(900);
const wires = await page.evaluate(() => document.querySelectorAll('.signal-wire').length);
log('wires:', wires);
if (wires < 3) fail(`signal map: ${wires} wires`);
await shot('04-signal-map');

// Drag the first step of the payment down below the second.
const firstStep = async () => (await byName('Стойка')).rules.find((r) => r.name === 'Оплата капучино').actions[0].name;
const before = await firstStep();
// Fold the steps of «То» down to their phrases first: short rows, and folding is checked too.
const folded = await page.evaluate(() => {
  const wrap = [...document.querySelectorAll('.rule-wrap')].find((w) => w.querySelector('.rule-name')?.value === 'Оплата капучино');
  const part = [...wrap.querySelectorAll('.rule-part')][2];
  for (const b of part.querySelectorAll('.rule-fold')) b.click();
  return part.querySelectorAll('.rule-fold').length;
});
await sleep(500);
log('folded steps:', folded);
await sleep(300);
const phrases = await page.evaluate(() => document.querySelectorAll('.rule-item-phrase').length);
if (phrases < folded) fail('folding the steps did not show their phrases');
await page.evaluate(() => {
  const wrap = [...document.querySelectorAll('.rule-wrap')].find((w) => w.querySelector('.rule-name')?.value === 'Оплата капучино');
  [...wrap.querySelectorAll('.rule-part')][2].scrollIntoView({ block: 'center' });
});
await sleep(400);
await shot('03b-steps-folded');
const grip = await page.evaluateHandle(() => {
  const wrap = [...document.querySelectorAll('.rule-wrap')].find((w) => w.querySelector('.rule-name')?.value === 'Оплата капучино');
  return [...wrap.querySelectorAll('.rule-part')][2].querySelector('.rule-item .rule-grip');
});
await grip.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await sleep(400);
const box = await grip.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down();
// Down past the middle of the next step.
const next = await page.evaluate(() => {
  const wrap = [...document.querySelectorAll('.rule-wrap')].find((w) => w.querySelector('.rule-name')?.value === 'Оплата капучино');
  const r = [...wrap.querySelectorAll('.rule-part')][2].querySelectorAll('.rule-item')[1].getBoundingClientRect();
  return r.bottom;
});
const travel = Math.min(next + 10, 850) - (box.y + box.height / 2);
for (let i = 1; i <= 12; i++) {
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + (travel * i) / 12);
  await sleep(40);
}
await page.mouse.up();
await sleep(800);
const after = await firstStep();
log('first step:', before, '→', after);
if (before === after) fail('dragging a step did not reorder it');
// Put it back as it was (Ctrl+Z).
if (before !== after) await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
if (before !== after) {
  await page.keyboard.down('Control');
  await press('KeyZ');
  await page.keyboard.up('Control');
}
await sleep(800);

// ── recording: «Записать» in the sign's closing rule, move the table, stop ──
const sign = await byName('Кафе');
await page.evaluate((id) => window.__antiVoid.game.select(id), sign.id);
await sleep(800);
await page.evaluate(() => [...document.querySelectorAll('.rule-sentence')][0]?.click());
await sleep(500);
await clickText('Записать');
await page.waitForSelector('.record-bar', { timeout: 3000 });
const table = await byName('Столик');
await page.evaluate(
  (t) => {
    const c = window.__antiVoid.screen.get().session.client;
    c.updateObject({ ...t, position: { ...t.position, x: t.position.x + 1 }, rotation: 45 });
  },
  table,
);
await sleep(700);
await shot('05-recording');
await clickText('Стоп');
await sleep(1200);
const signAfter = await byName('Кафе');
const tableAfter = await byName('Столик');
const close = signAfter.rules.find((r) => r.trigger.type === 'clock' && r.trigger.hour === 23);
const recorded = close.actions.filter((a) => a.target?.id === table.id).map((a) => a.type);
log('recorded:', recorded.join(', '));
if (!recorded.includes('moveObject') || !recorded.includes('turnObject')) fail('the recording made no move and turn steps');
if (Math.abs(tableAfter.position.x - table.position.x) > 1e-6 || tableAfter.rotation !== table.rotation) fail('the table did not go back after the recording');
await shot('06-recorded');

// ── linked copies: the table becomes a template, one more is placed, a rename reaches both ──
await page.evaluate((id) => window.__antiVoid.game.select(id), table.id);
await sleep(800);
await clickText('Ещё', '.editor-tabs-row button'); // linked copies are on the «Ещё» tab
await clickText('Сделать шаблоном');
await sleep(500);
await clickText('Поставить ещё');
await sleep(1200);
const tables = (await objects()).filter((o) => o.link);
if (tables.length !== 2) fail(`linked copies: ${tables.length}`);
await page.evaluate((id) => window.__antiVoid.game.select(id), tables[1].id);
await sleep(800);
await clickText('Вид', '.editor-tabs-row button'); // the name is on the «Вид» tab
await page.evaluate(() => {
  const input = [...document.querySelectorAll('.object-panel label.field')].find((l) => l.textContent.includes('Название'))?.querySelector('input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(input, 'Столик у окна');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(1200);
const names = (await objects()).filter((o) => o.link).map((o) => o.name);
log('linked names:', names.join(', '));
if (!names.every((n) => n === 'Столик у окна')) fail('a rename did not reach the linked copy');
await shot('07-linked');

// ── the café, played: steps 1-8 ──
await page.evaluate(() => {
  window.__antiVoid.screen.get().session.client.logicLog.set([]);
});
await clickText('Готово');
await sleep(1200);
// 1. The entrance greets.
const entrance = await byName('Вход');
await goTo(entrance.position.x, entrance.position.z + 3);
await sleep(600);
await goTo(entrance.position.x, entrance.position.z);
await sleep(900);
const bubbles = await page.evaluate(() => window.__antiVoid.game.stores.bubbles.get().map((b) => b.text));
log('bubbles:', bubbles.join(' | '));
if (!bubbles.some((b) => b.startsWith('Добро пожаловать'))) fail('step 1: no greeting');
// 2. E at the counter: the menu.
await near('Стойка');
await press('KeyE');
await sleep(600);
const prompt = await page.evaluate(`${C}.prompt.get()`);
if (prompt?.kind !== 'menu') fail('step 2: no menu');
await shot('08-menu');
// 3. Cappuccino: minus 3.
await press('Enter');
await sleep(1200);
if ((await myVars())['монетки'] !== 7) fail(`step 3: coins ${JSON.stringify(await myVars())}`);
// 4. The machine is busy; 5. the barista walks.
if ((await vars())['машина_занята'] !== true) fail('step 4: the machine is not busy');
if (!(await byName('Бариста')).path && !(await page.evaluate(`${C}.logicLog.get().some((l) => l.signal === 'к_машине' && l.outcome === 'fired')`))) {
  fail('step 5: the barista is not walking');
  log(JSON.stringify((await byName('Стойка')).rules.find((r) => r.name === 'Оплата капучино').actions.map((a) => a.name)), JSON.stringify(await page.evaluate(`${C}.logicLog.get().map((l) => [l.objectId.slice(-4), l.outcome, l.signal])`)));
}
await shot('09-brewing');
// The next order while it brews: «Подождите».
await press('KeyE');
await sleep(500);
await press('Enter');
await sleep(800);
const wait = await page.evaluate(() => window.__antiVoid.game.stores.bubbles.get().map((b) => b.text));
if (!wait.some((b) => b.includes('Подождите'))) fail(`step 4: no «Подождите» (${wait.join(' | ')})`);
if ((await myVars())['монетки'] !== 7) fail('step 4: paid while the machine was busy');
// 6. The cup in hand.
await sleep(10500);
if ((await held())?.name !== 'чашка') fail(`step 6: holding ${JSON.stringify(await held())}`);
await shot('10-cup');
// 7. Sit at the table and drink.
await near('Столик у окна');
await press('KeyE');
await sleep(1500);
const emote = await page.evaluate(() => window.__antiVoid.game.player.emote);
// Sitting, or taking a sip while sitting.
if (emote !== 'sitDown' && emote !== 'drink') fail(`step 7: not sitting (${emote})`);
await shot('11-drinking');
// 8. The cup goes to the sink.
await near('Мойка');
await sleep(600);
await press('KeyE');
await sleep(900);
if ((await held()) !== null) fail('step 8: the cup is still in hand');
if ((await vars())['вымыто'] !== 1) fail(`step 8: washed ${(await vars())['вымыто']}`);
await shot('12-washed');

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
