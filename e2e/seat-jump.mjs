// Jumping while seated: a jump gets the Матия up off the seat (the sit loop ends, she does not hang
// in the pose in the air), and everybody in the room sees it. Real Firefox, two browser contexts
// (= two people), a server with a fresh DATA_DIR:
//   vite build --outDir <dist> && esbuild server/index.ts … --outfile <server.mjs>
//   PORT=8097 DATA_DIR=<empty dir> STATIC_DIR=<dist> node <server.mjs>
//   BASE=http://127.0.0.1:8097/ node e2e/seat-jump.mjs        HEADED=1 to watch, GIF=1 to film
// Exit code 1 when she still sits in the air (the bug).
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8097/';
const OUT = process.env.OUT ?? 'e2e/out/seat-jump';
mkdirSync(OUT, { recursive: true });
const url = () => `${BASE}?e2e=1`;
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
});

async function newPage(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 900, height: 640 });
  page.setDefaultNavigationTimeout(240000);
  page.on('pageerror', (e) => log(`[${name}] PAGEERROR`, e.message));
  return page;
}
const waitScreen = (page, name, timeout = 240000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);

async function signUp(page, username, matia) {
  await page.goto(url());
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
}

/** Films `page` while `fn` runs (GIF=1): frames + times, turned into a GIF by frames2gif.py. */
const film = async (page, name, fn) => {
  if (process.env.GIF !== '1') return fn();
  const dir = `${OUT}/frames/${name}`;
  mkdirSync(dir, { recursive: true });
  const times = [];
  let on = true;
  const loop = (async () => {
    while (on) {
      const t = Date.now();
      await page.screenshot({ path: `${dir}/${String(times.length).padStart(4, '0')}.png` });
      times.push(t);
    }
  })();
  await fn();
  on = false;
  await loop;
  writeFileSync(`${dir}/times.json`, JSON.stringify(times));
  log('filmed', name, times.length, 'frames');
};

const sfx = Math.random().toString(36).slice(2, 5);
const owner = await newPage('owner');
await signUp(owner, `sit_${sfx}`, 'Сидящая');
const guest = await newPage('guest');
await signUp(guest, `see_${sfx}`, 'Зритель');

await owner.evaluate(() => window.__antiVoid.createSubspace('Стул', `chair${Math.random().toString(36).slice(2, 6)}`, null));
await waitScreen(owner, 'game');
await sleep(1500);
const handle = await owner.evaluate(() => window.__antiVoid.screen.get().session.client.room.get().handle);

// A stool to sit on: E at it sits her down on the floor point beside it.
await owner.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const stool = m.createSpatialObject('Стул', 0, 1);
  stool.id = 'o_chair';
  stool.collision = { ...stool.collision, enabled: false };
  stool.rules = [
    {
      id: 'sit',
      name: 'Сесть',
      enabled: true,
      trigger: { type: 'interact' },
      conditions: [],
      actions: [{ type: 'sitOn', pose: 'sit', facing: 0, atPoint: true, relative: true, x: 0, y: 0, z: 0.4, layer: 'over' }],
      cooldown: 1,
    },
  ];
  client.createObject(stool);
  await new Promise((r) => setTimeout(r, 900));
});

await guest.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
await waitScreen(guest, 'game');
await sleep(1500);
await owner.bringToFront();
await owner.evaluate(() => window.__antiVoid.game.teleport(0, 1.8));
await sleep(500);
await guest.evaluate(() => window.__antiVoid.game.teleport(1.6, 2.2));
await owner.bringToFront();
await owner.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());

/** What the owner shows right now on her own screen, and on the guest's. */
const mine = () => owner.evaluate(() => ({ emote: window.__antiVoid.game.avatar.emote, y: +window.__antiVoid.game.player.y.toFixed(2), seat: !!window.__antiVoid.game.player.seat, motion: window.__antiVoid.game.player.motion }));
const theirs = () =>
  guest.evaluate(() => {
    for (const a of window.__antiVoid.game.remotes.avatars.values()) if (a.character.name === 'Сидящая') return { emote: a.renderer.emote };
    return null;
  });

await owner.keyboard.down('KeyE');
await sleep(100);
await owner.keyboard.up('KeyE');
await sleep(2200);
let m = await mine();
log('sitting', JSON.stringify(m));
check(m.emote !== null, 'she sits (a loop plays)');
await guest.bringToFront();
await sleep(1200);
check((await theirs())?.emote === m.emote, `the guest sees the same sit (${JSON.stringify(await theirs())})`);
await owner.bringToFront();
await owner.screenshot({ path: `${OUT}/1-sitting.png` });

// Jump in place, then follow her for a second and a half on both screens.
const samples = [];
await film(owner, 'seat-jump', async () => {
  await owner.keyboard.press(' ');
  const t0 = Date.now();
  while (Date.now() - t0 < 1600) {
    samples.push({ t: Date.now() - t0, ...(await mine()) });
    await sleep(60);
  }
});
log('samples', JSON.stringify(samples.filter((_, i) => i % 3 === 0)));
const air = samples.filter((s) => s.motion === 'jump');
check(air.length > 0, 'she did jump');
const hung = air.slice(1).filter((s) => s.emote !== null);
check(hung.length === 0, `the sit loop is gone in the air (still sitting in ${hung.length} of ${air.length} airborne samples)`);
await sleep(600);
m = await mine();
check(m.emote === null && !m.seat, `on her feet after the jump (${JSON.stringify(m)})`);
await guest.bringToFront();
await sleep(1200);
const t = await theirs();
check(t?.emote === null, `the guest sees her standing too (${JSON.stringify(t)})`);

await browser.close();
if (failures) {
  log(`FAIL: ${failures} check(s)`);
  process.exit(1);
}
log('OK');
