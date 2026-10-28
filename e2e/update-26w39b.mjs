// 26w39b in the real game: the «Редактор» button, see-through walls, the editor camera (pan and
// lock), turning around a pivot, a line of text at a point, live variables with explicit yes/no,
// per-object shadows and coordinates to thousandths.
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/update-26w39b.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = process.env.OUT ?? 'e2e/out/26w39b';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

async function clickText(text, selector = 'button') {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 20000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(300);
}
/** Opens a collapsed section of the object form by its title. */
const openSection = (title) =>
  page.evaluate((t) => {
    const b = [...document.querySelectorAll('.section > button')].find((x) => x.textContent.trim().startsWith(t));
    if (b && b.getAttribute('aria-expanded') !== 'true') b.click();
    b?.scrollIntoView({ block: 'start' });
    return !!b;
  }, title);

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Проверка', `w39b${Math.random().toString(36).slice(2, 7)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(2000);
log('in the room');

// ── menu ──
log('== the menu');
const hud = await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent.trim()));
check(hud.includes('Редактор') && !hud.some((t) => t === 'Создать объект'), '«Редактор» replaces «Создать объект»');
await clickText('Меню');
const menu = await page.evaluate(() => [...document.querySelectorAll('.menu-pop button')].map((b) => b.textContent.trim()));
check(!menu.includes('Объекты'), 'no «Объекты» in the menu');
check(await page.evaluate(() => document.body.innerText.includes('Какие стены прятать')), 'the menu has the wall setting');
await shot('01-menu');
await clickText('Меню');

// ── see-through walls ──
log('== see-through walls');
const walls = await page.evaluate(async () => {
  const m = await import('/src/game/camera/wallFade.ts');
  const g = window.__antiVoid.game;
  const out = {};
  for (const mode of m.WALL_FADE_MODES) {
    m.setWallFade({ mode, opacity: 0.25 });
    await new Promise((r) => setTimeout(r, 1200));
    out[mode] = [...g.roomView.surfaces.values()].filter((s) => s.opacity.target < 1).map((s) => s.id).sort();
  }
  m.setWallFade({ mode: 'front', opacity: 0.25 });
  return out;
});
log('   faded:', JSON.stringify(walls));
check(walls.front1.length === 1 && !walls.front1.includes('ceiling'), 'one wall in front');
check(walls.front.includes('ceiling') && walls.front.length >= 2 && walls.front.length <= 4, 'two or three in front with the ceiling');
check(walls.walls.join() === 'east,north,south,west', 'all walls');
check(walls.all.join() === 'ceiling,east,north,south,west', 'all walls and the ceiling');
await sleep(800);
await shot('02-walls-front');
await page.evaluate(async () => (await import('/src/game/camera/wallFade.ts')).setWallFade({ mode: 'blocking', opacity: 0.08 }));

// ── editor: objects to play with ──
log('== editor');
const ids = await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const poster = m.createWallObject('постер', 'north', 0, 1.5);
  poster.rotation = 90;
  const box = m.createSpatialObject('ящик', 1.5, 1);
  const talker = m.createSpatialObject('говорун', -1.5, 1);
  talker.rules = [
    {
      ...m.createRule(),
      trigger: { type: 'click' },
      conditions: [],
      actions: [
        { type: 'showText', text: 'Я тут, в точке!', seconds: 20, atPoint: true, relative: false, x: 0, y: 2.2, z: 0 },
        { type: 'setLocalVar', name: 'clicks', op: 'add', value: 1 },
        { type: 'setSubspaceVar', name: 'open', op: 'toggle', value: true },
      ],
      cooldown: 0,
    },
  ];
  client.createObject(poster);
  client.createObject(box);
  client.createObject(talker);
  return { poster: poster.id, box: box.id, talker: talker.id };
});
await sleep(1500);

// A poster turned 90° around its bottom-middle: that point stays where it was unturned.
const pivot = await page.evaluate((id) => {
  const v = window.__antiVoid.game.objects.views.get(id);
  v.mesh.updateWorldMatrix(true, false);
  // Geometry is anchored at the pivot, so the mesh's local (0,0) is the pivot point.
  const p = v.mesh.localToWorld({ x: 0, y: 0, z: 0, isVector3: true, clone() {}, applyMatrix4(m) { const e = m.elements; const x = this.x, y = this.y, z = this.z; const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]); this.x = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w; this.y = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w; this.z = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w; return this; } });
  return { x: p.x, y: p.y, pivot: v.data.pivot, h: v.data.size.h * v.data.scale };
}, ids.poster);
log('   poster pivot at', JSON.stringify(pivot));
check(pivot.pivot && pivot.pivot.x === 0.5 && pivot.pivot.y === 0, 'new objects turn around the bottom-middle');
check(Math.abs(pivot.y - (1.5 - pivot.h / 2)) < 0.02 && Math.abs(pivot.x) < 0.02, 'the pivot stays at the bottom-middle of the unturned picture');

// Shadow off on the box.
await page.evaluate((id) => {
  const client = window.__antiVoid.screen.get().session.client;
  const o = client.state.getObject(id);
  client.updateObject({ ...o, shadow: { on: false, opacity: 0.5, width: 1, depth: 1, x: 0, z: 0 } });
}, ids.box);
await sleep(800);
check(await page.evaluate((id) => !window.__antiVoid.game.objects.views.get(id).shadow.visible, ids.box), 'a shadow switched off is gone');

// Text at a point: click the talker (through the authority).
await page.evaluate((id) => window.__antiVoid.screen.get().session.client.interact(id, 'click'), ids.talker);
await sleep(1200);
const bubble = await page.evaluate(() => {
  const b = window.__antiVoid.game.stores.bubbles.get().find((x) => x.text === 'Я тут, в точке!');
  return b ? { anchor: b.anchor, point: b.point } : null;
});
log('   bubble', JSON.stringify(bubble));
check(bubble?.point && bubble.point.x === 0 && bubble.point.y === 2.2 && bubble.point.z === 0, 'the line hangs at the room point, not over the object');
await shot('03-text-at-point');

// Open the editor on the talker.
await clickText('Редактор');
await sleep(800);
await page.evaluate((id) => window.__antiVoid.game.select(id), ids.talker);
await sleep(1200);
check(await page.evaluate(() => document.querySelector('.pivot-grid') !== null), 'the pivot grid is in the form');
check(await openSection('Тень'), 'a shadow section for standing objects');
check(await openSection('Переменные'), 'a variables section');
await sleep(500);
const vars = await page.evaluate(() => {
  const sec = [...document.querySelectorAll('.section')].find((s) => s.querySelector('button')?.textContent.startsWith('Переменные'));
  return sec?.innerText ?? '';
});
log('   variables:', JSON.stringify(vars.slice(0, 200)));
check(vars.includes('clicks') && vars.includes('open'), 'object and subspace variables are listed');
await shot('04-variables');

// Live: another click moves the numbers.
await page.evaluate((id) => window.__antiVoid.screen.get().session.client.interact(id, 'click'), ids.talker);
await sleep(1200);
const live = await page.evaluate(() => {
  const inputs = [...document.querySelectorAll('.section .field')].filter((f) => f.querySelector('span')?.textContent === 'clicks');
  return inputs[0]?.querySelector('input.input')?.value ?? null;
});
check(live === '2', `a rule firing updates the panel (clicks = ${live})`);

// Set the subspace variable by hand to "yes" with the explicit switch.
const setByHand = await page.evaluate(async () => {
  const c = window.__antiVoid.screen.get().session.client;
  c.setVariable('open', true);
  await new Promise((r) => setTimeout(r, 600));
  return c.state.subspace.variables.open;
});
check(setByHand === true, 'an editor sets a subspace variable by hand');
const toggles = await page.evaluate(() => {
  const f = [...document.querySelectorAll('.section .field')].find((x) => x.querySelector('span')?.textContent === 'open');
  return { segmented: !!f?.querySelector('.segmented'), switch: !!f?.querySelector('.toggle, input[type=checkbox]') };
});
check(toggles.segmented && toggles.switch, 'a yes/no variable shows its type and a switch');

// Coordinates to thousandths: type 1.234 into X.
await openSection('Положение');
await page.evaluate(() => {
  const f = [...document.querySelectorAll('label.field')].find((l) => l.querySelector('span')?.textContent.trim() === 'X');
  const input = f.querySelector('input');
  input.focus();
  input.select();
});
await page.keyboard.type('1.234');
await page.keyboard.press('Enter');
await sleep(900);
const x = await page.evaluate((id) => window.__antiVoid.screen.get().session.client.state.getObject(id).position.x, ids.talker);
check(x === 1.234, `X keeps thousandths (${x})`);

// ── camera ──
log('== editor camera');
const focus = () => page.evaluate(() => ({ x: window.__antiVoid.game.cameraCtl.focus.x, z: window.__antiVoid.game.cameraCtl.focus.z }));
const canvas = await page.$('canvas');
const box = await canvas.boundingBox();
const drag = async (button, dx, dy, shift = false) => {
  const sx = box.x + box.width * 0.35;
  const sy = box.y + box.height * 0.5;
  await page.mouse.move(sx, sy);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.down({ button });
  for (let i = 1; i <= 10; i++) await page.mouse.move(sx + (dx * i) / 10, sy + (dy * i) / 10);
  await page.mouse.up({ button });
  if (shift) await page.keyboard.up('Shift');
  await sleep(900);
};
const f0 = await focus();
await drag('right', 220, 0);
const f1 = await focus();
log('   focus', JSON.stringify(f0), '→', JSON.stringify(f1));
check(Math.hypot(f1.x - f0.x, f1.z - f0.z) > 0.5, 'a right-button drag slides the camera');
await page.keyboard.down('KeyW');
await sleep(600);
await page.keyboard.up('KeyW');
await sleep(600);
const f2 = await focus();
check(Math.hypot(f2.x - f1.x, f2.z - f1.z) > 0.3, 'W slides it too');
await shot('05-camera-moved');
await clickText('Заморозить камеру');
await sleep(1500);
const f2s = await focus();
const locked = await page.evaluate(() => window.__antiVoid.game.stores.cameraLocked.get());
const yaw0 = await page.evaluate(() => window.__antiVoid.game.cameraCtl.viewYaw);
await drag('right', 220, 0);
await drag('left', 200, 0);
await page.evaluate((id) => window.__antiVoid.game.select(id), ids.box);
await sleep(900);
const f3 = await focus();
const yaw1 = await page.evaluate(() => window.__antiVoid.game.cameraCtl.viewYaw);
log('   locked', locked, 'focus', JSON.stringify(f2s), '→', JSON.stringify(f3), 'yaw', yaw0, '→', yaw1);
check(locked && Math.hypot(f3.x - f2s.x, f3.z - f2s.z) < 0.02 && Math.abs(yaw1 - yaw0) < 1e-3, 'locked: no pan, no orbit, no glide to the selection');
await shot('06-camera-locked');
await clickText('Готово');
await sleep(800);
check(!(await page.evaluate(() => window.__antiVoid.game.stores.cameraLocked.get())), 'leaving the editor lets the camera go');
// Outside the editor the right button still turns the view as before.
const yaw2 = await page.evaluate(() => window.__antiVoid.game.cameraCtl.viewYaw);
await drag('right', 200, 0);
const yaw3 = await page.evaluate(() => window.__antiVoid.game.cameraCtl.viewYaw);
check(Math.abs(yaw3 - yaw2) > 0.1, 'outside the editor a right drag still orbits');

if (errors.length) log('page errors:', errors.slice(0, 5));
check(errors.length === 0, 'no page errors');
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);
