// The New Year колпак, step 3: the first gift caught in a subspace gives it. On a local server whose
// season clock is on 31.12 and where every subspace holds a waiting gift:
//   PORT=8144 DATA_DIR=<dir> SEASON_SHIFT=2026-12-31T12:00 GIFT_ROOM_CHANCE=1 node dist-server/server.mjs
//   DEV_API=http://localhost:8144 npx vite --port 5202 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5202/ API=http://localhost:8144/api node e2e/kolpak-award.mjs
// Checks: only gift 1 waits; caught, it opens and the колпак leaps out into the scene «Колпак» /
// «колпак... колпак... колпак...»; a click flies it onto the Матия's head and she wears it (her own
// file and the room). Films e2e/out/kolpak-award/frames/<name>/ (python e2e/frames2gif.py e2e/out/kolpak-award).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5202/';
const API = process.env.API ?? 'http://localhost:8144/api';
const OUT = 'e2e/out/kolpak-award';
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

const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 720 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const gift = () =>
  page.evaluate(() => {
    const game = window.__antiVoid.game;
    const g = game?.giftView;
    if (!g) return null;
    const v = g.mesh.position.clone();
    v.y += 0.3;
    v.project(game.engine.camera);
    const r = game.engine.canvas.getBoundingClientRect();
    return { id: g.id, x: g.position.x, z: g.position.z, opened: g.opened, sx: r.left + ((v.x + 1) / 2) * r.width, sy: r.top + ((1 - v.y) / 2) * r.height };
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

/** Right by the gift, a click on it (the robot's, in the same moment it looks); until it opens. */
async function catchUntilOpen() {
  for (let i = 0; i < 8; i++) {
    const g = await gift();
    if (!g) return false;
    await page.evaluate((x, z) => window.__antiVoid.game.player.teleportFree(x + 0.7, z), g.x, g.z);
    await sleep(250);
    await page.evaluate(() => {
      const game = window.__antiVoid.game;
      const v = game.giftView.mesh.position.clone();
      v.y += 0.3;
      v.project(game.engine.camera);
      game.click(v.x, v.y);
    });
    await sleep(700);
    if ((await gift())?.opened) return true;
    await sleep(1200);
  }
  return false;
}

const kolpak = () =>
  page.evaluate(() => {
    const a = window.__antiVoid;
    const own = a.character.get()?.parts.kolpak;
    const worn = a.game?.avatar?.data?.parts.kolpak;
    return { own: own && { on: own.enabled, id: own.sprite.assetId?.slice(0, 8) }, worn: worn && { on: worn.enabled, id: worn.sprite.assetId?.slice(0, 8) } };
  });

try {
  await page.goto(`${BASE}?e2e=1&t=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => ['auth', 'home'].includes(window.__antiVoid?.screen.get().name), { timeout: 180000 });
  const r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-1'), `kolaw${Date.now() % 100000}`);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
  const token = await page.evaluate(() => window.__antiVoid.backend.get().token);
  await call('/event/ny2027/home', { method: 'POST', body: JSON.stringify({ gift: 1 }) }, token);
  const st = await call('/event/ny2027', {}, token);
  check(JSON.stringify(st.body.waiting) === '[1]', `only the first gift waits: ${JSON.stringify(st.body.waiting)}`);

  const b64 = readFileSync(process.env.MATIA ?? 'src/content/tutorial/cereteel.subspace').toString('base64');
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await window.__antiVoid.importMatiaFile(new File([bytes], 'm.subspace'), { kind: 'home' });
  }, b64);
  await sleep(800);
  check((await kolpak()).own?.on === false, 'no колпак before the gift');
  const made = await page.evaluate((h) => window.__antiVoid.createSubspace('Колпак', h, null), `kaw_${Date.now() % 100000}`);
  if (made) throw new Error(`createSubspace: ${made}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await page.waitForFunction(() => !!window.__antiVoid.game?.giftView, { timeout: 20000 }).catch(() => undefined);
  check(!!(await gift()), 'the gift came out');
  await sleep(2500);

  let opened = false;
  await film('open', 5, async () => {
    opened = await catchUntilOpen();
    await page.waitForSelector('.baward', { timeout: 6000 }).catch(() => undefined);
    await sleep(2600);
  });
  check(opened, 'caught: it opened');
  const scene = await page.evaluate(() => {
    const b = document.querySelector('.baward');
    return b ? { title: b.querySelector('.baward-title')?.textContent, desc: b.querySelector('.baward-desc')?.textContent, img: !!b.querySelector('img') } : null;
  });
  check(scene?.title === 'Колпак' && scene?.desc === 'колпак... колпак... колпак...', `the scene: ${JSON.stringify(scene)}`);
  await page.screenshot({ path: `${OUT}/scene.png` });

  await film('land', 3.2, async () => {
    await page.mouse.click(200, 600);
    await page.waitForFunction(() => !document.querySelector('.baward'), { timeout: 8000 });
    await sleep(1200);
  });
  const k = await kolpak();
  check(k.own?.on === true && k.worn?.on === true, `she wears it (own file and in the game): ${JSON.stringify(k)}`);
  await page.screenshot({ path: `${OUT}/worn.png` });
} catch (e) {
  failures++;
  log('FAILED', e.stack ?? e);
  await page.screenshot({ path: `${OUT}/fail.png` }).catch(() => undefined);
}
console.log(errors.length ? 'PAGE ERRORS\n' + [...new Set(errors)].slice(0, 10).join('\n') : 'no page errors');
console.log(failures ? `${failures} FAILED` : 'ALL GREEN');
await browser.close();
process.exit(failures ? 1 : 0);
