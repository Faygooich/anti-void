// Admin powers, step 1: chat commands for the modes that live in the tab alone —
// /help, /fly, /noclip, /moon, /tp and Alt+click. The Pages edition has no accounts, so the
// test makes this Матия the admin's by hand (the server-side powers come in later steps).
//   npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/admin.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/admin';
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

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Админ' }, { kind: 'home' });
  await a.createSubspace('Админка', `adm${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const body = () =>
  page.evaluate(() => {
    const p = window.__antiVoid.game.player;
    const room = window.__antiVoid.game.session.client.state.subspace.room;
    return { x: p.x, y: p.y, z: p.z, w: room.width, d: room.depth, h: room.height, modes: window.__antiVoid.game.stores.adminModes.get() };
  });
const chatLines = () => page.evaluate(() => [...document.querySelectorAll('.chat-line')].map((e) => e.textContent));
const say = async (text) => {
  await page.keyboard.press('Slash');
  await page.waitForSelector('.chat-input');
  await page.type('.chat-input', text);
  await page.keyboard.press('Enter');
  await sleep(200);
};
const hold = async (key, ms) => {
  await page.keyboard.down(key);
  await sleep(ms);
  await page.keyboard.up(key);
};

// ── not the admin: "/fly" is just chat ──
await say('/fly');
check((await body()).modes.length === 0, 'without admin rights /fly switches nothing');
check((await chatLines()).some((l) => l.includes('/fly')), '…and goes out as an ordinary message');

await page.evaluate(() => window.__antiVoid.game.setAdmin(true));

// ── /help ──
await say('/help');
const help = await chatLines();
check(help.some((l) => l.startsWith('/noclip')) && help.some((l) => l.startsWith('/sayall')), '/help lists the commands');
await say('/kill');
check((await chatLines()).some((l) => l.includes('/kill')), 'an unknown command is named, not sent');
await page.screenshot({ path: `${OUT}/1-help.png` });

// ── /fly ──
await say('/fly');
let b = await body();
check(b.modes.includes('fly'), '/fly is on');
await hold(' ', 900);
await sleep(200);
b = await body();
log('after flying up', b);
check(b.y > 1.5, `Space lifts (${b.y.toFixed(2)} m)`);
await sleep(700);
const hover = (await body()).y;
check(Math.abs(hover - b.y) < 0.3, 'let go, it hangs in the air');
await page.screenshot({ path: `${OUT}/2-fly.png` });
await hold('KeyQ', 1500);
await sleep(300);
b = await body();
check(b.y < 0.05, `Q brings it down (${b.y.toFixed(2)} m)`);
await say('/fly');

// ── /noclip: walk out past the wall ──
await say('/noclip');
check((await body()).modes.includes('noclip'), '/noclip is on');
await page.screenshot({ path: `${OUT}/3-chip.png` });
await hold('KeyW', 4000);
b = await body();
log('after walking with noclip', b);
check(Math.abs(b.z) > b.d / 2 || Math.abs(b.x) > b.w / 2, 'walked out past the room edge');
await page.screenshot({ path: `${OUT}/4-noclip-outside.png` });
await say('/noclip');

// ── /tp and Alt+click: back inside ──
await page.evaluate(() => window.__antiVoid.game.teleport(0, 0));
await sleep(300);
const before = await body();
await page.keyboard.down('AltLeft');
await page.mouse.click(760, 560);
await page.keyboard.up('AltLeft');
await sleep(300);
b = await body();
log('alt+click', before, '→', b);
check(Math.hypot(b.x - before.x, b.z - before.z) > 0.5, 'Alt+click moves the Матия to the floor spot');
await say('/tp');
const mid = await body();
await page.mouse.click(520, 470);
await sleep(300);
b = await body();
check(Math.hypot(b.x - mid.x, b.z - mid.z) > 0.5, 'with /tp a plain click teleports');
await say('/tp');

// ── /moon: a floaty jump ──
const peak = async () => {
  let top = 0;
  await page.keyboard.press(' ');
  for (let i = 0; i < 40; i++) {
    top = Math.max(top, (await body()).y);
    await sleep(50);
  }
  return top;
};
await sleep(500);
const normal = await peak();
await say('/moon');
await sleep(300);
const moon = await peak();
log('jump peaks', { normal, moon });
check(moon > normal * 2, `the Moon jump goes much higher (${normal.toFixed(2)} → ${moon.toFixed(2)} m)`);
await say('/moon');
check((await body()).modes.length === 0, 'all modes off again, the chip is gone');

check(errors.length === 0, `no page errors (${errors.join(' | ')})`);
await browser.close();
log(failures ? `${failures} failed` : 'all good');
process.exit(failures ? 1 : 0);
