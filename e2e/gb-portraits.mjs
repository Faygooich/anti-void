// Guestbook portraits load for everyone: three guests sign a subspace's book and the main-page
// one with their Матия's portrait, then a newcomer (empty browser cache) opens both books and
// every portrait must show — not the first letter, and not some other entry's picture.
// Needs a server with a fresh DATA_DIR:
//   npm run build && PORT=8092 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8092/ node e2e/gb-portraits.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8092/';
const OUT = process.env.OUT ?? 'e2e/out/gb-portraits';
mkdirSync(OUT, { recursive: true });
const url = () => `${BASE}?e2e=1`;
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

async function newPage(name) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => log(`[${name}] PAGEERROR`, e.message));
  return page;
}

const waitScreen = (page, name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const waitText = (page, text, timeout = 20000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);

async function clickText(page, text) {
  await page.waitForFunction((t) => [...document.querySelectorAll('button')].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 20000 }, text);
  await page.evaluate((t) => {
    const els = [...document.querySelectorAll('button')].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
    els.sort((a, b) => a.textContent.length - b.textContent.length);
    els[0].click();
  }, text);
  await sleep(250);
}

async function signUp(page, username, matia) {
  await page.goto(url());
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async (name) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    // A head of its own colour, so every portrait is a different picture.
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = `hsl(${Math.floor(Math.random() * 360)} 70% 55%)`;
    g.beginPath();
    g.arc(64, 64, 56, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = 'bold 60px sans-serif';
    g.fillText(name[0], 44, 84);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const head = (await a.persistence.assets.importFile(new File([blob], 'head.png', { type: 'image/png' }), 'head.png', 'image')).id;
    const ch = a.screen.get().character;
    const part = ch.parts.head;
    const parts = { ...ch.parts, head: { ...part, mirrorOf: null, sprite: { ...part.sprite, assetId: head, frameCount: 1, frameWidth: 128, frameHeight: 128 } } };
    await a.finishMatia({ ...ch, name, parts }, { kind: 'home' });
  }, matia);
}

async function visit(page, handle) {
  await page.evaluate((h) => window.__antiVoid.visit(h), handle);
  await waitScreen(page, 'game');
  await sleep(1500);
}

/** Walks up to the room's book and presses E. */
async function openBook(page) {
  await page.evaluate(() => {
    const app = window.__antiVoid;
    const book = app.screen.get().session.client.state.subspace.objects.find((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
    app.game.teleport(book.position.x + 0.7, book.position.z + 0.7);
  });
  await sleep(500);
  await page.keyboard.press('KeyE');
  await waitText(page, 'Оставить запись');
}

/** What the portraits in the open book show: a loaded picture (by its blob), a letter, or a broken image. */
const portraits = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.gb-entry')].map((e) => {
      const img = e.querySelector('.gb-portrait img');
      const name = e.querySelector('strong')?.textContent ?? '';
      if (!img) return { name, shown: 'letter' };
      return { name, shown: img.complete && img.naturalWidth > 0 ? 'picture' : 'broken', src: img.getAttribute('src') };
    }),
  );

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 5);
  const owner = await newPage('owner');
  await signUp(owner, `host_${sfx}`, 'Хозяйка');
  await owner.evaluate(() => window.__antiVoid.createSubspace('Дом', `dom_${Math.random().toString(36).slice(2, 6)}`, null));
  await waitScreen(owner, 'game');
  await sleep(1500);
  const handle = await owner.evaluate(() => window.__antiVoid.screen.get().session.client.room.get().handle);
  await owner.evaluate(() => {
    window.__antiVoid.screen.get().session.client.updateSettings({ guestbookEnabled: true });
    window.__antiVoid.game.placeGuestbook('Книга');
  });
  await sleep(1000);
  log('room', handle);

  const names = ['Ася', 'Боря', 'Вика'];
  for (const [i, name] of names.entries()) {
    const g = await newPage(`guest${i}`);
    await signUp(g, `g${i}_${sfx}`, name);
    await visit(g, handle);
    log('  in the room:', name);
    await openBook(g).catch(async (e) => {
      await g.screenshot({ path: `${OUT}/fail-open-${i}.png` });
      throw e;
    });
    await g.type('.dialog textarea', `Привет от ${name}`);
    await clickText(g, 'Оставить запись');
    await waitText(g, 'Спасибо! Запись в книге.', 30000);
    await g.keyboard.press('Escape');
    // And the main page's book.
    await g.evaluate(() => window.__antiVoid.leaveGame());
    await waitScreen(g, 'worlds');
    await g.evaluate(() => window.__antiVoid.openGuestbook());
    await waitText(g, 'Оставьте след');
    await g.waitForSelector('textarea', { timeout: 20000 });
    await g.type('textarea', `И на главной — ${name}`);
    await clickText(g, 'Оставить запись');
    await waitText(g, 'Спасибо! Запись в книге.', 30000);
    await g.close();
    log('signed:', name);
  }

  log('== a newcomer with an empty cache opens the main-page book');
  const reader = await newPage('reader');
  await signUp(reader, `reader_${sfx}`, 'Читатель');
  await reader.evaluate(() => window.__antiVoid.openGuestbook());
  await waitText(reader, 'Оставьте след');
  await sleep(4000);
  let seen = await portraits(reader);
  log('   main book:', JSON.stringify(seen.map((p) => `${p.name}:${p.shown}`)));
  await reader.screenshot({ path: `${OUT}/main-book.png` });
  check(seen.length === 3 && seen.every((p) => p.shown === 'picture'), 'every portrait in the main-page book shows');
  check(new Set(seen.map((p) => p.src)).size === seen.length, 'each entry shows its own picture');

  log('== and the room book (its own copies of the portraits)');
  await visit(reader, handle);
  await openBook(reader);
  await sleep(4000);
  seen = await portraits(reader);
  log('   room book:', JSON.stringify(seen.map((p) => `${p.name}:${p.shown}`)));
  await reader.screenshot({ path: `${OUT}/room-book.png` });
  check(seen.length === 3 && seen.every((p) => p.shown === 'picture'), 'every portrait in the room book shows');
  check(new Set(seen.map((p) => p.src)).size === seen.length, 'each entry shows its own picture');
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
