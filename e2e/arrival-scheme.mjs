// A Blinkie's own arrival point in another subspace: the editor draws that room light (shaded walls
// and floor, objects as outlines), the point as a ring, and a click or a drag on its floor moves the
// point. No picture of that room is fetched for it. Screenshots for the author.
// Real server, two players: the host's room has textures, the builder's browser has never been there.
//   PORT=8163 DATA_DIR=<empty dir> node dist-server/server.mjs
//   DEV_API=http://127.0.0.1:8163 npx vite --host 127.0.0.1 --port 5214
//   BASE=http://127.0.0.1:5214/ node e2e/arrival-scheme.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5214/';
const OUT = 'e2e/out/arrival-scheme';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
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

async function newPage(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1366, height: 800 });
  page.setDefaultNavigationTimeout(300000);
  page.on('pageerror', (e) => log(`[${name}] PAGEERROR`, e.message));
  page.on('console', (m) => m.type() === 'error' && log(`[${name}] console`, m.text()));
  return page;
}

const waitScreen = (page, n, timeout = 240000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, n);
const waitText = (page, text, timeout = 20000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);

async function clickText(page, text, selector = 'button') {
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

async function typeInto(page, labelText, value) {
  await page.evaluate((l) => {
    const label = [...document.querySelectorAll('label.field')].find((e) => e.querySelector('span')?.textContent.trim() === l);
    const el = label.querySelector('input, textarea');
    el.focus();
    el.select?.();
  }, labelText);
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type(value);
  await page.keyboard.press('Tab');
  await sleep(200);
}

async function signUp(page, username, matia) {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass-77'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
}

const sfx = Math.random().toString(36).slice(2, 6);
const TARGET = `cafe_${sfx}`;

log('== the host furnishes a public room with pictures');
const host = await newPage('host');
await signUp(host, `host_${sfx}`, 'Хозяйка');
await host.evaluate((h) => window.__antiVoid.createSubspace('Кафе', h, null), TARGET);
await waitScreen(host, 'game', 40000);
await sleep(1500);
await host.evaluate(async () => {
  const a = window.__antiVoid;
  const m = await import('/src/model/subspace.ts');
  const client = a.screen.get().session.client;
  const picture = async (colour) => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = colour;
    g.fillRect(0, 0, 64, 64);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await a.persistence.assets.importFile(new File([blob], `${colour}.png`, { type: 'image/png' }), 'p.png', 'image')).id;
  };
  const tex = await picture('#c98');
  const s = client.state.subspace.surfaces;
  client.setSurfaces({ ...s, floor: { ...s.floor, texture: tex }, walls: { ...s.walls, texture: await picture('#9ac') } });
  const sprite = (id) => ({ assetId: id, frameWidth: 64, frameHeight: 64, frameCount: 1, fps: 1, pixelArt: false });
  const put = async (o, colour) => client.createObject({ ...o, sprite: sprite(await picture(colour)) });
  await put({ ...m.createSpatialObject('Стойка', -2, -2.5), billboard: 'none', size: { w: 3, h: 1.2 } }, '#a55');
  await put({ ...m.createSpatialObject('Стол', 2, 0.5), billboard: 'none', rotation: 30, size: { w: 1.4, h: 0.8 } }, '#5a5');
  await put({ ...m.createSpatialObject('Фикус', 3.4, -3), size: { w: 0.9, h: 2 } }, '#3a3');
  await put(m.createWallObject('Вывеска', 'north', 1.5, 2.6), '#55a');
  await put({ ...m.createWallObject('Ковёр', 'floor', -1, 1.5), size: { w: 2.4, h: 1.6 } }, '#a5a');
  client.updateSettings({ access: 'public', openWhenAway: true });
  await new Promise((r) => setTimeout(r, 1200));
});
// SHAPE=1: the host's room drawn from cells (the usual 2×2, a column of two more cells east and one south):
// the drawing shows that floor plan.
if (process.env.SHAPE === '1') {
  await host.evaluate(async () => {
    const m = await import('/src/model/roomShape.ts');
    const client = window.__antiVoid.screen.get().session.client;
    let cells = [...m.DEFAULT_CELLS];
    for (const [c, r] of [[7, 5], [7, 6], [5, 7]]) cells = m.withCell(cells, c, r, true);
    client.reshapeRoom(m.roomFromCells(cells, 4.5));
    await new Promise((r) => setTimeout(r, 1200));
  });
}
await host.screenshot({ path: `${OUT}/00-target-room.png` });

log('== the builder makes a Blinkie to it in his own room');
const builder = await newPage('builder');
await signUp(builder, `builder_${sfx}`, 'Строитель');
// The background preload («Включить предзагрузку») fetches a Blinkie's target room ahead on its own;
// off here, so what is counted is the drawing's own traffic.
await builder.evaluate(async () => (await import('/src/app/preloadEnabled.ts')).setPreloadEnabled(false));
await builder.evaluate((h) => window.__antiVoid.createSubspace('Мастерская', h, null), `shop_${sfx}`);
await waitScreen(builder, 'game', 40000);
await sleep(1500);

const requests = [];
builder.on('request', (r) => requests.push(r.url()));

await clickText(builder, 'Редактор');
await builder.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Новый объект'))?.click());
await sleep(300);
await clickText(builder, 'Блинк', '.profile-card');
await waitText(builder, 'Куда ведёт');
await typeInto(builder, 'Куда ведёт', `@${TARGET}`);
await clickText(builder, 'Своя точка появления', 'label.toggle');
await typeInto(builder, 'X', '1');
await typeInto(builder, 'Z', '2');
await builder.waitForFunction(() => document.querySelector('.arrival-scheme svg'), { timeout: 15000 });
await sleep(600);

const panelShot = async (name) => {
  await builder.evaluate(() => document.querySelector('.arrival-scheme')?.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await builder.screenshot({ path: `${OUT}/${name}.png` });
  const el = await builder.$('.arrival-scheme');
  await el.screenshot({ path: `${OUT}/${name}-close.png` });
};
await panelShot('01-editor');

const info = await builder.evaluate(() => {
  const svg = document.querySelector('.arrival-scheme svg');
  const r = svg.getBoundingClientRect();
  return { h: Math.round(r.height), paths: svg.querySelectorAll('path').length, images: svg.querySelectorAll('image').length };
});
check(info.h === 160, `the drawing is 160 px tall (${info.h})`);
check(info.paths >= 4 + 5 + 1, `walls, floor, five objects and the ring are drawn (${info.paths} paths)`);
check(info.images === 0, 'no pictures inside the drawing');

const action = () =>
  builder.evaluate((t) => {
    const objs = window.__antiVoid.screen.get().session.client.state.subspace.objects;
    const o = objs.find((x) => x.rules.some((r) => r.actions.some((a) => a.type === 'goToSubspace' && a.handle.includes(t))));
    return o.rules[0].actions[0];
  }, TARGET);

log('== a click on the drawing\'s floor moves the point');
const box = await builder.evaluate(() => {
  const r = document.querySelector('.arrival-scheme svg').getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
await builder.mouse.click(box.x + box.w * 0.3, box.y + box.h * 0.85);
await sleep(900);
const a1 = await action();
log('   after click', a1.x, a1.z);
check(process.env.SHAPE === "1" || (a1.x < 0 && a1.z > 0), `the point went to the near left of the floor (${a1.x}, ${a1.z})`);
await panelShot('02-click');

log('== and a drag carries it');
await builder.mouse.move(box.x + box.w * 0.3, box.y + box.h * 0.85);
await builder.mouse.down();
for (let i = 1; i <= 8; i++) {
  await builder.mouse.move(box.x + box.w * (0.3 + 0.04 * i), box.y + box.h * (0.85 - 0.03 * i));
  await sleep(40);
}
await builder.mouse.up();
await sleep(900);
const a2 = await action();
log('   after drag', a2.x, a2.z);
check(process.env.SHAPE === "1" || (a2.x > a1.x && a2.z < a1.z), `the point moved right and deeper (${a2.x}, ${a2.z})`);
const fields = await builder.evaluate(() =>
  [...document.querySelectorAll('label.field')].filter((l) => ['X', 'Z'].includes(l.querySelector('span')?.textContent.trim())).map((l) => Number(l.querySelector('input').value)),
);
check(fields[0] === a2.x && fields[1] === a2.z, `the X and Z fields follow (${fields.join(', ')})`);
await panelShot('03-drag');

log('== arrows move it, the room shows no marker for the other room');
await builder.evaluate(() => document.querySelector('.arrival-scheme svg').focus());
await builder.keyboard.press('ArrowLeft');
await sleep(700);
const a3 = await action();
check(Math.abs(a3.x - (a2.x - 0.25)) < 1e-6 && a3.z === a2.z, `ArrowLeft moved X by -0.25 (${a2.x} -> ${a3.x})`);
const markers = await builder.evaluate(() => document.body.innerText.includes('Прибытие в @') ? 1 : 0);
check(markers === 0, `no «Прибытие в @…» marker label in the builder's room (${markers})`);
await panelShot('04-keys');

const schemeCalls = requests.filter((u) => u.includes('/api/subspaces/scheme'));
const assetCalls = requests.filter((u) => u.includes('/api/assets/'));
check(schemeCalls.length >= 1, `the scheme was asked for (${schemeCalls.length})`);
check(assetCalls.length === 0, `no picture was fetched while the editor was open (${assetCalls.length}: ${assetCalls.slice(0, 3).join(' ')})`);

log('== a closed room: a short line instead of the drawing');
await host.evaluate(() => window.__antiVoid.screen.get().session.client.updateSettings({ access: 'private' }));
await sleep(1200);
// The drawing keeps its answer for 30 s, so the server is asked directly.
const closed = await builder.evaluate(async (h) => await window.__antiVoid.roomScheme(h), TARGET);
check(closed === 'closed', `the server answers 'closed' for a private room (${JSON.stringify(closed).slice(0, 40)})`);

log('== a Blinkie to the same room shows no drawing');
await typeInto(builder, 'Куда ведёт', `@shop_${sfx}`);
await sleep(900);
check(!(await builder.$('.arrival-scheme')), 'no drawing for the room itself');

await browser.close();
log(failures ? `FAILED: ${failures}` : 'ALL OK');
process.exit(failures ? 1 : 0);
