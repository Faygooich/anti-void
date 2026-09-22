// Screenshots of calm, settled states (after the float-in animations finished).
import puppeteer from 'puppeteer-core';
const BASE = process.env.BASE ?? 'http://localhost:8090/';
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: true, protocol: 'webDriverBiDi' });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (t) => page.evaluate((t) => [...document.querySelectorAll('button')].filter((b) => b.textContent.includes(t)).sort((a, b) => a.textContent.length - b.textContent.length)[0].click(), t);
await page.goto(BASE + '?e2e=1');
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 30000 });
await click('Создать Матию'); await sleep(1500);
await click('Дальше: характер'); await sleep(2000);
await page.screenshot({ path: 'e2e/out/v-character.png' });
await browser.close();
