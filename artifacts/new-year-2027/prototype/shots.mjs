// Screenshots of the prototype for the design docs: calendar stages (PC and phone), the gift
// sheet, the home catch and the snowy room. One Firefox session (it is slow to start).
//   node artifacts/new-year-2027/prototype/shots.mjs
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const DIR = path.resolve('artifacts/new-year-2027');
const OUT = path.join(DIR, 'shots');
mkdirSync(OUT, { recursive: true });
const URL = pathToFileURL(path.join(DIR, 'prototype/index.html')).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const errors = [];
const page = await browser.newPage();
await page.setViewport({ width: 1400, height: 900 });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(URL + '#calendar', { waitUntil: 'domcontentloaded', timeout: 120000 });
await sleep(2500);

const clipOf = async (sel) =>
  page.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
  }, sel);
const shot = async (name, sel) => {
  await page.screenshot({ path: `${OUT}/${name}.png`, clip: await clipOf(sel) });
  log('shot', name);
};

const setDay = async (iso) => {
  await page.evaluate((iso) => {
    const START = Date.parse('2026-11-15T12:00:00+03:00');
    const r = document.getElementById('cal-range');
    r.value = String(Math.round((Date.parse(iso + 'T12:00:00+03:00') - START) / 86400000));
    r.dispatchEvent(new Event('input'));
  }, iso);
  await sleep(1200);
};

for (const device of ['pc', 'phone']) {
  await page.click(`[data-device="${device}"]`);
  await page.click('[data-screen="home"]');
  for (const [iso, name] of [
    ['2026-11-19', '01-cap-snow'],
    ['2026-12-01', '03-winter'],
    ['2026-12-04', '04-title'],
    ['2026-12-07', '05-first-snow'],
    ['2026-12-10', '06-flakes'],
    ['2026-12-13', '07-chain'],
    ['2026-12-15', '08-tree'],
    ['2026-12-17', '09-toys'],
    ['2026-12-19', '10-room-snow'],
    ['2026-12-24', '11-gifts'],
    ['2026-12-29', '12-full'],
    ['2026-12-31', '13-event'],
  ]) {
    if (device === 'phone' && !['06-flakes', '08-tree', '12-full'].includes(name)) continue;
    await setDay(iso);
    if (name === '04-title') await sleep(4500);
    await shot(`home-${device}-${name}`, '#cal-device');
  }
}
await page.click('[data-device="pc"]');
for (const [scr, iso, name] of [
  ['worlds', '2026-12-29', 'worlds-12-full'],
  ['room', '2026-12-10', 'room-06-flakes'],
  ['room', '2026-12-29', 'room-12-full'],
]) {
  await page.click(`[data-screen="${scr}"]`);
  await setDay(iso);
  await shot(name, '#cal-device');
}

await page.goto(URL + '#gift', { waitUntil: 'domcontentloaded', timeout: 120000 });
await sleep(2500);
await shot('gift-sheet', '#gift-sheet');
await shot('gift-boards', '#gift-boards');

await page.goto(URL + '#home-event', { waitUntil: 'domcontentloaded', timeout: 120000 });
await sleep(4000);
await shot('event-home-start', '#ev-device');

await page.goto(URL + '#room-event', { waitUntil: 'domcontentloaded', timeout: 120000 });
await sleep(3000);
await shot('event-room-mid', '#room-device');
await page.click('[data-rsize="small"]');
await sleep(2500);
await shot('event-room-small', '#room-device');

await page.goto(URL + '#flow', { waitUntil: 'domcontentloaded', timeout: 120000 });
await sleep(3500);
await shot('flows', '#view-flow .big-wrap');

console.log(errors.length ? 'ERRORS\n' + errors.join('\n') : 'no page errors');
await browser.close();
