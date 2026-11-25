// New Year 2027: «Хлопушка» out of the second gift. Only gift 2 caught at home, so the subspace's
// gift is the second one; caught there, the popper leaps out of the box into a badge-like scene
// («Хлопушка!!»), and a click sends it into the «Эмоции» button. Same servers as ny-room-gift.mjs:
//   PORT=8143 DATA_DIR=<dir> SEASON_SHIFT=2026-12-31T12:00 GIFT_ROOM_CHANCE=1 npm run server
//   DEV_API=http://localhost:8143 npx vite --port 5201 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5201/ API=http://localhost:8143/api HEADED=1 node e2e/ny-popper-award.mjs
// Films e2e/out/ny-popper-award/frames/<name>/.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5201/';
const API = process.env.API ?? 'http://localhost:8143/api';
const OUT = process.env.OUT ?? 'e2e/out/ny-popper-award';
rmSync(`${OUT}/frames`, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};
const call = async (path, init = {}, token) => {
  const r = await fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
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
await page.setViewport({ width: 1100, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const screen = () => page.evaluate(() => window.__antiVoid?.screen.get().name);

/** The gift as the game shows it: id, where, opened, and its spot on the screen. */
const gift = () =>
  page.evaluate(() => {
    const g = window.__antiVoid.game?.giftView;
    if (!g) return null;
    const game = window.__antiVoid.game;
    const cam = game.engine.camera;
    const v = g.mesh.position.clone();
    v.y += 0.3;
    v.project(cam);
    const r = game.engine.canvas.getBoundingClientRect();
    return { id: g.id, x: g.position.x, z: g.position.z, opened: g.opened, sx: r.left + ((v.x + 1) / 2) * r.width, sy: r.top + ((1 - v.y) / 2) * r.height, me: { x: game.player.x, z: game.player.z } };
  });

async function film(name, secs, act) {
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let done = false;
  let failed = null;
  const acting = (async () => {
    await act().catch((e) => (failed = e));
    done = true;
  })();
  const t0 = Date.now();
  while (Date.now() - t0 < secs * 1000 || !done) {
    await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
    times.push(Date.now() - t0);
    if (Date.now() - t0 > (secs + 15) * 1000) break;
  }
  await acting;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log(`  filmed ${name}: ${times.length} frames`);
  if (failed) throw failed;
}

async function enter(handle) {
  if ((await screen()) === 'game') {
    await page.evaluate(() => window.__antiVoid.leaveGame());
    await page.waitForFunction(() => window.__antiVoid.screen.get().name !== 'game', { timeout: 30000 });
    await sleep(800);
  }
  await page.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await page.waitForFunction(() => !!window.__antiVoid.game?.giftView, { timeout: 20000 }).catch(() => undefined);
  await sleep(2600);
}

/** Puts the Матия right by the gift and clicks it (the room has heard where she is first). */
async function catchIt(real = true) {
  let g = await gift();
  await page.evaluate(() => {
    const game = window.__antiVoid.game;
    const c = game.session.client;
    window.__giftLog = [];
    if (!c.__wrapped) {
      const orig = c.catchGift.bind(c);
      c.catchGift = (id) => (window.__giftLog.push(['catch', id]), orig(id));
      const tease = game.giftView.tease.bind(game.giftView);
      game.giftView.tease = () => (window.__giftLog.push(['tease']), tease());
      c.__wrapped = true;
    }
  });
  await page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x + 0.7, z), g.x, g.z);
  await sleep(250);
  g = await gift();
  const probe = await page.evaluate((sx, sy) => {
    const game = window.__antiVoid.game;
    const r = game.engine.canvas.getBoundingClientRect();
    game.setRay(((sx - r.left) / r.width) * 2 - 1, -(((sy - r.top) / r.height) * 2 - 1));
    const hit = game.raycaster.intersectObject(game.giftView.mesh, false)[0];
    return { pick: game.giftView.pick(game.raycaster), uv: hit?.uv ? [hit.uv.x, hit.uv.y] : null, locked: game.inputLocked, top: document.elementFromPoint(sx, sy)?.tagName };
  }, g.sx, g.sy);
  if (real) await page.mouse.click(g.sx, g.sy);
  else
    await page.evaluate(() => {
      // the robot's click, in the same moment it looks (a running gift is gone in the next)
      const game = window.__antiVoid.game;
      const v = game.giftView.mesh.position.clone();
      v.y += 0.3;
      v.project(game.engine.camera);
      game.click(v.x, v.y);
    });
  await sleep(300);
  log('  probe:', JSON.stringify(probe));
  log('  click:', JSON.stringify(await page.evaluate(() => window.__giftLog)), JSON.stringify(await gift()));
}

/** Tries until it opens (a running gift may be gone from under the click): the chase, by a robot. */
async function catchUntilOpen() {
  for (let i = 0; i < 6; i++) {
    await catchIt(i === 0);
    await sleep(600);
    if ((await gift())?.opened) return true;
    await sleep(1500);
  }
  return false;
}

try {
  await page.goto(`${BASE}?e2e=1&t=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => ['auth', 'home'].includes(window.__antiVoid?.screen.get().name), { timeout: 120000 });
  const name = `popaward${Date.now() % 100000}`;
  const r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-1'), name);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  const token = await page.evaluate(() => window.__antiVoid.backend.get().token);
  await call('/event/ny2027/reset', { method: 'POST', body: '{}' }, token);
  await call('/event/ny2027/home', { method: 'POST', body: JSON.stringify({ gift: 2 }) }, token);

  const handle = `nypop_${Date.now() % 100000}`;
  await page.evaluate(async (h) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Ловец' }, { kind: 'home' });
    await a.createSubspace('Хлопушка', h, null);
  }, handle);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await page.waitForFunction(() => !!window.__antiVoid.game?.giftView, { timeout: 20000 }).catch(() => undefined);
  check(!!(await gift()), 'the second gift came out in the subspace');
  await sleep(2600);

  let opened = false;
  await film('award', 5, async () => {
    opened = await catchUntilOpen();
    await page.waitForSelector('.eaward-stage', { timeout: 8000 }).catch(() => undefined);
    await sleep(3500);
  });
  check(opened, 'caught: gift 2 opened');
  check(!!(await page.$('.eaward-stage img')), 'the popper scene is up');
  check(/Хлопушка!!|Party popper!!/.test(await page.$eval('.baward-title', (e) => e.textContent).catch(() => '')), 'title «Хлопушка!!»');
  check(/С новым годом\?|Happy New Year\?/.test(await page.$eval('.baward-desc', (e) => e.textContent).catch(() => '')), 'subtitle «С новым годом?»');
  await page.screenshot({ path: `${OUT}/award.png` });
  await film('to-button', 2.5, async () => {
    await page.click('.baward');
    await sleep(1800);
  });
  check(!(await page.$('.baward')), 'a click: the scene is gone');
  check(!!(await page.$('[data-emotes-button]')), 'the «Эмоции» button is there to take it');
  await page.screenshot({ path: `${OUT}/after.png` });
  const me = await call('/me', {}, token);
  check(JSON.stringify(me.body).includes('popper'), 'the account has «Хлопушка»');
} catch (e) {
  failures++;
  log('ERROR', e);
} finally {
  const ours = errors.filter((e) => !/favicon|ws:|WebSocket|ResizeObserver/.test(e));
  check(!ours.length, `no page errors${ours.length ? ': ' + ours.slice(0, 4).join(' | ') : ''}`);
  await browser.close();
  log(failures ? `${failures} FAILED` : 'all green');
  process.exitCode = failures ? 1 : 0;
}
