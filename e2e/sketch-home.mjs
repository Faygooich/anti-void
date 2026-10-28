// The home screen drawn from the author's template («мой шаблон меню.ai»): Inter text, Buccaneer
// headings and Матия names, flat hand-drawn outlines (data-sk elements, see src/ui/sketch/surfaces.ts). Screenshots in e2e/out/sketch-home, side by
// side with the template when it is rendered next to them; fails on a page error, a missing font or
// a missing outline.
// Uses the Pages edition: npx vite --mode pages --port 5191 --host 127.0.0.1
//   BASE=http://127.0.0.1:5191/ node e2e/sketch-home.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5191/';
const OUT = 'e2e/out/sketch-home';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const fail = (msg) => {
  console.error('FAIL', msg);
  failed = true;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.setViewport({ width: 1920, height: 1080 });
await page.goto(BASE);
await page.waitForSelector('.home-matia', { timeout: 90000 });
await sleep(3500);
await page.screenshot({ path: `${OUT}/home-news-open.png` });

// Close the news card: the corner button is what the template shows.
await page.click('.whats-new-x').catch(() => undefined);
await sleep(1200);
await page.screenshot({ path: `${OUT}/home.png` });

// The same, three times larger, to see the lines: the chip, the buttons, the corner pill.
await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: 3 });
await sleep(800);
await page.screenshot({ path: `${OUT}/zoom-buttons.png`, clip: { x: 790, y: 525, width: 340, height: 215 } });
await page.screenshot({ path: `${OUT}/zoom-corner.png`, clip: { x: 1780, y: 5, width: 135, height: 60 } });
// Hover darkens the line; keyboard focus draws a ring; the outline follows a phone-sized screen.
await page.hover('.btn-big:not(.btn-primary)');
await sleep(600);
await page.screenshot({ path: `${OUT}/zoom-hover.png`, clip: { x: 790, y: 585, width: 340, height: 85 } });
await page.mouse.move(10, 500);
await page.evaluate(() => document.querySelector('.matia-chip')?.focus());
await page.keyboard.press('Tab');
await sleep(500);
await page.screenshot({ path: `${OUT}/zoom-focus.png`, clip: { x: 790, y: 505, width: 340, height: 85 } });
await page.setViewport({ width: 390, height: 844 });
await sleep(900);
await page.screenshot({ path: `${OUT}/phone.png` });
await page.setViewport({ width: 1920, height: 1080 });

const info = await page.evaluate(async () => {
  await document.fonts.ready;
  const font = (el) => getComputedStyle(document.querySelector(el)).fontFamily;
  return {
    outlines: document.querySelectorAll('[data-sk="1"]').length,
    emptyOutlines: [...document.querySelectorAll('[data-sk="1"]')].filter((e) => !e.getAttribute('style')?.includes('--sk-fill-mask')).length,
    loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
    title: font('.title'),
    button: font('.btn-big'),
    name: font('.matia-name'),
  };
});
log(JSON.stringify(info));
if (info.outlines < 3) fail(`expected outlines on the chip and both buttons, found ${info.outlines}`);
if (info.emptyOutlines) fail(`${info.emptyOutlines} outlined elements have no shape`);
if (!info.loaded.some((f) => f.includes('Buccaneer'))) fail('Buccaneer Cyr did not load');
if (!info.loaded.some((f) => f.includes('Inter'))) fail('Inter did not load');
if (errors.length) fail(`page errors: ${errors.join(' | ')}`);

await browser.close();
if (failed) process.exitCode = 1;
else log('OK');
