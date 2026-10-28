// Where everything of the home screen sits, against the author's template («мой шаблон меню.ai», a
// 1920×1080 artboard): boxes, gaps and sizes, as differences in pixels. Prints a table and writes the
// screenshot to e2e/out/sketch-home-layout; fails when something is further off than TOLERANCE.
// (A staff account's links row has one more link than the template's; the row is then compared by width.)
// The template shows the server edition for @faygooich with a Матия called Фейга, the news card
// closed and the guestbook below the buttons, so that is what is measured. Needs the local server:
//   PORT=8081 DATA_DIR=<dir> npm run server
//   DEV_API=http://127.0.0.1:8081 npx vite --port 5193 --host 127.0.0.1
//   BASE=http://127.0.0.1:5193/ node e2e/sketch-home-layout.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5193/';
const TOLERANCE = Number(process.env.TOLERANCE ?? 2.5);
const OUT = 'e2e/out/sketch-home-layout';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Measured off the artboard (PDF points = pixels). Boxes are [left, top, right, bottom].
const T = {
  matiaFeet: 287.2,
  title: [803.0, 396.2, 1117.0, 457.8],
  chip: [860.2, 460.3, 1059.5, 497.8],
  chipAvatar: [877.0, 466.0, 902.2, 492.2],
  chipText: [911.7, 469.4, 1043.5, 486.9],
  primary: [799.9, 515.7, 1120.5, 571.8],
  secondary: [799.9, 589.7, 1120.6, 645.5],
  links: [847.0, 662.9, 1072.9, 680.1],
  card: [799.4, 696.9, 1120.4, 878.1],
  cardTitle: [912.9, 706.8, 1007.2, 722.7],
  news: [1804.1, 15.8, 1904.2, 52.9],
  newsText: [1818.4, 25.3, 1889.6, 42.5],
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: 1920, height: 1080 });
// matiaClock only exposes the Матия's controller (feet and head positions), at practically normal speed.
await page.goto(`${BASE}?e2e=1&matiaClock=1.001`);
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 90000 });
const login = await page.evaluate(() => window.__antiVoid.authenticate('login', 'faygooich', 'secret-pass'));
if (login) {
  const reg = await page.evaluate(() => window.__antiVoid.authenticate('register', 'faygooich', 'secret-pass'));
  if (reg) throw new Error(`could not log in or register: ${JSON.stringify(reg)}`);
}
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 40000 });
const named = await page.evaluate(() => window.__antiVoid.character.get()?.name);
if (named !== 'Фейга') {
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((r) => setTimeout(r, 500));
    await a.finishMatia({ ...a.screen.get().character, name: 'Фейга' }, { kind: 'home' });
  });
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 20000 });
}
await page.waitForSelector('.gb-preview', { timeout: 30000 });
await sleep(3500);
await page.click('.whats-new-x').catch(() => undefined);
await sleep(1500);

const G = await page.evaluate(() => {
  const box = (r) => [r.left, r.top, r.right, r.bottom];
  const rect = (sel) => box(document.querySelector(sel).getBoundingClientRect());
  /** What the eye reads: the union of an element's text (and, for `extra`, the icons) — not its padding. */
  const ink = (root, extra, skip) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let u = null;
    const add = (r) => {
      if (!r.width && !r.height) return;
      u = u ? [Math.min(u[0], r.left), Math.min(u[1], r.top), Math.max(u[2], r.right), Math.max(u[3], r.bottom)] : [r.left, r.top, r.right, r.bottom];
    };
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.trim() || (skip && n.parentElement.closest(skip))) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      add(range.getBoundingClientRect());
    }
    if (extra) for (const e of root.querySelectorAll(extra)) add(e.getBoundingClientRect());
    return u;
  };
  const c = window.__homeMatia;
  const feet = c.screenOf(c.renderer.handles().footL);
  const chipEl = document.querySelector('.matia-chip');
  const chipInk = ink(chipEl, 'svg:not(.sk)', '.matia-chip-avatar');
  const own = [...chipEl.querySelectorAll('.matia-chip-avatar')].map((e) => e.getBoundingClientRect())[0];
  return {
    matiaFeet: feet.y,
    title: ink(document.querySelector('.title')),
    chip: rect('.matia-chip'),
    chipAvatar: box(own),
    // The template's text starts after the swatch: skip the swatch's own letter.
    chipText: chipInk,
    primary: rect('.btn-big.btn-primary'),
    secondary: rect('.btn-big:not(.btn-primary)'),
    // "Клавиши - English - @nick": the template's row has no staff link, and so a staff account's is cut short.
    links: (() => {
      const items = [...document.querySelector('.home .row-wrap').children].slice(0, 5).map((e) => ink(e));
      const box = [Math.min(...items.map((i) => i[0])), Math.min(...items.map((i) => i[1])), Math.max(...items.map((i) => i[2])), Math.max(...items.map((i) => i[3]))];
      const staff = document.querySelector('.home .row-wrap').children.length > 5;
      return staff ? [box[0] - (box[0] + box[2]) / 2 + 960, box[1], box[2] - (box[0] + box[2]) / 2 + 960, box[3]] : box;
    })(),
    card: rect('.gb-preview'),
    cardTitle: ink(document.querySelector('.gb-preview-title')),
    news: rect('.whats-new-btn'),
    newsText: ink(document.querySelector('.whats-new-btn')),
  };
});

let worst = 0;
const f = (v) => v.toFixed(1).padStart(7);
console.log('element        edge   game  template  diff');
for (const [name, want] of Object.entries(T)) {
  const got = G[name];
  if (typeof want === 'number') {
    const d = got - want;
    worst = Math.max(worst, Math.abs(d));
    console.log(`${name.padEnd(14)} y    ${f(got)} ${f(want)} ${f(d)}${Math.abs(d) > TOLERANCE ? '  <<<' : ''}`);
    continue;
  }
  want.forEach((w, i) => {
    const d = got[i] - w;
    // Text boxes differ by font metrics: only their horizontal centre and the box's middle are compared.
    const isText = /Text|title|links/.test(name) && name !== 'title' ? true : name === 'title' || name === 'cardTitle';
    if (isText && (i === 1 || i === 3)) return;
    worst = Math.max(worst, Math.abs(d));
    console.log(`${name.padEnd(14)} ${['left', 'top', 'right', 'bottom'][i].padEnd(6)} ${f(got[i])} ${f(w)} ${f(d)}${Math.abs(d) > TOLERANCE ? '  <<<' : ''}`);
  });
  if (/Text|title|links/.test(name)) {
    const dm = (got[1] + got[3]) / 2 - (want[1] + want[3]) / 2;
    worst = Math.max(worst, Math.abs(dm));
    console.log(`${name.padEnd(14)} midY   ${f((got[1] + got[3]) / 2)} ${f((want[1] + want[3]) / 2)} ${f(dm)}${Math.abs(dm) > TOLERANCE ? '  <<<' : ''}`);
  }
}
await page.screenshot({ path: `${OUT}/home.png` });
// Three times larger: the outlines of the column, to see that no two are alike.
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 3 });
await sleep(800);
await page.screenshot({ path: `${OUT}/zoom.png`, clip: { x: 780, y: 450, width: 360, height: 440 } });
// Smaller screens: the column must fit (no scrolling) on a laptop and on a phone.
for (const [w, h, label] of [[1366, 768, 'laptop'], [390, 844, 'phone']]) {
  await page.setViewport({ width: w, height: h });
  await sleep(1200);
  const room = await page.evaluate(() => {
    const el = document.querySelector('.screen');
    return { scroll: el.scrollHeight, shown: el.clientHeight };
  });
  console.log(`${label} ${w}x${h}: content ${room.scroll}px in ${room.shown}px${room.scroll > room.shown + 1 ? '  <<< scrolls' : ''}`);
  await page.screenshot({ path: `${OUT}/${label}.png` });
}
await browser.close();
if (errors.length) console.error('page errors:', errors.join(' | '));
console.log(`worst difference ${worst.toFixed(1)} px (tolerance ${TOLERANCE})`);
if (worst > TOLERANCE || errors.length) process.exitCode = 1;
