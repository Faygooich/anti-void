// New Year 2027, step 11: the gift in a subspace. On a fresh local server whose season clock is on
// 31.12 and where every subspace holds a waiting gift:
//   PORT=8143 DATA_DIR=<dir> SEASON_SHIFT=2026-12-31T12:00 GIFT_ROOM_CHANCE=1 node dist-server/server.mjs
//   DEV_API=http://localhost:8143 npx vite --port 5201 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5201/ API=http://localhost:8143/api HEADED=1 node e2e/ny-room-gift.mjs
// Checks: the three gifts caught at home; entering a subspace, a gift comes out away from the Матия;
// coming near, it runs; a click from afar is not believed; near, it opens (1 of 3), then in two more
// visits 2 of 3 and the third with the badge «2027»: its scene starts from the box, a click hangs it
// on the profile, the next click opens «Групповое Фото». Films e2e/out/ny-room-gift/frames/<name>/.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5201/';
const API = process.env.API ?? 'http://localhost:8143/api';
const OUT = 'e2e/out/ny-room-gift';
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
  const name = `roomgift${Date.now() % 100000}`;
  const r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-1'), name);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  const token = await page.evaluate(() => window.__antiVoid.backend.get().token);
  await call('/event/ny2027/reset', { method: 'POST', body: '{}' }, token);
  for (const g of [1, 2, 3]) await call('/event/ny2027/home', { method: 'POST', body: JSON.stringify({ gift: g }) }, token);
  const st = await call('/event/ny2027', {}, token);
  check(st.body.waiting?.length === 3, `three gifts wait in subspaces: ${JSON.stringify(st.body)}`);

  const handle = `nygift_${Date.now() % 100000}`;
  await page.evaluate(async (h) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Ловец' }, { kind: 'home' });
    await a.createSubspace('Подарки', h, null);
  }, handle);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await page.waitForFunction(() => !!window.__antiVoid.game?.giftView, { timeout: 20000 }).catch(() => undefined);
  let g = await gift();
  check(!!g, 'a gift came out in the subspace');
  if (!g) throw new Error('no gift');
  check(Math.hypot(g.x - g.me.x, g.z - g.me.z) >= 2.5, `away from the Матия: ${Math.hypot(g.x - g.me.x, g.z - g.me.z).toFixed(2)} m`);
  await sleep(2600);
  await page.screenshot({ path: `${OUT}/room-gift.png` });

  // Coming near: it notices and runs.
  await film('chase', 5, async () => {
    const a = await gift();
    await page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x + 1.6, z + 0.4), a.x, a.z);
    await sleep(4500);
  });
  const b = await gift();
  check(Math.hypot(b.x - g.x, b.z - g.z) > 0.8, `it ran: ${Math.hypot(b.x - g.x, b.z - g.z).toFixed(2)} m`);

  // From afar a click does nothing.
  await page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x + 4, z), b.x, b.z);
  await sleep(1500);
  g = await gift();
  await page.mouse.click(g.sx, g.sy);
  await sleep(800);
  check(!(await gift()).opened, 'a click from afar is not believed');

  // Near: it opens (no counter over it), then vanishes and leaves the room (the author, 2026-11-25).
  let opened = false;
  await film('open', 6, async () => {
    opened = await catchUntilOpen();
    await sleep(5500);
  });
  check(opened, 'caught near: gift 1 opened');
  check(!(await gift()), 'opened gift 1 vanished from the room');
  await page.screenshot({ path: `${OUT}/open-1.png` });
  let s = await call('/event/ny2027', {}, token);
  check(s.body.roomCaught === 1, `server: 1 of 3 (${JSON.stringify(s.body)})`);

  await enter(handle);
  opened = await catchUntilOpen();
  await sleep(5500);
  s = await call('/event/ny2027', {}, token);
  check(opened && s.body.roomCaught === 2, `second gift opened: ${s.body.roomCaught}`);
  check(!(await gift()), 'opened gift 2 vanished from the room');
  await page.screenshot({ path: `${OUT}/open-2.png` });

  // The third: the badge flies out of the box into the award scene.
  await enter(handle);
  await film('finale', 7, async () => {
    await catchUntilOpen();
    await sleep(5500);
  });
  check(!!(await page.$('.baward')), 'the award scene is up');
  await page.screenshot({ path: `${OUT}/award.png` });
  await sleep(1500);
  await page.click('.baward');
  await sleep(3000);
  // The badge hung on the plate: «Групповое Фото» opens by itself, no click.
  for (let i = 0; i < 20 && !(await page.$('.photo-window')); i++) await sleep(500);
  check(!!(await page.$('.photo-window')), '«Групповое Фото» opened by itself after the badge');
  check(!(await gift()), 'gift 3 vanished from the room');
  await page.screenshot({ path: `${OUT}/photo.png` });
  const badges = await call(`/profile/${name}`, {}, token).catch(() => null);
  log('  profile badges:', JSON.stringify(badges?.body?.badges?.map?.((x) => x.id) ?? badges?.status));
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
