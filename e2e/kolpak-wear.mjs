// The New Year колпак (model/kolpak.ts), step 2: worn by whom the server gave it. On a local server
// whose season clock is on 31.12:
//   PORT=8144 DATA_DIR=<dir> SEASON_SHIFT=2026-12-31T12:00 GIFT_ROOM_CHANCE=1 node dist-server/server.mjs
//   DEV_API=http://localhost:8144 npx vite --port 5202 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5202/ API=http://localhost:8144/api DB=<dir>/<file>.db node e2e/kolpak-wear.mjs
// A (a drawn Матия) is given the колпак (the first gift marked caught in the database), her Матии get
// it fitted to their heads; B comes into A's subspace and sees it on her; B puts a колпак on his own
// file and sends it: the room takes it off him. Shots in e2e/out/kolpak-wear/.
import { mkdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5202/';
const API = process.env.API ?? 'http://localhost:8144/api';
const DB = process.env.DB;
const OUT = 'e2e/out/kolpak-wear';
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
const errors = [];
const open = async () => {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1100, height: 720 });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${BASE}?e2e=1&t=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => ['auth', 'home'].includes(window.__antiVoid?.screen.get().name), { timeout: 180000 });
  return page;
};
const register = async (page, name) => {
  const r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-1'), name);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
  return page.evaluate(() => ({ token: window.__antiVoid.backend.get().token, id: window.__antiVoid.backend.get().account?.id }));
};
const useMatia = async (page, path) => {
  const b64 = readFileSync(path).toString('base64');
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await window.__antiVoid.importMatiaFile(new File([bytes], 'm.subspace'), { kind: 'home' });
  }, b64);
  await sleep(800);
};
/** A Матия's колпак as a page holds it: the own one, or another player's (by @nick). */
const kolpakOf = (page, nick) =>
  page.evaluate((nick) => {
    const a = window.__antiVoid;
    if (!nick) return a.character.get()?.parts.kolpak ?? null;
    const r = a.game?.remotes;
    for (const p of r?.avatars?.values?.() ?? []) if (p.info?.username === nick.toLowerCase()) return p.renderer?.data?.parts.kolpak ?? null;
    return 'not found';
  }, nick);

try {
  const sfx = Date.now() % 100000;
  const A = await open();
  const a = await register(A, `kolA${sfx}`);
  await useMatia(A, process.env.MATIA_A ?? 'e2e/out/matia.subspace');
  check((await kolpakOf(A))?.enabled === false, 'before the gift: no колпак');

  // The first gift caught in a subspace (as the room does it), straight into the database.
  await call('/event/ny2027/home', { method: 'POST', body: JSON.stringify({ gift: 1 }) }, a.token);
  if (!DB) throw new Error('DB= the server database file');
  const db = new DatabaseSync(DB);
  db.prepare('UPDATE event_ny2027 SET room = room | 1 WHERE user_id = ?').run(a.id);
  db.close();
  const me = await call('/me', {}, a.token);
  check(me.body.kolpak === true || me.body.user?.kolpak === true, `/api/me says she wears it: ${JSON.stringify(me.body).slice(0, 120)}`);
  await A.evaluate(() => window.__antiVoid.wearKolpak());
  const k = await kolpakOf(A);
  check(k?.enabled === true && k.sprite.assetId?.length === 64, `fitted on her Матия: scale ${k?.scale?.toFixed(3)}, offset ${JSON.stringify(k?.offset)}`);
  await sleep(2500);
  await A.screenshot({ path: `${OUT}/a-home.png` });

  const handle = `kolp_${sfx}`;
  const made = await A.evaluate((h) => window.__antiVoid.createSubspace('Колпак', h, null), handle);
  if (made) throw new Error(`createSubspace: ${made}`);
  await A.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(2500);
  const room = await A.evaluate(() => window.__antiVoid.screen.get().session.client.room.get().handle);

  const B = await open();
  await register(B, `kolB${sfx}`);
  await useMatia(B, process.env.MATIA_B ?? 'src/content/tutorial/cereteel.subspace');
  await B.bringToFront();
  await B.evaluate((h) => window.__antiVoid.requestEnter(h, null), room);
  await B.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(4000);
  // B stands right of A, both in view.
  await A.bringToFront();
  await A.evaluate(() => window.__antiVoid.game.teleport(-0.7, 1.2));
  await sleep(500);
  await B.bringToFront();
  await B.evaluate(() => window.__antiVoid.game.teleport(0.7, 1.2));
  await sleep(3000);
  const seen = await kolpakOf(B, `kolA${sfx}`);
  check(seen && seen !== 'not found' && seen.enabled === true, `B sees A in the колпак: ${JSON.stringify(seen && seen.enabled)}`);
  await B.screenshot({ path: `${OUT}/b-sees-a.png` });

  // B puts a колпак on his own file (as a forged file would) and sends it: the room takes it off.
  await B.evaluate(() => {
    const a = window.__antiVoid;
    const c = structuredClone(a.game.character);
    const k = a.character.get();
    c.parts.kolpak = { ...c.parts.kolpak, enabled: true, scale: 1, sprite: { ...c.parts.kolpak.sprite, assetId: 'e'.repeat(64), frameWidth: 396, frameHeight: 188 } };
    a.game.session.client.updateCharacter(c);
    return !!k;
  });
  await sleep(2500);
  const forged = await kolpakOf(A, `kolB${sfx}`);
  check(forged && forged !== 'not found' && forged.enabled === false && forged.sprite.assetId === null, `A does not see a колпак on B: ${JSON.stringify(forged && { on: forged.enabled, id: forged.sprite.assetId })}`);
  await A.bringToFront();
  await sleep(1500);
  await A.screenshot({ path: `${OUT}/a-sees-b.png` });
} catch (e) {
  failures++;
  for (const [i, p] of (await browser.pages()).entries()) await p.screenshot({ path: `${OUT}/fail-${i}.png` }).catch(() => undefined);
  log('FAILED', e.stack ?? e);
}
console.log(errors.length ? 'PAGE ERRORS\n' + [...new Set(errors)].slice(0, 10).join('\n') : 'no page errors');
console.log(failures ? `${failures} FAILED` : 'ALL GREEN');
await browser.close();
process.exit(failures ? 1 : 0);
