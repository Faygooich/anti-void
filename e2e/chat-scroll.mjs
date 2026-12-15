// The chat left scrolled up stays where it is: the arrow with the number of new messages, no fading,
// the number on «Чат» of a phone on its side, and the small chat of the editor. Shots: e2e/out/chat-*.png.
//   (server + vite)  BASE=http://localhost:5173/ node e2e/chat-scroll.mjs      HEADED=1 to watch, ONLY=pc|phone
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const OUT = 'e2e/out';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PASSWORD = 'secret-pass-123';
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
};

const launch = (touch) =>
  puppeteer.launch({
    browser: 'firefox',
    executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
    headless: process.env.HEADED !== '1',
    protocol: 'webDriverBiDi',
    args: ['-remote-allow-system-access'],
    extraPrefsFirefox: touch ? { 'ui.primaryPointerCapabilities': 1, 'ui.allPointerCapabilities': 1 } : {},
    timeout: 400000,
    protocolTimeout: 400000,
  });

/** A page in a room of its own with a fresh account. */
async function enter(browser, w, h) {
  const user = `chat_${Math.random().toString(36).slice(2, 7)}`;
  await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: user, password: PASSWORD }) });
  const page = await browser.newPage();
  page.on('pageerror', (e) => {
    failures++;
    log('  PAGE ERROR', e.message);
  });
  await page.setViewport({ width: w, height: h });
  await page.goto(`${BASE}?e2e=1`, { timeout: 300000 });
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 200000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'auth') await page.evaluate(() => window.__antiVoid.logout());
  await sleep(500);
  const err = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), user, PASSWORD);
  if (err) throw new Error(JSON.stringify(err));
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 30000 });
  await sleep(1500);
  await page.evaluate(() => [...document.querySelectorAll('.tut-invite button')].at(-1)?.click());
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((r) => setTimeout(r, 500));
    await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
  await page.evaluate(() => window.__antiVoid.createSubspace('Чат', `chat${Math.random().toString(36).slice(2, 8)}`, null));
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 120000 });
  await sleep(3000);
  return page;
}

/** Lines as others would say them; `system` puts service lines instead. */
const say = (page, n, system = false) =>
  page.evaluate(
    (count, sys) => {
      const chat = window.__antiVoid.game.stores.chat;
      window.__said ??= 0;
      for (let i = 0; i < count; i++) {
        const k = ++window.__said;
        const line = sys
          ? { id: `t${k}`, kind: 'system', system: 'left', name: '', username: '', authorId: '', text: `@guest${k}`, at: Date.now() }
          : { id: `t${k}`, kind: 'chat', name: k % 2 ? 'Рыжик' : 'Соня', username: k % 2 ? 'ryzhik' : 'sonya', authorId: `other${k % 2}`, text: `сообщение номер ${k}${k % 5 === 0 ? ' - а это подлиннее, чтобы строка переносилась на вторую' : ''}`, at: Date.now() };
        chat.update((list) => [...list, line].slice(-100));
      }
    },
    n,
    system,
  );

/** Where the log stands: the first line in sight, its offset, how far the end is, the arrow and its number. */
const state = (page, sel = '.chat-log') =>
  page.evaluate((s) => {
    const el = document.querySelector(s);
    const box = el.getBoundingClientRect();
    const rows = [...el.querySelectorAll('[data-line]')];
    const row = rows.find((r) => r.getBoundingClientRect().bottom > box.top + 1);
    const down = document.querySelector('.chat-down');
    return {
      first: row?.dataset.line ?? null,
      top: row ? Math.round(row.getBoundingClientRect().top - box.top) : 0,
      tops: Object.fromEntries(rows.map((r) => [r.dataset.line, Math.round(r.getBoundingClientRect().top - box.top)])),
      below: Math.round(el.scrollHeight - el.scrollTop - el.clientHeight),
      arrow: !!down,
      count: down?.querySelector('.chat-count')?.textContent ?? '',
      quiet: document.querySelector('.chat')?.dataset.quiet ?? null,
      badge: document.querySelector('.chat-open .chat-count')?.textContent ?? '',
    };
  }, sel);

/** The reader scrolls `px` up from the end. */
const scrollUp = async (page, px, sel = '.chat-log') => {
  await page.evaluate((s, d) => {
    const el = document.querySelector(s);
    el.scrollTop = el.scrollHeight - el.clientHeight - d;
  }, sel, px);
  await sleep(300);
};

/** The line that was first in sight stands where it stood. */
const same = (a, b) => Math.abs(b.tops[a.first] - a.top) <= 1;
const click = (page, sel) => page.evaluate((s) => document.querySelector(s).click(), sel);

async function pc() {
  log('PC');
  const browser = await launch(false);
  try {
    const page = await enter(browser, 1366, 768);
    await say(page, 30);
    await sleep(400);
    let s = await state(page);
    check(s.below <= 2 && !s.arrow, `at the end the log follows (below ${s.below})`);

    await scrollUp(page, 150);
    const left = await state(page);
    check(!left.arrow, 'scrolled up with nothing new: no arrow');
    await say(page, 1, true);
    await sleep(300);
    s = await state(page);
    check(same(left, s) && s.arrow && s.count === '', `a service line: stays put, arrow without a number (${s.count})`);
    await say(page, 3);
    await sleep(300);
    s = await state(page);
    check(same(left, s) && s.arrow && s.count === '3', `3 messages: stays put, arrow says ${s.count}`);
    await sleep(9500);
    s = await state(page);
    check(s.quiet === 'false', 'scrolled up, the chat does not fade');
    await page.screenshot({ path: `${OUT}/chat-pc-arrow.png` });
    await page.screenshot({ path: `${OUT}/chat-pc-arrow-crop.png`, clip: { x: 0, y: 500, width: 420, height: 268 } });

    await say(page, 80);
    await sleep(400);
    s = await state(page);
    check(s.arrow && s.count === '83', `past the 100 kept lines the oldest go, the number is ${s.count}`);
    check(same(left, s), `and the line read stays put (${left.first}/${left.top} -> ${s.tops[left.first]})`);

    const before = Number(s.count);
    await page.evaluate(() => (document.querySelector('.chat-log').scrollTop += 600));
    await sleep(300);
    s = await state(page);
    check(Number(s.count) < before, `scrolling towards the end the number goes down (${before} -> ${s.count})`);

    await click(page, '.chat-down');
    await sleep(1200);
    s = await state(page);
    check(s.below <= 2 && !s.arrow, `the arrow goes to the end (below ${s.below})`);
    await sleep(9000);
    s = await state(page);
    check(s.quiet === 'true', 'back at the end the chat fades again');

    // With the field open: the arrow keeps the focus, one's own message goes to the end.
    await click(page, '.chat-open');
    await page.waitForSelector('.chat-input');
    await scrollUp(page, 120);
    await say(page, 2);
    await sleep(300);
    const box = await page.$('.chat-down');
    await box.click();
    await sleep(1200);
    s = await state(page);
    check(!s.arrow && !!(await page.$('.chat-input')), 'with the field open the arrow leaves it open');
    await scrollUp(page, 200);
    await page.focus('.chat-input');
    await page.keyboard.type('мой ответ');
    await page.keyboard.press('Enter');
    await sleep(1200);
    s = await state(page);
    check(s.below <= 2 && !s.arrow, `one's own message takes the log to the end (below ${s.below})`);

    // «Музыка» and the editor take the panel off the page: the place is still there after.
    await scrollUp(page, 150);
    const kept = await state(page);
    await page.keyboard.press('F6');
    await page.waitForSelector('.editor-chat .draw-chat-btn', { timeout: 20000 });
    await sleep(800);
    await click(page, '.draw-chat-btn');
    await page.waitForSelector('.draw-chat-panel');
    await sleep(600);
    await say(page, 4);
    await sleep(300);
    let e = await state(page, '.draw-chat-log');
    check(e.below <= 2 && !e.arrow, `the editor's chat follows at the end (below ${e.below})`);
    await scrollUp(page, 100, '.draw-chat-log');
    const eLeft = await state(page, '.draw-chat-log');
    await say(page, 3);
    await sleep(300);
    e = await state(page, '.draw-chat-log');
    check(same(eLeft, e) && e.count === '3', `the editor's chat stays put too, arrow says ${e.count}`);
    await page.screenshot({ path: `${OUT}/chat-pc-editor.png` });
    await click(page, '.draw-chat-btn');
    await sleep(400);
    let badge = await page.evaluate(() => document.querySelector('.draw-chat-count')?.textContent ?? '');
    check(badge === '3', `closed while scrolled up, the button keeps ${badge}`);
    await click(page, '.draw-chat-btn');
    await sleep(600);
    e = await state(page, '.draw-chat-log');
    check(same(eLeft, e) && e.arrow, `opened again it stands where it was left (${eLeft.first}/${eLeft.top} -> ${e.tops[eLeft.first]})`);
    await click(page, '.draw-chat-btn');
    await page.keyboard.press('F6');
    await page.waitForSelector('.chat-log', { timeout: 20000 });
    await sleep(800);
    s = await state(page);
    check(same(kept, s) && s.arrow, `out of the editor the room chat is where it was left (${kept.first}/${kept.top} -> ${s.tops[kept.first]})`);
  } finally {
    await browser.close();
  }
}

async function phone() {
  log('Phone on its side');
  const browser = await launch(true);
  try {
    const page = await enter(browser, 844, 390);
    await say(page, 20);
    await sleep(500);
    let s = await state(page);
    check(s.below <= 2 && !s.arrow && !s.badge, `the folded card shows the latest (below ${s.below})`);
    await click(page, '.chat-open');
    await sleep(800);
    s = await state(page);
    check(s.below <= 2 && !s.arrow, `opened it is at the end (below ${s.below})`);
    await scrollUp(page, 120);
    const left = await state(page);
    await say(page, 5);
    await sleep(400);
    s = await state(page);
    check(same(left, s) && s.count === '5', `stays put, arrow says ${s.count}`);
    const round = await page.$eval('.chat-down', (b) => [b.offsetWidth, b.offsetHeight]);
    check(round[0] === round[1], `the arrow is round (${round.join('x')})`);
    await page.screenshot({ path: `${OUT}/chat-phone-arrow.png` });
    await click(page, '.chat-open');
    await sleep(600);
    s = await state(page);
    check(s.below <= 2 && !s.arrow && s.badge === '5', `closed: latest lines, «Чат» says ${s.badge}`);
    await say(page, 2);
    await sleep(400);
    s = await state(page);
    check(s.below <= 2 && s.badge === '7', `two more while closed: «Чат» says ${s.badge}`);
    await page.screenshot({ path: `${OUT}/chat-phone-closed.png` });
    await click(page, '.chat-open');
    await sleep(800);
    s = await state(page);
    check(same(left, s) && s.count === '7' && !s.badge, `opened again it stands where it was left, arrow says ${s.count}`);
    await click(page, '.chat-down');
    await sleep(1200);
    s = await state(page);
    check(s.below <= 2 && !s.arrow, `the arrow goes to the end (below ${s.below})`);
    await click(page, '.chat-open');
    await sleep(600);
    check((await state(page)).badge === '', 'closed at the end: no number on «Чат»');
  } finally {
    await browser.close();
  }
}

const only = process.env.ONLY;
if (only !== 'phone') await pc();
if (only !== 'pc') await phone();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);
