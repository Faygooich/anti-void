// Guestbook entries show their author's profile avatar with its frame, live: Ася has a round
// picture of her own and a big frame, Боря only a frame (his Матия's face under it), Вика
// nothing (her Матия's face). A newcomer opens the main-page book and the room's one; then Вика
// sets a picture, and her old entry shows it on the next opening.
// Needs a server with a fresh DATA_DIR:
//   npm run build && PORT=8093 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8093/ node e2e/gb-avatars.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8093/';
const OUT = process.env.OUT ?? 'e2e/out/gb-avatars';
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

async function newPage(name, width = 1280) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height: 800 });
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

async function signUp(page, username, matia, hue) {
  await page.goto(url());
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(
    async (name, hue) => {
      const a = window.__antiVoid;
      a.createMatia({ kind: 'home' });
      await new Promise((res) => setTimeout(res, 400));
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = `hsl(${hue} 70% 55%)`;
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
    },
    matia,
    hue,
  );
}

/** Sets the profile's own picture (a striped square) and/or a frame (a ring with a clear middle). */
async function setLooks(page, username, { picture, frame }) {
  const ok = await page.evaluate(
    async (username, picture, frame) => {
      const a = window.__antiVoid;
      const draw = async (size, paint) => {
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        paint(c.getContext('2d'), size);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        return (await a.persistence.assets.importFile(new File([blob], 'p.png', { type: 'image/png' }), 'p.png', 'image')).id;
      };
      const view = await a.loadProfile(username);
      const p = view.profile;
      if (picture) {
        const asset = await draw(300, (g, s) => {
          for (let i = 0; i < 6; i++) {
            g.fillStyle = i % 2 ? '#ffcf3f' : '#3f6fff';
            g.fillRect((i * s) / 6, 0, s / 6, s);
          }
          g.fillStyle = '#111';
          g.font = 'bold 120px sans-serif';
          g.fillText('★', 90, 190);
        });
        p.avatar = { ...p.avatar, asset, shape: picture.shape, zoom: 1, x: 0, y: 0, pixelated: false };
      }
      if (frame) {
        const asset = await draw(400, (g, s) => {
          g.strokeStyle = '#d33';
          g.lineWidth = 46;
          g.setLineDash([30, 14]);
          g.strokeRect(30, 30, s - 60, s - 60);
        });
        p.frame = { ...p.frame, asset, scale: frame.scale, pixelated: false };
      }
      return !!(await a.saveProfile(p));
    },
    username,
    picture ?? null,
    frame ?? null,
  );
  if (!ok) throw new Error(`saving ${username}'s profile failed`);
}

async function visit(page, handle) {
  await page.evaluate((h) => window.__antiVoid.visit(h), handle);
  await waitScreen(page, 'game');
  await sleep(1500);
}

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

/** What each entry's avatar shows: its own picture, the Матия's face or the old portrait, the shape, a frame. */
const avatars = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.gb-entry')].map((e) => {
      const name = e.querySelector('strong')?.textContent ?? '';
      const box = e.querySelector('.gb-avatar');
      const loaded = (img) => !!img && img.complete && img.naturalWidth > 0;
      const own = box?.querySelector('.pf-avatar-clip > img');
      const face = box?.querySelector('.pf-avatar-matia img');
      const frame = box?.querySelector('.pf-frame');
      const r = box?.getBoundingClientRect();
      return {
        name,
        shows: !box ? 'old' : loaded(own) ? 'own' : loaded(face) ? 'face' : 'nothing',
        shape: box?.dataset.shape ?? null,
        frame: loaded(frame),
        size: r ? Math.round(r.width) : 0,
        margin: box ? getComputedStyle(box).marginLeft : '',
      };
    }),
  );

const byName = (seen) => Object.fromEntries(seen.map((s) => [s.name, s]));

async function expectLooks(page, where, vikaOwn) {
  await page.waitForFunction(() => document.querySelectorAll('.gb-entry').length >= 3, { timeout: 20000 });
  await sleep(4000);
  const seen = await avatars(page);
  log(`   ${where}:`, JSON.stringify(seen));
  const s = byName(seen);
  check(s['Ася']?.shows === 'own' && s['Ася'].shape === 'circle' && s['Ася'].frame, `${where}: Ася - her round picture with the frame`);
  check(s['Боря']?.shows === 'face' && s['Боря'].frame, `${where}: Боря - his Матия's face with the frame`);
  check(s['Вика']?.shows === (vikaOwn ? 'own' : 'face') && !s['Вика'].frame, `${where}: Вика - ${vikaOwn ? 'her new picture' : "her Матия's face"}, no frame`);
  check(seen.every((x) => x.size === 56), `${where}: every avatar is 56 px`);
  check(parseFloat(s['Ася']?.margin) > 10 && parseFloat(s['Вика']?.margin) === 0, `${where}: room kept for a frame only where there is one`);
}

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 5);
  const owner = await newPage('owner');
  await signUp(owner, `host_${sfx}`, 'Хозяйка', 30);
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

  const guests = [
    { name: 'Ася', hue: 200, looks: { picture: { shape: 'circle' }, frame: { scale: 1.6 } } },
    { name: 'Боря', hue: 120, looks: { frame: { scale: 1.2 } } },
    { name: 'Вика', hue: 300, looks: null },
  ];
  let vika = null;
  for (const [i, guest] of guests.entries()) {
    const g = await newPage(`guest${i}`);
    const username = `g${i}_${sfx}`;
    await signUp(g, username, guest.name, guest.hue);
    if (guest.looks) await setLooks(g, username, guest.looks);
    await visit(g, handle);
    await openBook(g);
    if (i === 0) check(!(await g.evaluate(() => document.body.innerText.includes('Портрет моей Матии'))), 'the form has no «Портрет моей Матии» any more');
    await g.type('.dialog textarea', `Привет от ${guest.name}`);
    await clickText(g, 'Оставить запись');
    await waitText(g, 'Спасибо! Запись в книге.', 30000);
    await g.keyboard.press('Escape');
    await g.evaluate(() => window.__antiVoid.leaveGame());
    await waitScreen(g, 'worlds');
    await g.evaluate(() => window.__antiVoid.openGuestbook());
    await waitText(g, 'Оставьте след');
    await g.waitForSelector('textarea', { timeout: 20000 });
    await g.type('textarea', `И на главной - ${guest.name}`);
    await clickText(g, 'Оставить запись');
    await waitText(g, 'Спасибо! Запись в книге.', 30000);
    if (guest.name === 'Вика') vika = { page: g, username };
    else await g.close();
    log('signed:', guest.name);
  }

  log('== a newcomer opens the main-page book');
  const reader = await newPage('reader');
  await signUp(reader, `reader_${sfx}`, 'Читатель', 60);
  await reader.evaluate(() => window.__antiVoid.openGuestbook());
  await waitText(reader, 'Оставьте след');
  await expectLooks(reader, 'main book', false);
  await reader.screenshot({ path: `${OUT}/main-book.png` });

  log('== the room book');
  await visit(reader, handle);
  await openBook(reader);
  await expectLooks(reader, 'room book', false);
  await reader.screenshot({ path: `${OUT}/room-book.png` });
  await reader.keyboard.press('Escape');
  await reader.evaluate(() => window.__antiVoid.leaveGame());
  await waitScreen(reader, 'worlds');

  log('== Вика sets a picture; her old entry shows it');
  await setLooks(vika.page, vika.username, { picture: { shape: 'square' } });
  await reader.evaluate(() => window.__antiVoid.home());
  await sleep(500);
  await reader.evaluate(() => window.__antiVoid.openGuestbook());
  await waitText(reader, 'Оставьте след');
  await expectLooks(reader, 'main book again', true);
  await reader.screenshot({ path: `${OUT}/main-book-live.png` });

  log('== on a phone');
  const phone = await newPage('phone', 390);
  await phone.goto(url());
  await waitScreen(phone, 'auth');
  await phone.evaluate((u) => window.__antiVoid.authenticate('login', u, 'secret-pass'), `reader_${sfx}`);
  await waitScreen(phone, 'home');
  await phone.evaluate(() => window.__antiVoid.openGuestbook());
  await waitText(phone, 'Оставьте след');
  await expectLooks(phone, 'phone', true);
  check(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone: nothing sticks out sideways');
  await phone.evaluate(() => document.querySelector('.gb-entry')?.scrollIntoView({ block: 'start' }));
  await sleep(500);
  await phone.screenshot({ path: `${OUT}/phone.png` });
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
