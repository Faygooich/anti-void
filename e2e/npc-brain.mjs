// NPCs busy on their own, with no rules: one patrols three stops waving at the first, one sits,
// one wanders about a circle; E on the sitter sends it walking to a point and it sits there.
// Frames are saved for the author.
// Uses the Pages edition:
//   npx vite --mode pages --host 127.0.0.1 --port 5192
//   BASE=http://127.0.0.1:5192/ node e2e/npc-brain.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5192/';
const OUT = 'e2e/out/npc-brain';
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
  await a.createSubspace('Занятия', `brain${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const shot = async (name) => {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const live = (id) => page.evaluate((id) => window.__antiVoid.screen.get().session.client.state.getObject(id)?.npc?.live ?? null, id);
const obj = (id) => page.evaluate((id) => window.__antiVoid.screen.get().session.client.state.getObject(id), id);

await page.evaluate(async () => {
  const m = await import('/src/model/subspace.ts');
  const n = await import('/src/model/npc.ts');
  const a = window.__antiVoid;
  const client = a.screen.get().session.client;
  const me = a.matias.get()[0];
  const make = (id, name, x, z, states, transitions = []) => {
    const o = m.createNpcObject({ ...me, name }, x, z);
    o.id = id;
    o.npc.brain = { states, start: states[0].id, transitions };
    client.createObject(o);
  };
  const stop = (x, z, emote) => ({ x, z, pauseMin: 1, pauseMax: 1.5, emote });
  make('o_guard', 'Стражник', -3, -2, [n.createNpcState('Обход', { kind: 'patrol', stops: [stop(-3, -2, 'wave'), stop(0, -3, null), stop(3, -2, null)], mode: 'loop', gait: 'walk' })]);
  const sitting = n.createNpcState('Сидит', { kind: 'sit', pose: 'sit', objectId: null, gait: 'walk' });
  const going = n.createNpcState('К окну', { kind: 'goTo', point: { x: 2.5, z: 2.5 }, gait: 'run' });
  const there = n.createNpcState('Лежит', { kind: 'sit', pose: 'lie', objectId: null, gait: 'walk' });
  make('o_sitter', 'Соня', -2, 2, [sitting, going, there], [
    { id: 'go', from: sitting.id, to: going.id, when: { type: 'interact' } },
    { id: 'lie', from: going.id, to: there.id, when: { type: 'arrived' } },
  ]);
  make('o_walker', 'Гуляка', 2, 0, [n.createNpcState('Гуляет', { kind: 'wander', center: { x: 2, z: 0 }, radius: 1.5, pauseMin: 1, pauseMax: 2, gait: 'walk' })]);
  a.game.teleport(0, 4);
  await new Promise((r) => setTimeout(r, 1000));
});

for (let i = 0; i < 6; i++) {
  await sleep(900);
  await shot(`01-busy-${i}`);
}
const guard = await live('o_guard');
const sitter = await live('o_sitter');
const walker = await obj('o_walker');
log('guard:', JSON.stringify(guard), 'sitter:', JSON.stringify(sitter), 'walker live:', JSON.stringify(walker?.npc?.live));
if (!guard || guard.step === undefined) fail('the guard is not patrolling');
if (sitter?.pose !== 'sit') fail('the sitter does not sit');
if (!walker?.npc?.live) fail('the walker has no state');

// E beside the sitter: up, runs to the window, lies down there.
await page.evaluate(() => window.__antiVoid.game.player.teleportFree(-1.2, 2));
await sleep(700);
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
const hint = await page.evaluate(() => window.__antiVoid.game.stores.interactHint.get());
log('E hint:', hint);
if (hint !== 'Соня') fail(`no E hint at the sitter: ${hint}`);
await page.keyboard.down('KeyE');
await sleep(100);
await page.keyboard.up('KeyE');
await sleep(600);
await page.evaluate(() => window.__antiVoid.game.teleport(0, 4.5));
await shot('02-up-and-running');
await sleep(3500);
const lying = await live('o_sitter');
const at = (await obj('o_sitter')).position;
log('sitter now:', JSON.stringify(lying), JSON.stringify(at));
if (lying?.pose !== 'lie') fail('it did not lie down where it went');
if (Math.hypot(at.x - 2.5, at.z - 2.5) > 0.3) fail('it lay down somewhere else');
await shot('03-lying');

log('errors:', errors.length ? errors.join('\n') : 'none');
if (errors.length) fail('page errors');
await browser.close();
