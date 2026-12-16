// «Расширение памяти» (/space), the demo: the receipt prints with the memory meter, the slider picks 1-5 steps and
// the lines, the discount and the total follow it, «Оплатить» stamps it «Оплачено» (no money: the demo), the
// offer opens over it; a computer and a phone.
// Uses the Pages edition: npx vite --mode pages --port 5231 --host 127.0.0.1
//   BASE=http://127.0.0.1:5231/ node e2e/space-menu.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = process.env.OUT ?? 'e2e/out/space-menu';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  if (!ok) failed += 1;
  log(ok ? 'ok  ' : 'FAIL', what);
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
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));

const read = () =>
  page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    return {
      open: !!q('.spc'),
      big: q('.spc .sup-price')?.textContent.trim(),
      rows: [...document.querySelectorAll('.spc .sup-rows .sup-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()),
      total: q('.spc .sup-total-sum')?.textContent.trim(),
      pay: q('.spc .sup-next')?.textContent.trim(),
      meter: q('.spc-meter-label')?.textContent.replace(/\s+/g, ' ').trim(),
      stamp: !!q('.spc-stamp'),
    };
  });
const slide = (v) =>
  page.evaluate((x) => {
    const r = document.querySelector('.spc input[type="range"]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(r, String(x));
    r.dispatchEvent(new Event('input', { bubbles: true }));
  }, v);

for (const vp of [
  { name: 'pc', width: 1280, height: 900 },
  { name: 'phone', width: 390, height: 844 },
]) {
  await page.setViewport({ width: vp.width, height: vp.height });
  await page.goto(`${BASE}?space&e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 }).catch((e) => log('goto:', e.message));
  await page.waitForSelector('.spc .sup-total-sum', { timeout: 120000 });
  await sleep(2200);
  let s = await read();
  log(vp.name, JSON.stringify(s));
  check(s.big === 'до 400 МБ' && s.rows.length === 1 && s.total.startsWith('100'), `${vp.name}: one step by default, 400 МБ for 100 ₽`);
  await page.screenshot({ path: `${OUT}/${vp.name}-1.png`, fullPage: true });

  await slide(3);
  await sleep(700);
  s = await read();
  log(vp.name, JSON.stringify(s));
  check(s.big === 'до 600 МБ' && s.rows.length === 4 && s.rows[3].includes('-10%') && s.total.startsWith('450'), `${vp.name}: 3 steps, -10%, 450 ₽`);
  await page.screenshot({ path: `${OUT}/${vp.name}-3.png`, fullPage: true });

  await slide(5);
  await sleep(700);
  s = await read();
  check(s.big === 'до 800 МБ' && s.total.replace(/\s/g, '').startsWith('1080'), `${vp.name}: 5 steps, 1080 ₽ (${s.total})`);

  await page.evaluate(() => document.querySelector('.spc .sup-next').click());
  await sleep(3000);
  s = await read();
  log(vp.name, JSON.stringify(s));
  check(s.stamp && s.big === 'до 800 МБ', `${vp.name}: paid, stamped, the paid order stays on the receipt`);
  await page.screenshot({ path: `${OUT}/${vp.name}-paid.png`, fullPage: true });

  // «Расширить ещё»: the next steps start at the sixth.
  await page.evaluate(() => [...document.querySelectorAll('.spc .link-btn')].find((b) => b.textContent.includes('ещё'))?.click());
  await sleep(900);
  s = await read();
  check(s.rows[0]?.includes('ступень 6') && s.big === 'до 900 МБ', `${vp.name}: again, from step 6 (${s.rows[0]})`);

  await page.evaluate(() => [...document.querySelectorAll('.spc .sup-links .link-btn')][0].click());
  await sleep(900);
  const doc = await page.evaluate(() => (document.querySelector('.sup-doc-body')?.textContent ?? '').replace(/\s/g, ' '));
  check(doc.includes('Расширение памяти') && doc.includes('43 800'), `${vp.name}: the offer opens over the receipt with the storage prices`);
  await page.screenshot({ path: `${OUT}/${vp.name}-oferta.png` });
}

check(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
await browser.close();
log(failed ? `${failed} FAILED` : 'all ok');
process.exit(failed ? 1 : 0);
