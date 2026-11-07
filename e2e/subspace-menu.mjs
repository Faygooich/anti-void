// The subspace menu («Сабспейсы»): the grid of cards, «Все» and the tabs, the search over all lists,
// «Войти в @…» for an @id no list has, «Играть» on the chosen card, «⋯», «Недавние» and the phone bar.
// Needs a server (the counts under the title come from /api/info):
//   npm run build && npm run build:server && PORT=8123 DATA_DIR=<a copy of server-data> node dist-server/server.mjs
//   BASE=http://localhost:8123/ node e2e/subspace-menu.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8123/';
const OUT = 'e2e/out/subspace-menu';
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
await page.setViewport({ width: 1600, height: 960 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const waitScreen = (name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

await page.goto(`${BASE}?e2e=1`);
await waitScreen('auth', 60000);
const user = 'menutest';
let r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), user);
if (r?.error === 'auth_usernameTaken') r = await page.evaluate((u) => window.__antiVoid.authenticate('login', u, 'secret-pass'), user);
if (r) throw new Error(`sign in: ${JSON.stringify(r)}`);
await waitScreen('home');
await page.evaluate(async () => {
  const a = window.__antiVoid;
  if (!a.character.get()) {
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  }
  localStorage.removeItem('anti-void.recentSubspaces');
  await a.refreshSubspaces();
});
// A few rooms of the test player's own, so the grid has rows (a fresh copy of the data has few public ones).
for (let i = (await page.evaluate(() => window.__antiVoid.subspaces.get()?.mine.length ?? 0)); i < 6; i++) {
  await page.evaluate((n) => window.__antiVoid.createSubspace(`Комната ${n}`, `menutest_room${n}`, null), i + 1);
  await waitScreen('game');
  await sleep(800);
  await page.evaluate(() => {
    const sc = window.__antiVoid.screen.get();
    if (sc.name === 'game') sc.session.close();
    window.__antiVoid.home();
  });
  await waitScreen('home');
}
await page.evaluate(() => window.__antiVoid.openWorlds());
await waitScreen('worlds');
await page.waitForFunction(() => !document.querySelector('.subs-loading') && document.querySelectorAll('.sub-card').length > 1, { timeout: 30000 });
await sleep(1200);
await shot('pc');

const state = () =>
  page.evaluate(() => ({
    cards: document.querySelectorAll('.sub-card:not(.sub-new)').length,
    first: document.querySelector('.subs-grid > .sub-card')?.classList.contains('sub-new') ?? false,
    pressed: document.querySelectorAll('.sub-card[aria-pressed="true"]').length,
    play: !!document.querySelector('.sub-card[aria-pressed="true"] .sub-play'),
    summary: document.querySelector('.subs-title .tiny')?.textContent ?? '',
    tab: document.querySelector('.subs-tab[aria-pressed="true"]')?.textContent ?? '',
    go: document.querySelector('.sub-go .sub-name')?.textContent ?? null,
    rail: !!document.querySelector('.card.subs .ink-rail'),
  }));
let s = await state();
log(JSON.stringify(s));
const info = await page.evaluate(async () => (await fetch('/api/info')).json());
check(s.first, '«Создать новый» is the first card');
check(s.cards > 0 && s.pressed === 1 && s.play, 'one card chosen, with «Играть»');
check(s.tab.startsWith('Все'), '«Все» is the tab at first');
check(s.summary.includes(`Всего ${info.subspaces}`) && s.summary.includes(`Онлайн ${info.online}`), `summary counts the whole site (${s.summary})`);

// Another card: it becomes the chosen one, the row keeps its height.
const heights = () => page.evaluate(() => [...document.querySelectorAll('.subs-grid > .sub-card')].slice(0, 5).map((c) => c.offsetHeight));
const h0 = await heights();
// Someone else's room has no «⋯»; your own has it.
const cardsNow = await page.$$('.sub-card:not(.sub-new)');
const isOwn = (c) => c.evaluate((el) => [...el.querySelectorAll('.sub-tags .chip')].some((x) => x.textContent === 'ваш'));
const others = [];
const own = [];
for (const c of cardsNow) ((await isOwn(c)) ? own : others).push(c);
if (others[0]) {
  await others[0].click();
  await sleep(300);
  check(await page.evaluate(() => !!document.querySelector('.sub-card[aria-pressed="true"] .sub-play') && !document.querySelector('.sub-card[aria-pressed="true"] .sub-more')), 'someone else\'s room: «Играть», no «⋯»');
}
await own[own.length > 1 ? 1 : 0].click();
await sleep(300);
const h1 = await heights();
check(JSON.stringify(h0) === JSON.stringify(h1), 'choosing a card does not change the row height');
await page.click('.sub-card[aria-pressed="true"] .sub-more .btn');
await sleep(900);
check(await page.$eval('.sub-more-pop', (p) => p.querySelectorAll('.btn').length === 3), '«⋯» opens import, export, delete');
await shot('pc-more');
await page.keyboard.press('Escape');

// The search: «/» puts the cursor there, an unknown @id gives «Войти в @…».
await page.keyboard.press('Slash');
check(await page.evaluate(() => document.activeElement?.closest('.subs-search') !== null), '«/» focuses the search');
await page.keyboard.type('zz_no_such_room');
await sleep(300);
s = await state();
check(s.go === 'Войти в @zz_no_such_room' && s.cards === 0, '«Войти в @…» for an @id in no list');
await shot('pc-go');
await page.click('.subs-clear');
await sleep(200);

// A tab.
await page.evaluate(() => [...document.querySelectorAll('.subs-tab')].find((b) => b.textContent.startsWith('Публичные'))?.click());
await sleep(300);
s = await state();
check(s.tab.startsWith('Публичные'), 'tabs switch');
await page.evaluate(() => [...document.querySelectorAll('.subs-tab')].find((b) => b.textContent.startsWith('Доступные'))?.click());
await sleep(300);
check(await page.evaluate(() => !document.querySelector('.sub-new')), 'no «Создать новый» in «Доступные мне»');
await page.evaluate(() => [...document.querySelectorAll('.subs-tab')].find((b) => b.textContent.startsWith('Публичные'))?.click());
await sleep(300);

// The order is a drawn list, not the browser's <select>.
check(await page.evaluate(() => !document.querySelector('.subs-bar select') && !!document.querySelector('.subs-search[data-sk="1"]')), 'search drawn, no <select>');
await page.click('.subs-sort .subs-pick-btn');
await sleep(500);
check(await page.$eval('.subs-pick-pop', (p) => p.querySelectorAll('[role="menuitemradio"]').length >= 2), '«По ценности» opens a drawn list');
await shot('pc-sort');
await page.evaluate(() => document.querySelectorAll('.subs-pick-pop [role="menuitemradio"]')[1].click());
await sleep(900); // the list fades out first
check(await page.evaluate(() => !document.querySelector('.subs-pick-pop') && document.querySelector('.subs-sort .subs-pick-btn').textContent.includes('посещ')),'picking an order closes the list');
await page.click('.subs-sort .subs-pick-btn');
await sleep(400);
await page.evaluate(() => document.querySelectorAll('.subs-pick-pop [role="menuitemradio"]')[0].click());
await sleep(900);

// The view: «Мелкие» (6 in a row), «Средние» (5), «Крупные» (4), «Список»; kept for the next visit.
const colsNow = () => page.evaluate(() => getComputedStyle(document.querySelector('.subs-grid')).gridTemplateColumns.split(' ').length);
const pickCols = async (i) => {
  await page.click('.subs-cols .subs-pick-btn');
  await sleep(400);
  await page.evaluate((k) => document.querySelectorAll('.subs-pick-pop [role="menuitemradio"]')[k].click(), i);
  await sleep(900);
};
check((await colsNow()) === 4, 'grid: 4 in a row at first («Крупные»)');
await pickCols(1);
check((await colsNow()) === 5, 'grid: «Средние» is 5 in a row');
await pickCols(0);
check((await colsNow()) === 6, 'grid: «Мелкие» is 6 in a row');
await shot('pc-6');
check(await page.evaluate(() => localStorage.getItem('anti-void.subspaceCols') === '6'), 'grid kept in the browser');
// «Список»: the rows from before the cards, one column, «Играть» on the chosen row.
await pickCols(3);
const list = await page.evaluate(() => ({
  cols: getComputedStyle(document.querySelector('.subs-grid')).gridTemplateColumns.split(' ').length,
  rows: document.querySelectorAll('.subs-grid > .sub-row:not(.sub-new)').length,
  cards: document.querySelectorAll('.subs-grid > .sub-card').length,
  create: !!document.querySelector('.subs-grid > .sub-row.sub-new'),
  play: !!document.querySelector('.sub-row[aria-pressed="true"] .sub-play'),
  oneLine: (() => {
    const top = (s) => Math.round(document.querySelector(s).getBoundingClientRect().top);
    const r = [...document.querySelectorAll('.subs-tab')].map((b) => Math.round(b.getBoundingClientRect().top));
    return new Set(r).size === 1 && Math.abs(top('.subs-tabs') - top('.subs-sort')) < 12;
  })(),
  recent: !!document.querySelector('.subs-recent'),
}));
check(list.oneLine && !list.recent, '«Список»: tabs, view and order on one line, no «Недавние»');
log(JSON.stringify(list));
check(list.cols === 1 && list.rows > 0 && list.cards === 0 && list.create && list.play, '«Список»: rows, «Создать новый» first, «Играть» on the chosen one');
await shot('pc-list');
await page.evaluate(() => [...document.querySelectorAll('.subs-tab')].find((b) => b.textContent.startsWith('Мои'))?.click());
await sleep(400);
await page.evaluate(() => document.querySelectorAll('.sub-row:not(.sub-new)')[3]?.click());
await sleep(300);
await page.click('.sub-row[aria-pressed="true"] .sub-more .btn');
await sleep(800);
check(await page.$eval('.sub-row .sub-more-pop', (p) => p.querySelectorAll('.btn').length === 3), '«Список»: «⋯» on your own row');
await shot('pc-list-more');
await page.keyboard.press('Escape');
await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('.subs-tab')].find((b) => b.textContent.startsWith('Публичные'))?.click());
await sleep(400);
await pickCols(2);

// «Играть» enters; the room is then in «Недавние».
const handle = await page.evaluate(() => document.querySelector('.sub-card[aria-pressed="true"] .sub-meta .mono')?.textContent.slice(1));
await page.click('.sub-card[aria-pressed="true"] .sub-play');
await page.waitForFunction(() => ['game', 'worlds'].includes(window.__antiVoid.screen.get().name) && (window.__antiVoid.screen.get().name === 'game' || document.querySelector('[role="dialog"]')), { timeout: 30000 }).catch(() => {});
const where = await page.evaluate(() => window.__antiVoid.screen.get().name);
log('after «Играть»:', where);
check(await page.evaluate(() => JSON.parse(localStorage.getItem('anti-void.recentSubspaces') ?? '[]')[0]), `remembered @${handle}`);
await page.evaluate(() => {
  const a = window.__antiVoid;
  const sc = a.screen.get();
  if (sc.name === 'game') sc.session.close();
  a.openWorlds();
});
await waitScreen('worlds');
await sleep(1200);
check(await page.evaluate((h) => [...document.querySelectorAll('.subs-recent .chip')].some((c) => c.textContent === `@${h}`), handle), '«Недавние» shows it');

// The phone.
await page.setViewport({ width: 390, height: 780 });
await sleep(1200);
await shot('phone');
const phone = await page.evaluate(() => ({
  cols: getComputedStyle(document.querySelector('.subs-grid')).gridTemplateColumns.split(' ').length,
  bar: !!document.querySelector('.subs-phone-bar .btn-primary')?.offsetParent,
  cardPlay: !!document.querySelector('.sub-card[aria-pressed="true"] .sub-play')?.offsetParent,
  heights: [...document.querySelectorAll('.subs-grid > .sub-card')].slice(0, 4).map((c) => c.offsetHeight),
}));
log(JSON.stringify(phone));
check(phone.cols === 2 && phone.bar && !phone.cardPlay, 'phone: two columns, «Играть» on the bar');
check(phone.heights[0] === phone.heights[1] && phone.heights[2] === phone.heights[3], 'phone: cards of a row are as tall');

check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
await browser.close();
log(failures ? `${failures} failed` : 'all passed');
process.exitCode = failures ? 1 : 0;
