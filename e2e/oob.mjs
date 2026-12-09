// Step 1 of Lowerspace: out of the room's walls the picture darkens and loses its colour and the room's
// music fades, however the room's own light is set. Real server, real game; the Матия is put at
// distances from the wall and the screen and the numbers are read there.
// Needs a server with a fresh DATA_DIR and the game on its own origin (the server edition: the Pages
// edition has no void effects on purpose):
//   PORT=8150 DATA_DIR=<empty dir> node <server bundle>      and      DEV_API=http://127.0.0.1:8150 npx vite --port 5250
//   BASE=http://127.0.0.1:5250/ node e2e/oob.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5250/';
const OUT = 'e2e/out/oob';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ok', what);
  else {
    failures++;
    log('  FAIL', what);
  }
};

const suffix = Math.random().toString(36).slice(2, 6);
const name = `oob${suffix}`;
const PASSWORD = 'secret-pass-1';
const reg = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password: PASSWORD }) });
if (!reg.ok) throw new Error(`register: ${reg.status}`);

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
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(300000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
const bad = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), name, PASSWORD);
if (bad) throw new Error(`login: ${JSON.stringify(bad)}`);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 40000 });
await page.evaluate(async (n) => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: n }, { kind: 'home' });
  await a.createSubspace('Пустота', `oo${Math.random().toString(36).slice(2, 8)}`, null);
}, name);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 40000 });
await sleep(2500);
// The tutorial offer would sit over the screen.
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await sleep(600);

/** Puts the Матия `d` metres out of the east wall and reads what the void does there. */
async function at(d, tag = "") {
  await page.evaluate((x) => {
    const g = window.__antiVoid.game;
    g.player.teleportFree(x, 0);
  }, 6 + d);
  await sleep(900);
  const r = await page.evaluate(() => {
    const g = window.__antiVoid.game;
    return { darken: g.engine.voidFx.dark, saturation: g.engine.voidFx.saturation, fogClear: g.engine.voidFx.clear, roomLight: g.engine.voidFx.roomLight, duck: g.music.duck, x: g.player.x, hudDark: document.querySelector('[data-dark]')?.getAttribute('data-dark') ?? null };
  });
  await page.screenshot({ path: `${OUT}/d${String(d).padStart(2, "0")}${tag}.png` });
  log(`d=${d} m`, JSON.stringify(r));
  return r;
}

log('inside the room');
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(0, 0));
await sleep(600);
const inside = await at(-6);
check(inside.darken === 0 && inside.saturation === 1 && inside.duck === 1, 'nothing happens inside the room');

const rows = [];
for (const d of [3, 20, 60, 100, 140, 155]) rows.push([d, await at(d)]);
check(rows[0][1].darken === 0, 'a peek three metres out changes nothing');
for (let i = 1; i < rows.length; i++) {
  const [, a] = rows[i - 1];
  const [d, b] = rows[i];
  check(b.darken >= a.darken && b.saturation <= a.saturation && b.duck <= a.duck, `at ${d} m darker, greyer and quieter than before`);
}
check(Math.abs(rows[2][1].darken - 0.525) < 0.02 && Math.abs(rows[2][1].saturation - 0.4) < 0.02 && Math.abs(rows[2][1].duck - 0.4) < 0.02, 'the 60 m point of the scale holds');
check(rows[1][1].darken <= 0.2, 'the dark starts slowly: little at 20 m');
check(rows[3][1].fogClear < rows[1][1].fogClear && rows[5][1].roomLight < 1, 'the fog closes in on her, the far room dims only at the end');
check(rows[5][1].duck === 0 && rows[5][1].saturation === 0, 'far out: silent and grey');

log('back in the room');
const back = await at(-6);
check(back.darken === 0 && back.saturation === 1 && back.duck === 1, 'back inside, everything comes back');

log('a dark room and a bright one, same distance');
await page.evaluate(() => {
  const client = window.__antiVoid.screen.get().session.client;
  client.setAmbience?.({ ...client.state.subspace.ambience, light: { ...client.state.subspace.ambience.light, brightness: 0.25 } });
});
await sleep(1200);
const dim = await at(60, "-dark-room");
check(Math.abs(dim.darken - 0.525) < 0.02, 'the void darkens the same in a room the owner made dark');

check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);
