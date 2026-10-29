// The Матия editor's pivot, tilt, picture turning and empty-edge cropping in a real browser:
// cropping keeps a pixel with alpha 1/255, turning swaps the frame and keeps the pivot's pixel,
// and the body panel shows the new block with the pivot ring on the stage. Shots in e2e/out/matia-pivot.
//   npx vite --mode pages --host 127.0.0.1 --port 5197
//   BASE=http://127.0.0.1:5197/ node e2e/matia-pivot.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const OUT = 'e2e/out/matia-pivot';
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

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });

const ops = await page.evaluate(async () => {
  const a = window.__antiVoid;
  const { cropPartImage, turnPartImage } = await import('/src/editor/character/imageOps.ts');
  const { defaultPart } = await import('/src/model/character.ts');
  const assets = a.persistence.assets;
  // 40 × 20: an opaque box at (5,4)-(14,9) and one pixel at alpha 1/255 at (30,15).
  const c = document.createElement('canvas');
  c.width = 40;
  c.height = 20;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#c33';
  ctx.fillRect(5, 4, 10, 6);
  const px = ctx.createImageData(1, 1);
  px.data.set([0, 0, 0, 1]);
  ctx.putImageData(px, 30, 15);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const meta = await assets.importFile(blob, 't.png', 'image');
  const part = { ...defaultPart('leftArm'), sprite: { ...defaultPart('leftArm').sprite, assetId: meta.id, frameWidth: 40, frameHeight: 20 }, anchor: { x: 0.25, y: 0.5 } };
  const crop = await cropPartImage(assets, part);
  // 30°, then 90° from there: the same as 90° from the original; then back to 0° is the original itself.
  const { pictureTurn } = await import('/src/editor/character/imageOps.ts');
  const t30 = await turnPartImage(assets, part, 30);
  const turn = await turnPartImage(assets, { ...part, ...t30.patch }, 90);
  const shownTurn = turn.ok ? pictureTurn(turn.patch.sprite) : null;
  const back = turn.ok ? await turnPartImage(assets, { ...part, ...turn.patch }, 0) : null;
  const again = crop.ok ? await cropPartImage(assets, { ...part, ...crop.patch }) : null;
  return { crop, turn, again, shownTurn, back: back?.ok ? { same: back.patch.sprite.assetId === meta.id, w: back.patch.sprite.frameWidth, anchor: back.patch.anchor } : back };
});
log('turn shown', ops.shownTurn, 'back', JSON.stringify(ops.back));
if (ops.shownTurn !== 90) fail('the slider should show 90°');
if (!ops.back?.same || ops.back.w !== 40 || Math.abs(ops.back.anchor.x - 0.25) > 1e-9 || Math.abs(ops.back.anchor.y - 0.5) > 1e-9) fail('0° should give the original picture back');
log('crop', JSON.stringify(ops.crop.ok ? { w: ops.crop.patch.sprite.frameWidth, h: ops.crop.patch.sprite.frameHeight, anchor: ops.crop.patch.anchor } : ops.crop));
log('turn', JSON.stringify(ops.turn.ok ? { w: ops.turn.patch.sprite.frameWidth, h: ops.turn.patch.sprite.frameHeight, anchor: ops.turn.patch.anchor } : ops.turn));
log('crop again', JSON.stringify(ops.again));
if (!ops.crop.ok || ops.crop.patch.sprite.frameWidth !== 26 || ops.crop.patch.sprite.frameHeight !== 12) fail('crop should keep the faint pixel: 26 × 12');
// Anchor at px (10, 10) of 40×20 → (5, 6) of 26×12 → x 5/26, y 1 - 6/12.
else if (Math.abs(ops.crop.patch.anchor.x - 5 / 26) > 1e-9 || Math.abs(ops.crop.patch.anchor.y - 0.5) > 1e-9) fail('crop moved the anchor pixel');
if (!ops.turn.ok || ops.turn.patch.sprite.frameWidth !== 20 || ops.turn.patch.sprite.frameHeight !== 40) fail('a quarter turn should swap the frame: 20 × 40');
// Clockwise: px (10, 10) of 40×20 → (20 - 10, 10) = (10, 10) of 20×40 → x 0.5, y 0.75.
else if (Math.abs(ops.turn.patch.anchor.x - 0.5) > 1e-9 || Math.abs(ops.turn.patch.anchor.y - 0.75) > 1e-9) fail('turn moved the anchor pixel');
if (ops.again?.ok !== false || ops.again.reason !== 'nothingToCrop') fail('a cropped picture has nothing more to crop');

// The editor: left arm, the new blocks and the pivot ring.
await page.evaluate(() => window.__antiVoid.createMatia({ kind: 'home' }));
await sleep(1500);
const pills = await page.$$('.part-pill');
for (const p of pills) if ((await p.evaluate((e) => e.textContent)) === 'Левая рука') await p.click();
await sleep(800);
const labels = await page.evaluate(() => [...document.querySelectorAll('.editor-left .field-label, .editor-left .slider span[id]')].map((e) => e.textContent.trim()));
log('labels', labels.join(' | '));
for (const want of ['Вращение', 'Точка вращения X', 'Точка вращения Y', 'Наклон']) if (!labels.some((l) => l.startsWith(want))) fail(`no «${want}»`);
const dot = await page.evaluate(() => {
  const d = document.querySelector('.part-pivot-ring');
  return d ? { left: d.style.left, top: d.style.top } : null;
});
log('pivot dot', JSON.stringify(dot));
if (!dot || !dot.left) fail('no pivot ring on the stage');
await page.screenshot({ path: `${OUT}/editor.png` });

// The lock is there for anyone and opens Z.
const lock = await page.$('.editor-right button[title^="Снять ограничения"]');
if (!lock) fail('no lock beside «Пропорции»');
else {
  await lock.click();
  await sleep(400);
  const z = await page.evaluate(() => [...document.querySelectorAll('.editor-left .slider span[id]')].some((e) => e.textContent.trim() === 'Z'));
  if (!z) fail('the open lock shows no Z');
}
// Tilt the arm by 60°: it swings round the ring.
await page.evaluate(() => {
  const slider = [...document.querySelectorAll('.editor-left .slider')].find((s) => s.querySelector('span[id]')?.textContent.trim() === 'Наклон');
  slider?.querySelector('.slider-value')?.focus();
});
await page.keyboard.type('60');
await page.keyboard.press('Enter');
await sleep(800);
const tilt = await page.evaluate(() => {
  const slider = [...document.querySelectorAll('.editor-left .slider')].find((s) => s.querySelector('span[id]')?.textContent.trim() === 'Наклон');
  return slider?.querySelector('.slider-value')?.value ?? null;
});
log('tilt', tilt);
if (tilt !== '60°') fail('tilt did not take 60');
await page.screenshot({ path: `${OUT}/tilt.png` });

// Drop an 88 × 240 arm picture, then set «Поворот картинки» to 30°: the frame grows to 197 × 252.
await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = 88;
  c.height = 240;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#36a';
  ctx.fillRect(20, 0, 48, 240);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'arm.png', { type: 'image/png' }));
  const zone = document.querySelector('.editor-left .thumb')?.closest('.row');
  for (const type of ['dragenter', 'dragover', 'drop']) zone?.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
});
await sleep(1500);
await page.evaluate(() => {
  const slider = [...document.querySelectorAll('.editor-left .slider')].find((s) => s.querySelector('span[id]')?.textContent.trim() === 'Поворот картинки');
  slider?.querySelector('.slider-value')?.focus();
});
await page.keyboard.type('30');
await page.keyboard.press('Enter');
await sleep(1500);
const size = await page.evaluate(() => {
  const inputs = [...document.querySelectorAll('.editor-left .field input')].slice(0, 2).map((i) => i.value);
  const slider = [...document.querySelectorAll('.editor-left .slider')].find((s) => s.querySelector('span[id]')?.textContent.trim() === 'Поворот картинки');
  return { inputs, turn: slider?.querySelector('.slider-value')?.value ?? null };
});
log('turned arm', JSON.stringify(size));
if (size.turn !== '30°' || size.inputs[0] !== '197' || size.inputs[1] !== '252') fail('the slider should turn the arm by 30°: 197 × 252');
await page.screenshot({ path: `${OUT}/turned.png` });
await page.evaluate(() => document.querySelector('.editor-left .sk-scroll')?.scrollTo(0, 99999));
await sleep(300);
await page.screenshot({ path: `${OUT}/editor-bottom.png` });

if (errors.length) fail(`page errors:\n${errors.join('\n')}`);
await browser.close();
log(process.exitCode ? 'FAILED' : 'OK');
