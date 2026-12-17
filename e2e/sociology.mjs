// «Социология» → «Активность» in the admin screen: only the admin reads it; day, week and all time
// with the arrows; a chart's tooltip and table view. Needs its own server whose ADMINS has the
// admin's name, best over a copy of a database with some history:
//   PORT=8162 DATA_DIR=<dir> ADMINS=socboss npm run server
//   BASE=http://localhost:8162/ ADMIN=socboss node e2e/sociology.mjs
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8162/';
const ADMIN = process.env.ADMIN ?? 'socboss';
const OUT = 'e2e/out/sociology';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c, w) => (c ? log('  ok', w) : (failures++, log('  FAIL', w)));
const PASS = 'secret-pass-123';

const account = async (name) => {
  let r = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password: PASS }) });
  if (!r.ok) r = await fetch(`${BASE}api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: PASS }) });
  return r.json();
};
const api = (s, path) => fetch(`${BASE}api${path}`, { headers: { authorization: `Bearer ${s.token}` } });
const boss = await account(ADMIN);
const pl = await account(`socpl_${Math.random().toString(36).slice(2, 7)}`);
check((await api(pl, '/admin/sociology/activity?period=week')).status === 403, 'a player may not read it');
check((await api(boss, '/admin/sociology/activity?period=year')).status === 400, 'an unknown period is refused');
const week = await (await api(boss, '/admin/sociology/activity?period=week')).json();
check(week.days.length === 7 && week.prev && week.now && typeof week.now.players === 'number', 'week: 7 days, totals and the week before');
const all = await (await api(boss, '/admin/sociology/activity?period=all')).json();
check(all.prev === null && all.days.length >= 1 && all.from === all.firstDay, 'all time: from the first day, no comparison');
for (const kind of ['rooms', 'social']) check((await api(pl, `/admin/sociology/${kind}?period=week`)).status === 403, `${kind}: a player may not read it`);
const roomsAll = await (await api(boss, '/admin/sociology/rooms?period=all')).json();
check(Array.isArray(roomsAll.top) && typeof roomsAll.access.link === 'number' && roomsAll.days.length >= 1, 'rooms: top, access, days');
const socialAll = await (await api(boss, '/admin/sociology/social?period=all')).json();
check(Array.isArray(socialAll.temperaments) && Array.isArray(socialAll.badges) && typeof socialAll.now.matias === 'number', 'social: temperaments, badges, totals');
log('  rooms all time: top', roomsAll.top.length, 'guests', roomsAll.now.guests, '· social: matias', socialAll.now.matias, 'badges', socialAll.now.badges);
log('  all time:', all.from, '..', all.to, 'players', all.now.players, 'accounts', all.now.registered);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADLESS === '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1366, height: 1000 });
const URL_ = `${BASE}?e2e=1`;
const fail = async (e) => {
  await page.screenshot({ path: `${OUT}/0-fail.png` });
  throw e;
};
const ready = () => page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
const clickText = (sel, text) => page.evaluate((s, t) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t).click(), sel, text);
const shot = async (name) => {
  const card = await page.$('.card.worlds');
  await (card ?? page).screenshot({ path: `${OUT}/${name}.png` });
};

try {
  await page.goto(URL_);
  await ready();
  await page.evaluate(() => localStorage.clear());
  await page.goto(URL_);
  await ready();
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) === 'auth') {
    await page.type('input[autocomplete="username"]', ADMIN);
    await page.type('input[type="password"]', PASS);
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(() => window.__antiVoid?.backend.get() && !['boot', 'connecting', 'auth'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 }).catch(fail);
  await page.evaluate(() => localStorage.setItem(`anti-void.tutorial.${window.__antiVoid.backend.get().account.id}`, 'done'));
  await page.goto(URL_);
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 }).catch(fail);
  await page.evaluate(() => window.__antiVoid.openAdmin());
  await page.waitForFunction(() => [...document.querySelectorAll('.segmented button')].some((b) => b.textContent === 'Социология'), { timeout: 20000 }).catch(fail);
  const first = await page.evaluate(() => document.querySelector('.segmented button')?.textContent);
  check(first === 'Социология', '«Социология» is the first tab');
  await clickText('.segmented button', 'Социология');
  await page.waitForSelector('.soc-tiles', { timeout: 20000 }).catch(fail);
  await sleep(800);
  check((await page.$$('.chart svg')).length === 5, 'five charts drawn');
  const wide = await page.evaluate(() => document.querySelector('.card.worlds').getBoundingClientRect().width);
  check(wide > 1000, `the window is wider (${Math.round(wide)} px)`);
  await shot('1-week');

  // The week before (more history in a copied database).
  await page.click('.soc-nav button[aria-label="Раньше"]');
  await sleep(1200);
  await shot('2-week-before');

  // Hover a bar of «Игроки по дням».
  const plot = await page.$$('.chart-plot');
  const box = await plot[1].boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6);
  await sleep(300);
  check(!!(await page.$('.chart-tip')), 'a tooltip under the pointer');
  await shot('3-tooltip');

  // The table view.
  await page.evaluate(() => document.querySelectorAll('.chart-switch')[1].click());
  await sleep(300);
  check(!!(await page.$('.chart-table table')), 'the table view');
  await page.evaluate(() => document.querySelectorAll('.chart-switch')[1].click());

  await clickText('.segmented button', 'День');
  await sleep(1200);
  check((await page.$$('.chart svg')).length === 5, 'day: charts drawn');
  await clickText('.soc-mini button', 'Среднее');
  await sleep(300);
  await shot('4-day');

  await clickText('.segmented button', 'Всё время');
  await sleep(1200);
  check(!(await page.$('.soc-nav')), 'all time: no arrows');
  await shot('5-all');

  await clickText('.soc > .segmented button', 'Сабспейсы');
  await page.waitForSelector('.soc-top', { timeout: 20000 }).catch(fail);
  await sleep(800);
  check((await page.$$('.soc-hbar')).length === 5, 'rooms: five access bars');
  await clickText('.soc-mini button', 'Время');
  await sleep(300);
  await shot('7-rooms');
  await clickText('.soc > .segmented button', 'Общение и творчество');
  await page.waitForFunction(() => document.body.innerText.includes('Темпераменты новых Матий'), { timeout: 20000 }).catch(fail);
  await sleep(800);
  check((await page.$$('.chart svg')).length === 3, 'social: three charts by day');
  await shot('8-social');
  await clickText('.soc > .segmented button', 'Топы');
  await page.waitForSelector('.soc-tops', { timeout: 20000 }).catch(fail);
  await sleep(800);
  check((await page.$$('.soc-tops > .chart')).length === 4, 'tops: four cards');
  const tops = await (await api(boss, '/admin/sociology/tops?period=all')).json();
  check(!tops.tops.game.some((x) => x.username === ADMIN || x.username === 'cereteel'), 'tops: no admin, no guide');
  check(Object.values(tops.tops).every((l) => l.length <= 10), 'tops: at most 10 each');
  await clickText('.segmented button', 'Всё время');
  await sleep(1000);
  await shot('9-tops');
  await page.evaluate(() => [...document.querySelectorAll('.soc-tops .soc-mini button')].find((b) => b.textContent === 'Гости').click());
  await sleep(300);
  await shot('10-tops-guests');
  await clickText('.soc > .segmented button', 'Активность');
  await sleep(800);

  // A phone-sized window: one column.
  await page.setViewport({ width: 400, height: 900 });
  await sleep(600);
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.soc-charts')).gridTemplateColumns.split(' ').length);
  check(cols === 1, 'narrow: charts in one column');
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'narrow: no sideways scroll');
  await page.screenshot({ path: `${OUT}/6-phone.png`, fullPage: true });
} finally {
  await browser.close();
}
log(failures ? `${failures} FAILED` : 'all ok');
process.exit(failures ? 1 : 0);
