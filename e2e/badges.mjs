// Badges, end to end on a fresh server: the admin's own badge is awarded on the main menu (scene,
// then the pin flies onto the profile's plate); Церетэл summoned and clicked gives his badge; a
// pin's card says how many have it; a pin dragged on the plate stays where it was put after saving;
// the Tab list shows the status pin; /badge take answers in the chat. Needs a server with a fresh
// DATA_DIR (@faygooich is admin there by default), serving the built client or behind Vite:
//   npm run build ; PORT=8137 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8137/ node e2e/badges.mjs        HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8137/';
const OUT = 'e2e/out/badges';
mkdirSync(OUT, { recursive: true });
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
const page = await browser.newPage();
await page.setViewport({ width: 1200, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const waitScreen = (n, timeout = 60000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);
const chatLines = () => page.evaluate(() => [...document.querySelectorAll('.chat-line')].map((e) => e.textContent));
const say = async (text) => {
  await page.keyboard.press('Slash');
  await page.waitForSelector('.chat-input');
  await sleep(200);
  await page.type('.chat-input', text);
  await page.keyboard.press('Enter');
};
const slotOf = (id) => page.$(`.bplate-slot[data-badge-pin="${id}"]`);

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await waitScreen('auth', 120000);
  let r = await page.evaluate(() => window.__antiVoid.authenticate('register', 'faygooich', 'secret-pass'));
  if (r?.error === 'auth_usernameTaken') r = await page.evaluate(() => window.__antiVoid.authenticate('login', 'faygooich', 'secret-pass'));
  if (r) throw new Error(`sign in: ${JSON.stringify(r)}`);
  await waitScreen('home');

  // 1. The admin's badge plays its scene on the main menu; a click opens the profile, the pin lands on the plate.
  await page.waitForSelector('.baward .bpin', { timeout: 30000 });
  check(true, 'the award scene comes on the main menu');
  await sleep(2600);
  await page.screenshot({ path: `${OUT}/1-scene.png` });
  await page.click('.baward');
  await page.waitForFunction(() => document.querySelector('.bplate-slot[data-badge-pin="admin"]') && !document.querySelector('.baward-flyer'), { timeout: 10000 });
  check(true, 'the profile opens and the pin lands on its plate');
  while (await page.$('.baward')) {
    await page.click('.baward');
    await sleep(2500);
  }
  await page.evaluate(() => window.__antiVoid.closeProfile());

  // 2. Into a fresh subspace; Церетэл summoned and clicked.
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Админ' }, { kind: 'home' });
  });
  const sfx = Math.random().toString(36).slice(2, 6);
  await page.evaluate((h) => window.__antiVoid.createSubspace('Значки', h, null), `badges_${sfx}`);
  await waitScreen('game');
  await sleep(3000);
  await page.evaluate(() => window.__antiVoid.game.cereteel.kit);
  await page.evaluate(() => window.__antiVoid.game.session.client.events.on('cereteelVisit', (at) => (window.__visit = at)));
  await say('/summon');
  await page.waitForFunction(() => window.__visit && [...document.querySelectorAll('.chat-line')].some((e) => e.textContent.includes('@cereteel')), { timeout: 15000 });
  await sleep(900);
  // Where he is on the screen: his spot projected by the room's camera, then the pointer feels round it
  // for the hand cursor (over him only).
  const guess = await page.evaluate(() => {
    const g = window.__antiVoid.game;
    const { x, z, lift } = window.__visit;
    const ceiling = g.session.client.state.subspace.room.height;
    const y = lift * Math.max(0, ceiling - 0.8) + 0.4;
    const cam = g.engine.camera;
    cam.updateMatrixWorld();
    const mul = (m, v) => [0, 1, 2, 3].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3]);
    const c = mul(cam.projectionMatrix.elements, mul(cam.matrixWorldInverse.elements, [x, y, z, 1]));
    const rect = g.engine.canvas.getBoundingClientRect();
    return { x: rect.left + ((c[0] / c[3] + 1) / 2) * rect.width, y: rect.top + ((1 - c[1] / c[3]) / 2) * rect.height };
  });
  let hit = null;
  for (let rad = 0; rad <= 90 && !hit; rad += 10) {
    for (let k = 0; k < Math.max(1, rad / 5) && !hit; k++) {
      const a = (k / Math.max(1, rad / 5)) * Math.PI * 2;
      const p = { x: guess.x + Math.cos(a) * rad, y: guess.y + Math.sin(a) * rad };
      await page.mouse.move(p.x, p.y);
      if (await page.evaluate(() => window.__antiVoid.game.engine.canvas.style.cursor === 'pointer')) hit = p;
    }
  }
  check(!!hit, 'the cursor turns to a hand over him');
  if (hit) await page.mouse.click(hit.x, hit.y);
  await page.waitForSelector('.baward .bpin', { timeout: 10000 });
  check((await page.$eval('.baward', (e) => e.textContent)).includes('Церетэл'), 'a click on him plays his badge\'s scene');
  await sleep(2600);
  await page.screenshot({ path: `${OUT}/2-cereteel.png` });
  await page.click('.baward');
  await page.waitForFunction(() => document.querySelector('.bplate-slot[data-badge-pin="cereteel"]') && !document.querySelector('.baward-flyer'), { timeout: 10000 });
  check(true, 'his pin lands on the plate');

  // 3. A pin's card.
  const slot = await slotOf('cereteel');
  const sb = await slot.boundingBox();
  await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.waitForSelector('.bcard', { timeout: 5000 });
  check((await page.$eval('.bcard', (e) => e.textContent)).includes('есть у 1 игрока'), 'the card says how many have it');
  await page.keyboard.press('Escape');
  await sleep(500);

  // 4. Dragged on the plate while editing, saved, it is where it was put when the profile opens again.
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Редактировать')?.click());
  await sleep(1000);
  const plate = await (await page.$('.bplate')).boundingBox();
  const from = await (await slotOf('cereteel')).boundingBox();
  const to = { x: plate.x + plate.width * 0.25, y: plate.y + plate.height * 0.7 };
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 10 });
  await page.mouse.up();
  await sleep(400);
  const placed = await (await slotOf('cereteel')).boundingBox();
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Сохранить')?.click());
  await sleep(1500);
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(600);
  await page.evaluate(() => window.__antiVoid.openProfile('faygooich'));
  await page.waitForSelector('.bplate-slot[data-badge-pin="cereteel"]', { timeout: 10000 });
  await sleep(800);
  const again = await (await slotOf('cereteel')).boundingBox();
  check(Math.hypot(again.x - placed.x, again.y - placed.y) < 3, 'the dragged pin stays where it was put');
  const centres = await page.$$eval('.bplate-slot', (els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.x + r.width / 2, r.y + r.height / 2]));
  check(centres.every((a, i) => centres.every((b, j) => i === j || Math.hypot(a[0] - b[0], a[1] - b[1]) >= 57)), 'no two pins on top of each other');
  await page.screenshot({ path: `${OUT}/4-plate.png` });
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(600);

  // 5. The Tab list: the admin's status pin beside the name.
  await page.keyboard.down('Tab');
  await page.waitForSelector('.tab-row .tab-sign[data-pin] .bpin:not([data-loading])', { timeout: 10000 });
  check(true, 'the Tab list shows the status pin');
  await page.screenshot({ path: `${OUT}/5-tab.png` });
  await page.keyboard.up('Tab');

  // 6. /badge take answers in the chat.
  await say('/badge take @faygooich cereteel');
  await page.waitForFunction(() => [...document.querySelectorAll('.chat-line')].some((e) => e.textContent.includes('Значок снят')), { timeout: 10000 });
  check((await chatLines()).some((l) => l.includes('Значок снят: cereteel · @faygooich')), '/badge take answers in the chat');
} catch (e) {
  failures++;
  log('FAILED', e.message);
  await page.screenshot({ path: `${OUT}/failed.png` }).catch(() => {});
} finally {
  check(errors.length === 0, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await browser.close();
  log(failures ? `${failures} FAILED` : 'ALL OK');
  process.exit(failures ? 1 : 0);
}
