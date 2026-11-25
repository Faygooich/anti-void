// The gifts that come alive on the home screen in the event are as big as the pile before it.
//   BASE=http://127.0.0.1:5202/ node e2e/ny-gift-size.mjs   (with a server: the live gifts need an account)
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5202/';
const OUT = 'e2e/out/ny-gift-size';
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: process.env.HEADED !== '1', protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
await page.goto(`${BASE}?e2e=1&t=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => ['auth', 'home'].includes(window.__antiVoid?.screen.get().name), { timeout: 180000 });
const r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-1'), `gsize${Date.now() % 100000}`);
if (r) throw new Error(JSON.stringify(r));
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await page.evaluate(() => document.querySelector('.season-dev button')?.textContent.trim() === 'Свернуть' && document.querySelector('.season-dev button').click());
await sleep(8000);
await page.screenshot({ path: `${OUT}/event-live.png` });
// the pile before the event, on this device's clock
await page.goto(`${BASE}?e2e=1&seasonAt=2026-12-28T12:00`, { waitUntil: 'domcontentloaded', timeout: 180000 });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
await sleep(1500);
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Нет')?.click());
await sleep(3000);
await page.screenshot({ path: `${OUT}/before-pile.png` });
await browser.close();
console.log('shots in', OUT);
