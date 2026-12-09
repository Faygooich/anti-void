// The admin's notifications on the home screen: the «#?!» circle beside the tutorial's cap, its unread
// count, the pill under the pointer and the list.   (dev site on 5173)  node e2e/notices.mjs   HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const OUT = 'e2e/out/notices';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c, w) => (c ? log('  ok', w) : (failures++, log('  FAIL', w)));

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
await page.setViewport({ width: 1366, height: 800 });

const user = `ntc_${Math.random().toString(36).slice(2, 7)}`;
const reg = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: user, password: 'secret-pass-123' }) });
const session = await reg.json();
check(reg.ok, `registered @${user}`);
const URL_ = `${BASE}?e2e=1&notices=demo`;
await page.goto(URL_);
await page.evaluate((s) => localStorage.setItem('anti-void.session', JSON.stringify(s)), session);

const home = async (tut) => {
  await page.goto(URL_);
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) === 'auth') {
    await page.type('input[autocomplete="username"]', user);
    await page.type('input[type="password"]', 'secret-pass-123');
    await page.keyboard.press('Enter');
  }
  await page.waitForFunction(() => window.__antiVoid.backend.get(), { timeout: 30000 });
  await page.evaluate((tut) => {
    const id = window.__antiVoid.backend.get().account.id;
    localStorage.setItem(`anti-void.tutorial.${id}`, tut);
    localStorage.removeItem(`anti-void.noticesRead.${id}`);
  }, tut);
  await page.goto(URL_);
  await page.waitForFunction(() => document.querySelector('.notice-circle'), { timeout: 60000 });
  await page.mouse.move(700, 500);
  await sleep(1200);
};
const corner = (name) => page.screenshot({ path: `${OUT}/${name}.png`, clip: { x: 0, y: 0, width: 300, height: 70 } });

// Tutorial not gone through: the cap first, «#?!» right of it.
await home('declined');
const pos = await page.evaluate(() => {
  const r = (q) => document.querySelector(q)?.getBoundingClientRect().toJSON();
  return { cap: r('.tut-cap-circle'), n: r('.notice-circle'), count: document.querySelector('.notice-count')?.textContent };
});
check(pos.cap && pos.n.left > pos.cap.right, '«#?!» stands right of the cap');
check(pos.count === '4', `the count reads 4 (${pos.count})`);
const badge = await page.evaluate(() => {
  const c = document.querySelector('.notice-circle').getBoundingClientRect(), b = document.querySelector('.notice-count').getBoundingClientRect();
  return { dx: b.right - c.right, dy: b.bottom - c.bottom };
});
check(Math.abs(badge.dx - 4) < 1.5 && Math.abs(badge.dy - 4) < 1.5, `the count sits on the bottom-right corner (${JSON.stringify(badge)})`);
await page.screenshot({ path: `${OUT}/0-home.png` });
await corner('1-with-tutorial');
await page.hover('.notice-circle');
await sleep(700);
await corner('2-hover-notices');
await page.hover('.tut-cap-circle');
await sleep(700);
await corner('3-hover-cap');
// The list drops out of the circle, beside the cap too.
await page.click('.notice-circle');
await sleep(700);
const drop = await page.evaluate(() => {
  const c = document.querySelector('.notice-circle').getBoundingClientRect(), p = document.querySelector('.notice-pop')?.getBoundingClientRect();
  return p && { dx: p.left - c.left, dy: p.top - c.bottom, pill: c.width };
});
check(drop && Math.abs(drop.dx) < 1 && drop.dy > 0 && drop.dy < 14, `the list hangs under the circle (${JSON.stringify(drop)})`);
check(drop && drop.pill > 60, 'the circle stays a pill while the list is open');
await page.mouse.move(1000, 700);
await sleep(300);
await page.screenshot({ path: `${OUT}/5a-drop-with-tutorial.png`, clip: { x: 0, y: 0, width: 420, height: 560 } });
await page.mouse.click(700, 650);
await sleep(600);
check(!(await page.$('.notice-pop')), 'a click elsewhere closes the list');

// Gone through: only «#?!», in the corner itself.
await home('done');
check(!(await page.$('.tut-cap-circle')), 'no cap after the tutorial');
await corner('4-alone');
await page.click('.notice-circle');
await sleep(900);
await page.screenshot({ path: `${OUT}/5-list.png` });
check(!(await page.$('.notice-count')), 'the count is gone once opened');
const links = await page.evaluate(() => [...document.querySelectorAll('.notice-list a.notice-url')].map((a) => [a.textContent, a.href, a.target]));
log(JSON.stringify(links));
check(links.length === 2 && links[0][1] === 'https://t.me/antivoid_game' && links[1][0] === 'boosty.to/antivoid' && links.every((l) => l[2] === '_blank'), 'web addresses are links, the dot after one is not');
const look = await page.evaluate(() => {
  const a = document.querySelector('.notice-list a.notice-url'), b = document.querySelector('.notice-list .at-link:not(.notice-url)');
  const s = (el, p) => ({ deco: getComputedStyle(el).textDecorationLine, mask: getComputedStyle(el, '::after').maskImage?.slice(0, 30), h: getComputedStyle(el, '::after').height });
  return { url: s(a), at: s(b) };
});
log(JSON.stringify(look));
check(look.url.deco === 'none' && look.url.mask === look.at.mask, 'a web address has the same wave as an @name, no underline');
const mentions = await page.evaluate(() => document.querySelectorAll('.notice-list .at-link:not(.notice-url)').length);
check(mentions === 2, '@names are still links');
await page.hover('.notice-list a.notice-url');
await sleep(400);
await page.screenshot({ path: `${OUT}/5b-list-link-hover.png`, clip: { x: 0, y: 0, width: 420, height: 560 } });
await page.keyboard.press('Escape');
await sleep(800);
check(!(await page.$('.notice-pop')), 'Escape closes the list');
const left = await page.evaluate(() => document.querySelectorAll('.notice-circle').length);
check(left === 1, 'the circle stays while notifications are live');
await corner('6-read');

await browser.close();
process.exit(failures ? 1 : 0);
