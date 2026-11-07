// «Мои Матии», the «Полка»: the grid of cards («Создать новую» first, each Матия standing on her card), the
// showcase on the right with the live Матия «в рамке» (picked up by the body, thrown, she lands on the
// showcase's floor and stays between its walls), «Мелкие» with heads only, «Список», «Ручная расстановка»
// (a card dragged to another place stays there) and the phone's bar (no showcase there).
// Needs a server:
//   npm run build && npm run build:server && PORT=8123 DATA_DIR=<a copy of server-data> node dist-server/server.mjs
//   BASE=http://localhost:8123/ node e2e/matias-menu.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8123/';
const OUT = 'e2e/out/matias-menu';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, what) => {
  if (ok) log('  ok', what);
  else {
    failures++;
    log('  FAIL', what);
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
await page.setViewport({ width: 1440, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const waitScreen = (name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

await page.goto(`${BASE}?e2e=1`);
await waitScreen('auth', 60000);
const user = 'matiasmenu';
let r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), user);
if (r?.error === 'auth_usernameTaken') r = await page.evaluate((u) => window.__antiVoid.authenticate('login', u, 'secret-pass'), user);
if (r) throw new Error(`sign in: ${JSON.stringify(r)}`);
await waitScreen('home');
// Five Матии to arrange (a fresh account has none).
for (let i = await page.evaluate(() => window.__antiVoid.matias.get().length); i < 5; i++) {
  await page.evaluate(async (n) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 300));
    await a.finishMatia({ ...a.screen.get().character, name: `Полка ${n}` }, { kind: 'home' });
  }, i + 1);
  await waitScreen('home');
}
await page.evaluate(() => ['anti-void.matiaCols', 'anti-void.matiaSort', 'anti-void.matiaOrder'].forEach((k) => localStorage.removeItem(k)));
await page.evaluate(() => window.__antiVoid.openMatias());
await waitScreen('matias');
await page.waitForFunction(() => document.querySelectorAll('.mats-card[data-matia]').length >= 5 && window.__showcaseMatia, { timeout: 30000 });
await sleep(4000);
await shot('pc');

const state = () =>
  page.evaluate(() => ({
    first: document.querySelector('.mats-grid > :first-child')?.classList.contains('sub-new') ?? false,
    cards: document.querySelectorAll('.mats-card[data-matia]').length,
    pressed: document.querySelectorAll('.mats-card[aria-pressed="true"], .mats-row[aria-pressed="true"]').length,
    shots: document.querySelectorAll('.mats-card .mats-shot').length,
    heads: document.querySelectorAll('.mats-card .mats-head').length,
    stage: !!document.querySelector('.mats-pv .mats-stage canvas'),
    name: document.querySelector('.mats-pv-name')?.textContent ?? '',
    chosen: document.querySelector('[aria-pressed="true"][data-matia] .sub-name, [aria-pressed="true"][data-matia] .mats-name')?.textContent ?? '',
    tabs: !!document.querySelector('.mats .subs-tabs'),
    summary: !!document.querySelector('.mats .subs-title .tiny'),
  }));
let s = await state();
log(JSON.stringify(s));
check(s.first, '«Создать новую» is the first card');
check(s.cards >= 5 && s.pressed === 1, 'every Матия has a card, one is chosen');
check(s.shots >= 5, 'each one stands on her card (the game draws her picture)');
check(s.stage && s.name === s.chosen, 'the showcase shows the chosen one, alive');
check(!s.tabs && !s.summary, 'no tabs by temperament, no count line under the title');

// Left alone she goes round: stands, walks on the spot turning round now and then, stands, runs on the spot.
const seen = new Set();
const xs = [];
const facings = new Set();
for (let i = 0; i < 160; i++) {
  const w = await page.evaluate(() => {
    const c = window.__showcaseMatia;
    return { how: c.walk?.how ?? 'stand', x: c.pos.x, facing: c.facing };
  });
  seen.add(w.how);
  xs.push(w.x);
  if (w.how === 'walk') facings.add(w.facing);
  if (seen.has('walk') && seen.has('run') && seen.has('stand')) break;
  await sleep(250);
}
check(seen.has('stand') && seen.has('walk') && seen.has('run'), `left alone: stands, walks and runs (${[...seen].join(', ')})`);
check(Math.max(...xs) - Math.min(...xs) < 0.01, 'on the spot: she walks and runs where she stands');
check(facings.size === 2, 'and turns round while she walks');

// The showcase: pick her up by the body, carry her, throw her at the wall (when she stands, between walks).
await page.waitForFunction(() => !window.__showcaseMatia.walk && !window.__showcaseMatia.steps.length, { timeout: 20000 });
// The middle of her body (not its edge, by the head): she turns to the cursor, so found again once it is there.
const findTorso = () =>
  page.evaluate(() => {
    const c = window.__showcaseMatia;
    const st = document.querySelector('.mats-stage').getBoundingClientRect();
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let y = st.top; y < st.bottom; y += 3) for (let x = st.left; x < st.right; x += 3) if (c.partAt(x, y) === 'torso') (sx += x), (sy += y), n++;
    return n ? { x: sx / n, y: sy / n } : null;
  });
let torso = await findTorso();
if (torso) {
  await page.mouse.move(torso.x, torso.y);
  await sleep(700);
  torso = (await findTorso()) ?? torso;
}
check(!!torso, 'her body can be found under the cursor');
if (torso) {
  await page.mouse.move(torso.x, torso.y);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) {
    await page.mouse.move(torso.x + i * 5, torso.y - i * 12);
    await sleep(30);
  }
  await sleep(300);
  check((await page.evaluate(() => window.__showcaseMatia.mode)) === 'carried', 'picked up by the body, as on the home screen');
  await shot('held');
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(Math.min(1430, torso.x + 70 + i * 50), torso.y - 168);
    await sleep(12);
  }
  await page.mouse.up();
  let inside = true;
  for (let i = 0; i < 30; i++) {
    const p = await page.evaluate(() => {
      const c = window.__showcaseMatia;
      return { x: c.pos.x, y: c.pos.y, half: c.view.halfWidth, floor: c.view.homePoint().y };
    });
    if (Math.abs(p.x) > p.half || p.y < p.floor - 0.01) inside = false;
    await sleep(100);
  }
  check(inside, 'thrown, she stays between the showcase\'s walls and over its floor');
  const end = await page.evaluate(() => ({ mode: window.__showcaseMatia.mode, y: window.__showcaseMatia.pos.y, floor: window.__showcaseMatia.view.homePoint().y }));
  check(end.mode === 'ground' && Math.abs(end.y - end.floor) < 0.02, `and lands on its floor (${end.mode})`);
  await shot('landed');
}

// Another Матия chosen: the showcase follows.
await page.evaluate(() => document.querySelectorAll('.mats-card[data-matia]')[2].click());
await sleep(600);
s = await state();
check(s.name === s.chosen, 'another card: the showcase shows her');

const pick = async (cls, idx) => {
  await page.click(`.mats-tools ${cls} .subs-pick-btn`);
  await sleep(300);
  const items = await page.$$(`.mats-tools ${cls} [role="menuitemradio"]`);
  await items[idx].click();
  await sleep(700);
};
// «Мелкие»: heads only.
await pick('.subs-cols', 0);
s = await state();
check(s.heads >= 5 && s.shots === 0, '«Мелкие» show heads only');
await shot('small');

// «Ручная расстановка»: drag the first card two places on.
await pick('.subs-sort', 4);
const names = () => page.evaluate(() => [...document.querySelectorAll('.mats-card[data-matia] .sub-name')].map((n) => n.textContent));
const before = await names();
check(!!(await page.$('.mats-card[data-sort-row] .mats-grip')), 'arranged by hand: the cards have their dots');
const cards = await page.$$('.mats-card[data-matia]');
const a = await cards[0].boundingBox();
const c = await cards[2].boundingBox();
await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
await page.mouse.down();
for (let i = 1; i <= 12; i++) {
  await page.mouse.move(a.x + a.width / 2 + ((c.x - a.x) * i) / 12 + 8, a.y + a.height / 2);
  await sleep(25);
}
await sleep(200);
check(!!(await page.$('[data-sort-dragging]')), 'the dragged card follows the pointer');
await shot('dragging');
await page.mouse.up();
await sleep(500);
const after = await names();
check(after[2] === before[0] && after[0] === before[1], `dropped two places on (${after.slice(0, 3).join(', ')})`);
const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('anti-void.matiaOrder') ?? '[]').length);
check(kept === after.length, 'the order is kept in the browser');

// «Список»: the rows of the menu before, the showcase beside them.
await pick('.subs-cols', 3);
check((await page.$$('.mats-row')).length >= 5 && !!(await page.$('.mats-pv .mats-stage')), '«Список»: rows, the showcase still there');
await shot('list');
await pick('.subs-cols', 2);
await pick('.subs-sort', 0);

// A phone: two cards in a row, the bar under them, no live Матия running unseen.
await page.setViewport({ width: 390, height: 844 });
await sleep(1500);
check(!(await page.$('.mats-stage')), 'a phone: no showcase');
check(await page.evaluate(() => getComputedStyle(document.querySelector('.subs-phone-bar')).display !== 'none'), 'a phone: the bar with «Играть ею»');
await shot('phone');

check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
await browser.close();
log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
