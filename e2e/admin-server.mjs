// Admin powers that go through the server: /size (and, step by step, /hide, /say, /goto, /pull),
// seen by a second person in a separate browser context. Needs a server with a fresh DATA_DIR
// (so @faygooich can be registered and is admin by default):
//   npm run build && PORT=8123 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8123/ node e2e/admin-server.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8123/';
const OUT = 'e2e/out/admin';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A browser per person: a background tab stops drawing, and with it sending its moves.
const browsers = [];
const launch = async () => {
  const b = await puppeteer.launch({
    browser: 'firefox',
    executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
    headless: process.env.HEADED !== '1',
    protocol: 'webDriverBiDi',
    args: ['-remote-allow-system-access'],
  });
  browsers.push(b);
  return b;
};

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};
const errors = [];

async function newPage(name) {
  const page = await (await launch()).newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  return page;
}

const waitScreen = (page, name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);

async function signUp(page, username, matia) {
  await page.goto(`${BASE}?e2e=1`);
  await waitScreen(page, 'auth', 60000);
  // Run again on the same server: @faygooich is already there, so log in instead.
  let r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  if (r?.error === 'auth_usernameTaken') r = await page.evaluate((u) => window.__antiVoid.authenticate('login', u, 'secret-pass'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
}

const say = async (page, text) => {
  await page.keyboard.press('Slash');
  await page.waitForSelector('.chat-input');
  await page.type('.chat-input', text);
  await page.keyboard.press('Enter');
  await sleep(300);
};
const chatLines = (page) => page.evaluate(() => [...document.querySelectorAll('.chat-line')].map((e) => e.textContent));

const sfx = Math.random().toString(36).slice(2, 5);
const admin = await newPage('admin');
await signUp(admin, 'faygooich', 'Админ');
const guest = await newPage('guest');
await signUp(guest, `guest_${sfx}`, 'Гостья');

await admin.evaluate((h) => window.__antiVoid.createSubspace('Админка', h, null), `adm_${sfx}`);
await waitScreen(admin, 'game', 40000);
const handle = await admin.evaluate(() => window.__antiVoid.screen.get().session.client.room.get().handle);
await guest.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
await waitScreen(guest, 'game', 40000);
await sleep(2000);
log('both in', handle);

// ── /size ──
const adminId = await admin.evaluate(() => window.__antiVoid.game.session.client.selfId);
const seenScale = () => guest.evaluate((id) => window.__antiVoid.game.remotes.avatars.get(id)?.renderer.root.scale.x ?? null, adminId);
check((await seenScale()) === 1, 'the guest sees the admin at the usual size');
await say(admin, '/size 3');
await sleep(800);
check((await admin.evaluate(() => window.__antiVoid.game.avatar.root.scale.x)) === 3, 'the admin sees their own Матия ×3');
check((await seenScale()) === 3, 'the guest sees it ×3 too');
check((await chatLines(admin)).some((l) => l.includes('×3')), 'a note says the size');
await guest.screenshot({ path: `${OUT}/5-size-guest.png` });
await say(admin, '/size 0.4');
await sleep(800);
check(Math.abs((await seenScale()) - 0.4) < 1e-6, 'and tiny ×0.4');
await guest.screenshot({ path: `${OUT}/6-size-tiny-guest.png` });
await say(admin, '/size');
await sleep(800);
check((await seenScale()) === 1, '/size alone brings it back');

// A guest can't: "/size 3" is only chat for them.
await say(guest, '/size 3');
await sleep(500);
const guestId = await guest.evaluate(() => window.__antiVoid.game.session.client.selfId);
check((await admin.evaluate((id) => window.__antiVoid.game.remotes.avatars.get(id)?.renderer.root.scale.x, guestId)) === 1, "a guest's /size changes nothing");

// ── /hide ──
const guestSees = () => guest.evaluate((id) => window.__antiVoid.game.remotes.avatars.has(id), adminId);
const guestList = () => guest.evaluate(() => window.__antiVoid.game.stores.players.get().length);
check((await guestSees()) && (await guestList()) === 2, 'before /hide the guest sees the admin, two in the list');
await say(admin, '/hide');
await sleep(800);
check(!(await guestSees()), 'after /hide the guest no longer sees the admin');
check((await guestList()) === 1, '…and the list is just the guest');
check((await admin.evaluate(() => window.__antiVoid.game.session.client.hidden.get())) === true, 'the admin is told they are invisible');
check((await chatLines(admin)).some((l) => l.startsWith('Невидимка')), 'a note says so');
await admin.keyboard.down('KeyD');
await sleep(700);
await admin.keyboard.up('KeyD');
await sleep(500);
check(!(await guestSees()), 'walking about, still unseen');
await admin.screenshot({ path: `${OUT}/7-hide-admin.png` });
await guest.screenshot({ path: `${OUT}/8-hide-guest.png` });
// Invisible across a reload too (like through a Blinkie): the guest never gets them.
await admin.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
await sleep(2500);
check(!(await guestSees()), 'coming back in, the admin is still invisible');
await say(admin, '/hide');
await sleep(800);
check(await guestSees(), 'after /hide again the guest sees the admin back');
const at = await admin.evaluate(() => ({ x: window.__antiVoid.game.player.x, z: window.__antiVoid.game.player.z }));
const seenAt = await guest.evaluate((id) => {
  const s = window.__antiVoid.game.remotes.avatars.get(id)?.buffer.latest?.position;
  return s ? { x: s.x, z: s.z } : null;
}, adminId);
check(seenAt && Math.hypot(seenAt.x - at.x, seenAt.z - at.z) < 0.1, '…right where the admin stands');

// ── /say and /sayall ──
const banner = (page) => page.evaluate(() => document.querySelector('.announce')?.textContent ?? null);
await say(admin, '/say Через 5 минут перезапуск сервера');
await sleep(900);
const seen = await banner(guest);
log('guest banner:', seen);
check(seen?.includes('Через 5 минут перезапуск сервера') && seen.includes('@faygooich'), 'the guest sees the /say banner, signed');
check((await chatLines(guest)).some((l) => l.includes('Объявление: Через 5 минут')), '…and it stays in the chat');
await guest.screenshot({ path: `${OUT}/9-say-guest.png` });
await guest.click('.announce');
await sleep(600);
check((await banner(guest)) === null, 'a click puts it away');
// The admin goes to another subspace: /sayall still reaches the guest.
const leave = async (page) => {
  await page.evaluate(() => window.__antiVoid.leaveGame());
  // The worlds list loads on its own: going on before it settles would let it replace the next game.
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'worlds', { timeout: 30000 });
  await sleep(2500);
};
await leave(admin);
await admin.evaluate((h) => window.__antiVoid.createSubspace('Вторая', h, null), `adm2_${sfx}`);
await admin.waitForFunction((h) => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game?.session.client.room.get().handle === h, { timeout: 40000 }, `adm2_${sfx}`);
await sleep(1500);
await say(admin, '/sayall Всем привет из другой комнаты');
await sleep(900);
const far = await banner(guest);
log('guest banner from afar:', far);
check(far?.includes('Всем привет из другой комнаты') && far.includes('для всех'), '/sayall from another subspace reaches the guest');
await guest.screenshot({ path: `${OUT}/10-sayall-guest.png` });
await sleep(16000);
check((await banner(guest)) === null, 'the banner goes away by itself');

// ── /goto and /pull across subspaces ──
const where = (page) =>
  page.evaluate(() => {
    const g = window.__antiVoid.game;
    return { handle: g.session.client.room.get().handle, x: g.player.x, z: g.player.z };
  });
// A room left 20 s ago (the reload above was a kick "elsewhere" for the old link) must not end this game.
check((await admin.evaluate(() => window.__antiVoid.screen.get().name)) === 'game', 'the admin is still in the second subspace');
// The second subspace is shut to everyone: a pull still gets the guest in.
await admin.evaluate(() => window.__antiVoid.game.session.client.updateSettings({ access: 'private' }));
await sleep(500);
await guest.evaluate(() => window.__antiVoid.game.teleport(2, -2));
await sleep(600);
await say(admin, `/goto @guest_${sfx}`);
await admin.waitForFunction((h) => window.__antiVoid.game?.session.client.room.get().handle === h, { timeout: 20000 }, handle).catch(() => {});
await sleep(1500);
let a = await where(admin);
let g = await where(guest);
log('after /goto', a, g);
check(a.handle === handle && Math.hypot(a.x - g.x, a.z - g.z) < 1, "/goto takes the admin into the guest's subspace, right beside them");
await admin.screenshot({ path: `${OUT}/11-goto-admin.png` });
// Back to the shut one, then pull the guest over.
await leave(admin);
await admin.evaluate((h) => window.__antiVoid.requestEnter(h, null), `adm2_${sfx}`);
await waitScreen(admin, 'game', 40000);
await sleep(1500);
await admin.evaluate(() => window.__antiVoid.game.teleport(-3, 3));
await sleep(600);
await say(admin, `/pull @guest_${sfx}`);
await guest.waitForFunction((h) => window.__antiVoid.game?.session.client.room.get().handle === h, { timeout: 20000 }, `adm2_${sfx}`).catch(() => {});
await sleep(1500);
a = await where(admin);
g = await where(guest);
log('after /pull', a, g);
check(g.handle === `adm2_${sfx}` && Math.hypot(a.x - g.x, a.z - g.z) < 1, '/pull brings the guest into the shut subspace, next to the admin');
check((await chatLines(guest)).some((l) => l.includes('позвал вас к себе')), 'the guest is told who called them');
check((await chatLines(admin)).some((l) => l.includes('идёт к вам')), 'the admin is told they are coming');
await guest.screenshot({ path: `${OUT}/12-pull-guest.png` });
await say(admin, '/pull @nobody_here');
check((await chatLines(admin)).some((l) => l.includes('сейчас нигде не играет')), 'someone not playing is named so');

check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
for (const b of browsers) await b.close();
log(failures ? `${failures} failed` : 'all good');
process.exit(failures ? 1 : 0);
