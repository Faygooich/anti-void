// An NPC finds its way: round a long table instead of through it, stops for a Матия standing in
// its way (standing still, not walking on the spot), goes on when she steps aside, walks around her
// when she stays. Frames are saved for the author.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/npc-walk.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/npc-walk';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  // Firefox here takes 45-140 s to start.
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 768 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Лиса' }, { kind: 'home' });
  await a.createSubspace('Обход', `walk${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const npc = () => page.evaluate(() => window.__antiVoid.screen.get().session.client.state.getObject('o_npc'));
/** Where the NPC is drawn now, and whether its legs are walking. */
const seen = () =>
  page.evaluate(async () => {
    const { pathAt } = await import('/src/model/path.ts');
    const a = window.__antiVoid;
    const o = a.screen.get().session.client.state.getObject('o_npc');
    const now = a.screen.get().session.client.authorityNow();
    const p = o.path ? pathAt(o.path, now) : { x: o.position.x, z: o.position.z };
    return { x: p.x, z: p.z, dx: p.dx ?? 0, dz: p.dz ?? 0, paused: o.path?.pausedAt !== undefined, walking: !!o.path };
  });

// A long table across the room and an NPC on the far side, sent to the near side.
await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const a = window.__antiVoid;
  const client = a.screen.get().session.client;
  const table = m.createSpatialObject('Стол', 0, 0);
  table.id = 'o_table';
  table.size = { w: 3, h: 0.9 };
  table.hitbox = { mode: 'sprite', rects: [] };
  table.collision = { enabled: true, width: 3, depth: 0.7 };
  client.createObject(table);
  const npc = m.createNpcObject({ ...a.matias.get()[0], name: 'Бариста' }, 0, -2.2);
  npc.id = 'o_npc';
  npc.rules = [{ id: 'go', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'walkTo', relative: false, x: 0, z: 2.2, speed: 1 }], cooldown: 0 }];
  client.createObject(npc);
  await new Promise((r) => setTimeout(r, 800));
});
await shot('01-before');

// E beside it sends it off; then the Матия steps well away.
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(0.8, -2.2));
await sleep(700);
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
await page.keyboard.down('KeyE');
await sleep(100);
await page.keyboard.up('KeyE');
await sleep(500);
await page.evaluate(() => window.__antiVoid.game.teleport(3.5, 3.5));
let o = await npc();
if (!o.path) fail('the NPC did not set off');
else {
  log('route:', JSON.stringify(o.path.points));
  if (o.path.points.length < 3) fail('straight through the table');
  if (Math.max(...o.path.points.map((p) => Math.abs(p.x))) < 1.5) fail('the route does not go round the table');
}
for (let i = 0; i < 2; i++) {
  await sleep(600);
  await shot(`02-round-${i}`);
}

// Step into its way: it stops, standing.
const at = await seen();
const len = Math.hypot(at.dx, at.dz) || 1;
// Right where it is going, a little ahead of it (it walks on while the move reaches the room).
await page.evaluate((x, z) => window.__antiVoid.game.teleport(x, z), at.x + (at.dx / len) * 0.85, at.z + (at.dz / len) * 0.85);
await sleep(700);
const w1 = await seen();
await sleep(1200);
const w2 = await seen();
log('waiting:', JSON.stringify(w1), JSON.stringify(w2));
if (!w2.paused) fail('it did not stop for the Матия');
if (Math.hypot(w2.x - w1.x, w2.z - w1.z) > 0.05) fail('it kept walking into her');
await shot('03-waiting');
// She stays: after ~3 s it walks around her.
await sleep(3000);
const w3 = await seen();
log('after patience:', JSON.stringify(w3));
if (w3.paused) fail('it is still waiting after 4 s');
await shot('04-around');
await sleep(5000);
o = await npc();
log('end:', JSON.stringify(o.position), 'path:', !!o.path);
if (o.path) fail('it never got there');
if (Math.hypot(o.position.x, o.position.z - 2.2) > 0.3) fail(`it ended at ${o.position.x}, ${o.position.z}`);
await shot('05-there');

log('errors:', errors.length ? errors.join('\n') : 'none');
if (errors.length) fail('page errors');
await browser.close();
