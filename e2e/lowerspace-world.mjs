// Lowerspace's world (steps 4 and 6 and what the author added on the way): only the chat over the world,
// the 10 s of lag at 160 m, the sky and its sound, a figure far off, a snocubelet kicked (and the server's
// word on it), a dive through a snocube (slow, filled with its sky, flung out), and the picture's crack at
// the very end. The stay's ending and «Тьма» are in e2e/lowerspace.mjs.
//   PORT=8150 DATA_DIR=<dir> node <server bundle>  and  DEV_API=http://127.0.0.1:8150 npx vite --port 5250
//   BASE=http://127.0.0.1:5250/ node e2e/lowerspace-world.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5250/';
const OUT = 'e2e/out/lowerspace-world';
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

const name = `lw${Math.random().toString(36).slice(2, 7)}`;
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
page.on('console', (m) => (m.type() === 'error' || m.type() === 'warn') && errors.push(m.text().slice(0, 300)));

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
  await a.createSubspace('Пустота', `lw${Math.random().toString(36).slice(2, 8)}`, null);
}, name);
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 40000 });
await sleep(2500);
await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await sleep(600);

log('out to 161 m: 10 s of lag first, then down');
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(6 + 161, 0));
const t0 = Date.now();
await page.waitForFunction(() => window.__antiVoid.game?.lower, { timeout: 40000, polling: 200 });
check(Date.now() - t0 >= 10_000, `held in the lag before the way down (${Date.now() - t0} ms)`);
await sleep(4500);

log('only the chat over the world');
const ui = await page.evaluate(() => ({
  chat: !!document.querySelector('.chat-panel, [class*="chat"]'),
  hudTopLeft: !!document.querySelector('.hud-tl'),
  menu: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Меню'),
  players: [...document.querySelectorAll('*')].some((e) => e.children.length === 0 && /В сабспейсе/.test(e.textContent ?? '')),
}));
check(ui.chat && !ui.hudTopLeft && !ui.menu && !ui.players, `interface hidden but the chat (${JSON.stringify(ui)})`);

log('the sound, after a key');
await page.keyboard.press('Shift');
await sleep(2500);
const sound = await page.evaluate(() => {
  const ls = window.__antiVoid.game.lowerSound;
  return { ctx: ls.ctx?.state, missing: ls.droneMissing, playing: !ls.drone.paused, rate: ls.drone.playbackRate, box: ls.box.paused };
});
check(sound.ctx === 'running' && !sound.missing && sound.playing && sound.rate === 0.5 && sound.box, `the drone plays, half speed, the box waits (${JSON.stringify(sound)})`);

log('a figure far off');
const shade = await page.evaluate(async () => {
  const g = window.__antiVoid.game;
  g.shades.next = 0;
  await new Promise((r) => setTimeout(r, 600));
  const s = g.shades.out[0];
  if (!s) return null;
  const p = s.figure.root.position;
  let black = true;
  s.figure.root.traverse((o) => o.material?.color && o.material.color.getHex() !== 0 && (black = false));
  return { d: Math.hypot(p.x - g.player.x, p.z - g.player.z), black, glow: !!s.glow.parent };
});
check(shade && shade.d >= 50 && shade.d <= 95 && shade.black && shade.glow, `one comes up 50-80 m off, black, space behind it (${JSON.stringify(shade)})`);

log('a snocubelet kicked');
const target = await page.evaluate(async () => {
  const m = await import('/src/model/lowerspace.ts');
  const g = window.__antiVoid.game;
  const near = m.cubeletsAround(g.player.x, g.player.z, 600).filter((c) => c.y === c.w / 2 && m.snocubesAround(c.x, c.z, 25).length === 0);
  near.sort((a, b) => Math.hypot(a.x - g.player.x, a.z - g.player.z) - Math.hypot(b.x - g.player.x, b.z - g.player.z));
  const c = near[0];
  g.player.teleportFree(c.x - 3, c.z);
  g.cameraCtl.jumpTo(c.x - 3, 0, c.z);
  g.cameraCtl.faceToward(1, 0);
  return { id: c.id, x: c.x };
});
await sleep(1200);
await page.keyboard.down('w');
await sleep(1500);
await page.keyboard.up('w');
await page.screenshot({ path: `${OUT}/1-cubelet.png` });
// Where it comes to rest is the same on this screen and on the server.
await page.waitForFunction((id) => {
  const s = window.__antiVoid.screen.get().session.client.cubelets.get(id);
  return s && s.vx === 0 && s.vy === 0 && s.vz === 0;
}, { timeout: 30000, polling: 250 }, target.id);
await sleep(300);
const kicked = await page.evaluate((id) => {
  const g = window.__antiVoid.game;
  const mine = g.cubelets.moved.get(id);
  const server = window.__antiVoid.screen.get().session.client.cubelets.get(id);
  return { mine: mine && { x: +mine.x.toFixed(2), y: +mine.y.toFixed(2), z: +mine.z.toFixed(2), awake: mine.awake }, server: server && { x: server.x, y: server.y, z: server.z } };
}, target.id);
const same = kicked.mine && kicked.server && Math.hypot(kicked.mine.x - kicked.server.x, kicked.mine.z - kicked.server.z) < 0.05;
check(kicked.mine && kicked.mine.x > target.x + 1 && !kicked.mine.awake && same, `it flew off and lies where the server says (${JSON.stringify(kicked)})`);

log('through a snocube');
const cube = await page.evaluate(async () => {
  const m = await import('/src/model/lowerspace.ts');
  const g = window.__antiVoid.game;
  const cs = m.snocubesAround(g.player.x, g.player.z, 400).filter((c) => c.y - c.h / 2 === 0 && Math.max(c.w, c.d) > 6 && Math.max(c.w, c.d) < 13);
  cs.sort((a, b) => Math.hypot(a.x - g.player.x, a.z - g.player.z) - Math.hypot(b.x - g.player.x, b.z - g.player.z));
  const c = cs[0];
  const half = Math.max(c.w, c.d) / 2;
  g.cameraCtl.faceToward(0, -1);
  g.player.teleportFree(c.x, c.z + half + 3);
  g.cameraCtl.jumpTo(c.x, 0, c.z + half + 3);
  return { id: c.id };
});
await sleep(1200);
// The page itself notes the frame she is carried and the frame she is out (a screenshot takes longer than the fling).
await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const seen = (window.__dive = { inside: null, out: null });
  const watch = () => {
    const sky = g.avatar.nodes.torso.mesh.material.userData.skyFill?.skOn.value;
    const s = { carry: !!g.player.carry, speed: Math.hypot(g.player.vx, g.player.vy, g.player.vz), sky, fling: g.player.fling };
    if (s.carry && !seen.inside) seen.inside = s;
    else if (seen.inside && !s.carry && !seen.out) seen.out = s;
    if (!seen.out) requestAnimationFrame(watch);
  };
  requestAnimationFrame(watch);
});
await page.keyboard.down('w');
await page.waitForFunction(() => window.__dive.inside, { timeout: 15000, polling: 100 });
await sleep(400);
await page.screenshot({ path: `${OUT}/2-inside.png` });
await page.waitForFunction(() => window.__dive.out, { timeout: 20000, polling: 100 });
await page.keyboard.up('w');
const { inside, out } = await page.evaluate(() => window.__dive);
check(inside && Math.abs(inside.speed - 2.5) < 0.05 && inside.sky === 1, `carried slowly, filled with the cube's sky (${JSON.stringify(inside)})`);
check(out && out.fling > 0 && out.speed > 4 && out.sky === 0, `flung out of the far side, herself again (${JSON.stringify(out)})`);

log('the crack at the very end');
const crack = await page.evaluate(async () => {
  const g = window.__antiVoid.game;
  const now = window.__antiVoid.screen.get().session.client.authorityNow();
  // As if the stay were 0.3 s from its end (here only: the server's clock goes on).
  const shift = g.lower.since + g.lower.walkMs + 90185 + 5000 - 300 - now;
  g.lower.since -= shift;
  const tl = g.lowerSound.tl;
  for (const k of ['box', 'silence', 'crack', 'end']) tl[k] -= shift;
  await new Promise((r) => setTimeout(r, 150));
  return { warp: g.engine.voidFx.warp, droneGain: g.lowerSound.droneGain.gain.value, boxGain: g.lowerSound.boxGain.gain.value };
});
check(crack.warp > 0 && crack.droneGain === 0 && crack.boxGain === 0, `silence, and the picture cracks (${JSON.stringify(crack)})`);
await page.screenshot({ path: `${OUT}/3-crack.png` });

check(errors.length === 0, `no page errors or warnings${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);
