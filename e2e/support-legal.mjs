// The receipt's texts: anti-void.ru/oferta opens «Оферта» over the receipt without an account (for ЮKassa's
// moderator), the window switches to «Возврат» (/refund), «Закрыть» leaves /support; the receipt's links open
// them, the browser's «Назад» closes the window and «Вперёд» opens it again; «Контакты» has no address.
//   PORT=8151 DATA_DIR=<empty dir> STATIC_DIR=<built client> SUPPORT_DEMO=1 node <built server.mjs>
//   BASE=http://localhost:8151/ node e2e/support-legal.mjs        HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = (process.env.BASE ?? 'http://localhost:8151/').replace(/\/$/, '');
const OUT = 'e2e/out/support-legal';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
const errors = [];
const state = (page) =>
  page.evaluate(() => ({
    path: location.pathname,
    receipt: !!document.querySelector('.sup-receipt'),
    doc: document.querySelector('.sup-doc-body .h3')?.textContent ?? null,
  }));
const pressIn = (page, scope, text) =>
  page.evaluate(
    (s, tx) => {
      const b = [...document.querySelectorAll(`${s} button`)].find((e) => e.textContent.trim() === tx);
      if (!b) throw new Error(`no button «${tx}» in ${s}`);
      b.click();
    },
    scope,
    text,
  );

try {
  for (const p of ['oferta', 'refund', 'privacy']) {
    const r = await fetch(`${BASE}/${p}/`, { redirect: 'manual' });
    check(r.status === 301 && r.headers.get('location') === `/${p}`, `/${p}/ goes to /${p} (${r.status})`);
    const ok = await fetch(`${BASE}/${p}`);
    check(ok.status === 200 && (await ok.text()).includes('<div id="root"'), `/${p} serves the game`);
  }

  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 860 });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/oferta?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForSelector('.sup-doc-body', { timeout: 120000 });
  await sleep(1500);
  let s = await state(page);
  check(s.receipt && s.doc === 'Оферта' && s.path === '/oferta', `/oferta: «Оферта» over the receipt without an account (${JSON.stringify(s)})`);
  const text = await page.$eval('.sup-doc-body', (e) => e.textContent);
  check(text.includes('645007789191') && text.includes('Стикер поддержки') && !/[—–]/.test(text), 'the offer names the seller and the product, no long dashes');
  await page.screenshot({ path: `${OUT}/oferta.png` });
  const onServer = (await (await fetch(`${BASE}/api/support/wall`)).json()).stickers.length;
  const shown = await page.$$eval('.sup-sticker:not(.sup-placing)', (l) => l.length);
  check(shown === onServer, `a visitor sees the server's wall, no demo stickers (${shown} shown, ${onServer} on the server)`);

  await pressIn(page, '.sup-doc', 'Возврат');
  await sleep(500);
  s = await state(page);
  check(s.doc === 'Возврат' && s.path === '/refund', `the tab «Возврат» goes to /refund (${JSON.stringify(s)})`);
  await page.screenshot({ path: `${OUT}/refund.png` });

  await pressIn(page, '.sup-doc', 'Закрыть');
  await sleep(600);
  s = await state(page);
  check(s.receipt && !s.doc && s.path === '/support', `«Закрыть» leaves the receipt at /support (${JSON.stringify(s)})`);

  await pressIn(page, '.sup-links', 'Конфиденциальность');
  await sleep(600);
  s = await state(page);
  check(s.doc === 'Конфиденциальность' && s.path === '/privacy', `the receipt's link opens /privacy (${JSON.stringify(s)})`);
  await page.screenshot({ path: `${OUT}/privacy.png` });
  await page.goBack();
  await sleep(800);
  s = await state(page);
  check(s.receipt && !s.doc && s.path === '/support', `the browser's «Назад» closes the window, the receipt stays (${JSON.stringify(s)})`);
  await page.goForward();
  await sleep(800);
  s = await state(page);
  check(s.doc === 'Конфиденциальность' && s.path === '/privacy', `«Вперёд» opens it again (${JSON.stringify(s)})`);

  await pressIn(page, '.sup-doc', 'Контакты');
  await sleep(800);
  s = await state(page);
  const mail = await page.$eval('.sup-doc-body a[href^="mailto:"]', (a) => a.getAttribute('href')).catch(() => '');
  check(s.doc === 'Контакты' && s.path === '/support' && mail === 'mailto:faygooich@gmail.com', `«Контакты»: the mail, no address of its own (${JSON.stringify(s)})`);
  await page.screenshot({ path: `${OUT}/contacts.png` });
  await page.keyboard.press('Escape');
  await sleep(600);
  s = await state(page);
  check(s.receipt && !s.doc, `Esc closes the window only (${JSON.stringify(s)})`);

  await page.evaluate(() => [...document.querySelectorAll('.sup-back button')][0].click());
  await sleep(800);
  s = await state(page);
  check(!s.receipt && s.path === '/', `the receipt's «Назад» closes it all (${JSON.stringify(s)})`);
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
if (errors.length) {
  failures++;
  log('page errors:', errors.join(' | '));
}
await browser.close();
log(failures ? `FAILED (${failures})` : 'OK');
process.exit(failures ? 1 : 0);
