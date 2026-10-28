// F1 and the guestbook: once the book was opened and closed, hiding the interface (F1) and
// bringing it back must not open it again; and F1 with the book open keeps it open.
// Needs a server with a fresh DATA_DIR:
//   npm run build && PORT=8092 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8092/ node e2e/guestbook-f1.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8092/';
const OUT = process.env.OUT ?? 'e2e/out/guestbook-f1';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

const waitScreen = (page, name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
/** The book's dialog is on screen. */
const bookOpen = (page) => page.evaluate(() => document.body.innerText.includes('Оставить запись'));

async function scenario() {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => log('PAGEERROR', e.message));

  await page.goto(`${BASE}?e2e=1`);
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `gbf1_${Math.random().toString(36).slice(2, 6)}`);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  });
  await page.evaluate(() => window.__antiVoid.createSubspace('Дом', `f1_${Math.random().toString(36).slice(2, 6)}`, null));
  await waitScreen(page, 'game');
  await sleep(1500);
  await page.evaluate(() => {
    window.__antiVoid.screen.get().session.client.updateSettings({ guestbookEnabled: true });
    window.__antiVoid.game.placeGuestbook('Книга');
  });
  await sleep(1000);

  // Up to the book, E, then Esc.
  await page.evaluate(() => {
    const app = window.__antiVoid;
    const book = app.screen.get().session.client.state.subspace.objects.find((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
    app.game.teleport(book.position.x + 0.7, book.position.z + 0.7);
  });
  await sleep(500);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.body.innerText.includes('Оставить запись'), { timeout: 20000 });
  check(true, 'E opens the book');
  await page.keyboard.press('Escape');
  await sleep(600);
  check(!(await bookOpen(page)), 'Esc closes it');

  // Away from the book, so nothing but F1 could open it.
  await page.evaluate(() => window.__antiVoid.game.teleport(0, 0));
  await sleep(500);
  for (let i = 1; i <= 3; i++) {
    await page.keyboard.press('F1');
    await sleep(600);
    const hidden = !(await page.$('.hud-br'));
    check(hidden && !(await bookOpen(page)), `F1 #${i}: interface hidden, the book stays closed`);
    if (i === 1) await page.screenshot({ path: `${OUT}/hidden.png` });
    await page.keyboard.press('F1');
    await sleep(600);
    check(!!(await page.$('.hud-br')) && !(await bookOpen(page)), `F1 #${i}: interface back, the book stays closed`);
  }
  await page.screenshot({ path: `${OUT}/back.png` });

  // F1 with the book open: the book stays.
  await page.evaluate(() => {
    const app = window.__antiVoid;
    const book = app.screen.get().session.client.state.subspace.objects.find((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
    app.game.teleport(book.position.x + 0.7, book.position.z + 0.7);
  });
  await sleep(1200); // the server lets the book be asked for once a second
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.body.innerText.includes('Оставить запись'), { timeout: 20000 });
  await page.keyboard.press('F1');
  await sleep(600);
  check(await bookOpen(page), 'F1 with the book open leaves it open');
  await page.keyboard.press('Escape');
  await sleep(600);
  await page.keyboard.press('F1');
  await sleep(600);
  check(!(await bookOpen(page)), 'closed after that, F1 does not bring it back');
}

try {
  await scenario();
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);
