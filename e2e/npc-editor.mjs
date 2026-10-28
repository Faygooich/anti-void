// The NPC logic window in the real game: «Открыть логику» from the NPC's card, states added on the
// canvas, an arrow drawn from a card's dot onto another card, a state's and an arrow's settings in
// the sheet, a dialogue written as a script. Frames at two window sizes for the author.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/npc-editor.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/npc-editor';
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
  // Firefox here takes 45-140 s to start.
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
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
  await a.finishMatia({ ...a.screen.get().character, name: 'Лиса' }, { kind: 'home' });
  await a.createSubspace('Редактор NPC', `npced${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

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
const brain = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('o_npc').npc.brain);
const center = (sel, i = 0) =>
  page.evaluate(
    (s, i) => {
      const r = document.querySelectorAll(s)[i].getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
    sel,
    i,
  );

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const a = window.__antiVoid;
  const npc = m.createNpcObject({ ...a.matias.get()[0], name: 'Бариста' }, 0, -1, 'За стойкой');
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
await shot('01-one-state');

// Two more states, then an arrow from the first to the second by dragging its dot.
await clickText('Состояние', '.npc-canvas-tools button');
await clickText('Готово', '.npc-sheet button');
await clickText('Состояние', '.npc-canvas-tools button');
await clickText('Готово', '.npc-sheet button');
let b = await brain();
log('states:', b.states.map((s) => `${s.name}@${s.at.x},${s.at.y}`).join(' | '));
if (b.states.length !== 3) fail(`states: ${b.states.length}`);
// Lay them out a little apart, then draw.
await page.evaluate(() => {
  const c = window.__antiVoid.screen.get().session.client;
  const o = c.state.getObject('o_npc');
  const at = [{ x: 40, y: 60 }, { x: 300, y: 60 }, { x: 170, y: 230 }];
  c.updateObject({ ...o, npc: { ...o.npc, brain: { ...o.npc.brain, states: o.npc.brain.states.map((s, i) => ({ ...s, at: at[i] })) } } });
});
await sleep(600);
await clickText('Показать всё', '.npc-canvas-tools button').catch(() => page.click('.npc-canvas-tools .btn-icon'));
const knob = await center('.npc-knob', 0);
const target = await center('.npc-state', 1);
await page.mouse.move(knob.x, knob.y);
await page.mouse.down();
for (let i = 1; i <= 8; i++) await page.mouse.move(knob.x + ((target.x - knob.x) * i) / 8, knob.y + ((target.y - knob.y) * i) / 8);
await shot('02-drawing-arrow');
await page.mouse.up();
await sleep(600);
b = await brain();
log('arrows:', JSON.stringify(b.transitions));
if (b.transitions.length !== 1) fail('no arrow drawn');
if (!(await page.$('.npc-sheet'))) fail('the arrow sheet did not open');
// «Когда»: a player came near.
await page.evaluate(() => {
  const sel = [...document.querySelectorAll('.npc-sheet select')][2];
  sel.value = 'playerNear';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(500);
await shot('03-arrow-sheet');
await clickText('Готово', '.npc-sheet button');

// The second state wanders.
await page.mouse.click((await center('.npc-state', 1)).x, (await center('.npc-state', 1)).y);
await sleep(500);
await page.evaluate(() => {
  const sel = [...document.querySelectorAll('.npc-sheet select')][0];
  sel.value = 'wander';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(600);
b = await brain();
if (b.states[1].activity.kind !== 'wander') fail(`activity: ${b.states[1].activity.kind}`);
await shot('04-state-sheet');
await clickText('Готово', '.npc-sheet button');
await shot('05-canvas');

// Dialogues: one, with a line and an answer.
await clickText('Диалоги', '.npc-logic-tabs button');
await clickText('Диалог', '.npc-dialogue-pick button');
await page.evaluate(() => {
  const ta = document.querySelector('.npc-line textarea');
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  set.call(ta, 'Привет! Кофе будешь?');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
});
await clickText('Ответ', '.npc-line button');
await page.evaluate(() => {
  const input = document.querySelector('.npc-answer input');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(input, 'Давай!');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
await sleep(400);
// «Дальше: + новая реплика» makes the next line.
await page.evaluate(() => {
  const sel = document.querySelector('.npc-answer select');
  sel.value = '__new';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
});
await sleep(700);
b = await brain();
const d = b.dialogues[0];
log('dialogue:', JSON.stringify(d));
if (!d || d.lines.length !== 2) fail('no second line');
if (d?.lines[0].answers[0]?.next !== d?.lines[1]?.id) fail('the answer does not lead to the new line');
await shot('06-dialogue');

// A smaller window.
await page.setViewport({ width: 1024, height: 640 });
await sleep(600);
await shot('07-small-dialogue');
await clickText('Состояния', '.npc-logic-tabs button');
await shot('08-small-canvas');

log('errors:', errors.length ? errors.join('\n') : 'none');
if (errors.length) fail('page errors');
await browser.close();
