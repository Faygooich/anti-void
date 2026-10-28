// The hand-drawn details of «Чистовик»: a pencil loop round the HUD's text buttons, the editor tabs'
// plate riding to the chosen tab, toasts with a check / «!», and the pencil-dash keyboard focus.
// Uses the Pages edition: node node_modules/vite/bin/vite.js --mode pages --host 127.0.0.1 --port 5243
//   BASE=http://127.0.0.1:5243/ node e2e/sketch-details.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5243/';
const OUT = 'e2e/out/sketch-details';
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
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Детали', `details${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name, sel, pad = 24) => {
  const clip = sel
    ? await page.evaluate(
        (s, p) => {
          const r = document.querySelector(s).getBoundingClientRect();
          return { x: Math.max(0, r.x - p), y: Math.max(0, r.y - p), width: r.width + p * 2, height: r.height + p * 2 };
        },
        sel,
        pad,
      )
    : undefined;
  await page.screenshot({ path: `${OUT}/${name}.png`, clip });
  log('shot', name);
};
const buttonByText = (text) =>
  page.evaluateHandle((t) => [...document.querySelectorAll('button')].filter((b) => b.textContent.trim().startsWith(t)).sort((a, b) => a.textContent.length - b.textContent.length)[0], text);
const loopOffset = (text) =>
  page.evaluate((t) => {
    const b = [...document.querySelectorAll('.hud-br button')].find((x) => x.textContent.trim().startsWith(t));
    const p = b?.querySelector('.pencil-loop path');
    return p ? parseFloat(getComputedStyle(p).strokeDashoffset) : null;
  }, text);

// 1. HUD: at rest no loop, under the pointer the loop is drawn in.
if ((await loopOffset('Эмоции')) !== 1) fail(`loop visible at rest: ${await loopOffset('Эмоции')}`);
await shot('01-hud-rest', '.hud-br');
const emotes = await buttonByText('Эмоции');
await emotes.hover();
await sleep(150);
await shot('02-hud-hover-mid', '.hud-br');
await sleep(500);
if ((await loopOffset('Эмоции')) !== 0) fail(`loop not drawn on hover: ${await loopOffset('Эмоции')}`);
await shot('03-hud-hover', '.hud-br');
await emotes.click();
await page.mouse.move(640, 300);
await sleep(600);
if ((await loopOffset('Эмоции')) !== 0) fail('loop gone while the emotes menu is open');
await shot('04-hud-menu-open', '.hud-br', 60);
await emotes.click();
await sleep(600);

// 2. Toasts: done / error / plain.
await page.evaluate(() => {
  const a = window.__antiVoid;
  a.notify('matiaSaved', undefined, 'done');
  a.notify('serverBad', undefined, 'error');
  a.notify('blinkieNowhere');
});
await sleep(700);
const icons = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => `${t.dataset.tone}:${t.querySelector('.toast-icon') ? 'icon' : 'none'}`));
log('toasts', icons.join(' '));
if (icons.join(' ') !== 'done:icon error:icon info:none') fail(`toast icons ${icons.join(' ')}`);
await shot('05-toasts', '.toasts', 16);

// 3. Editor tabs: the plate sits under «Объекты», then rides to «Комната». An empty room opens the
//    editor on «choose», which has no tabs: put one object in first.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const t = await import('/src/types/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const cafe = { id: 'g_cafe', name: 'Кафе' };
  client.createObject(m.createSpatialObject('рычаг', -1, 0));
  // A name too long for the row and a poster: the name must end in «…» before the group tag, the kinds show as signs.
  client.createObject({ ...m.createSpatialObject('Кофемашина с очень длинным названием', 1, 0), group: cafe });
  client.createObject({ ...m.createWallObject('Постер', t.WALL_IDS[0], 0, 1.2), group: cafe });
  await new Promise((r) => setTimeout(r, 800));
});
await (await buttonByText('Редактор')).click();
await page.waitForSelector('.editor-tabs .segmented-thumb', { timeout: 15000 });
await sleep(900);
const plate = () =>
  page.evaluate(() => {
    const seg = document.querySelector('.editor-tabs .segmented');
    const th = seg.querySelector('.segmented-thumb');
    const on = seg.querySelector('button[aria-pressed="true"]');
    const a = th.getBoundingClientRect();
    const b = on.getBoundingClientRect();
    return { dx: Math.round(a.x - b.x), dw: Math.round(a.width - b.width), sk: th.dataset.sk, fill: getComputedStyle(th).getPropertyValue('--sk-fill').trim() };
  });
let p = await plate();
log('plate on objects', JSON.stringify(p));
if (Math.abs(p.dx) > 1 || Math.abs(p.dw) > 1 || p.sk !== '1') fail(`plate not under the chosen tab ${JSON.stringify(p)}`);
await shot('06-tabs-objects', '.editor-tabs .segmented', 14);

// Step 2 of «Чистовик»: the panel is ink + lavender by default, its title has a line of its own, the
// list's names never run into the group tag and the kind is a drawn sign.
const panel = await page.evaluate(() => {
  const p = document.querySelector('.object-panel');
  const title = p.querySelector('.object-panel-title');
  const lh = parseFloat(getComputedStyle(title).lineHeight) || parseFloat(getComputedStyle(title).fontSize) * 1.3;
  // Object rows only (they carry a dot); a group's own row has no kind.
  const rows = [...p.querySelectorAll('.object-list-item')].filter((r) => r.querySelector('.dot')).map((r) => {
    const name = r.querySelector('.grow').getBoundingClientRect();
    const tag = r.querySelector('.object-group-tag')?.getBoundingClientRect();
    return { name: r.querySelector('.grow').textContent, overlap: tag ? Math.round(name.right - tag.left) : null, kind: !!r.querySelector('.object-kind svg') };
  });
  return {
    accent: getComputedStyle(p).getPropertyValue('--accent').trim(),
    soft: getComputedStyle(p).getPropertyValue('--accent-soft').trim(),
    titleLines: Math.round(title.getBoundingClientRect().height / lh),
    rows,
  };
});
log('panel', JSON.stringify(panel));
if (panel.accent !== '#2c2a27' || panel.soft !== '#e8eaf7') fail(`panel colours ${panel.accent} ${panel.soft}`);
if (panel.titleLines !== 1) fail(`panel title on ${panel.titleLines} lines`);
for (const r of panel.rows) {
  if (r.overlap !== null && r.overlap > 0) fail(`«${r.name}» runs ${r.overlap}px under its group tag`);
  if (!r.kind) fail(`«${r.name}» has no kind sign`);
}
await shot('06b-object-list', '.object-panel', 0);
// The colours card opens under the tools, the palette button stays clickable to close it.
await page.click('[data-editor-colors-toggle]');
await sleep(500);
const covered = await page.evaluate(() => {
  const b = document.querySelector('[data-editor-colors-toggle]').getBoundingClientRect();
  const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
  return !hit?.closest('[data-editor-colors-toggle]');
});
if (covered) fail('the colours card covers the palette button');
await shot('06c-colors-open', '.object-panel', 0);
await page.click('[data-editor-colors-toggle]');
await sleep(400);
await (await buttonByText('Комната')).click();
await sleep(120);
await shot('07-tabs-moving', '.editor-tabs .segmented', 14);
await sleep(800);
p = await plate();
log('plate on room', JSON.stringify(p));
if (Math.abs(p.dx) > 1 || Math.abs(p.dw) > 1) fail(`plate did not ride to «Комната» ${JSON.stringify(p)}`);
await shot('08-tabs-room', '.editor-tabs .segmented', 14);
await shot('09-editor-panel', '.object-panel', 0);

// 4. Keyboard focus shows the pencil dash. Tab itself is the players list in a room, so the focus is
//    put on the button as the keyboard would (focusVisible), on the ink «Готово» and on a tab.
for (const [i, sel] of ['.object-panel .btn-primary', '.editor-tabs .segmented button:not([aria-pressed="true"])'].entries()) {
  const style = await page.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return 'missing';
    el.focus({ focusVisible: true });
    if (!el.matches(':focus-visible')) return 'not focus-visible';
    document.querySelectorAll('[data-e2e-focus]').forEach((e) => e.removeAttribute('data-e2e-focus'));
    el.setAttribute('data-e2e-focus', '1');
    const cs = getComputedStyle(el);
    return `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineOffset}`;
  }, sel);
  log('focus', sel, style);
  if (!style.startsWith('dashed')) fail(`no pencil focus on ${sel}: ${style}`);
  else await shot(`10-focus-${i}`, '[data-e2e-focus]', 20);
}
await page.screenshot({ path: `${OUT}/11-whole.png` });

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'ALL OK');
await browser.close();
