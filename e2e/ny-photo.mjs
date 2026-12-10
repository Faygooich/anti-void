// The New Year group photo, end to end on a fresh local server whose season clock is moved:
//   npm run build:server
//   PORT=8141 DATA_DIR=<empty dir> SEASON_SHIFT=2027-01-01T12:00 node dist-server/server.mjs
//   DEV_API=http://localhost:8141 npx vite --port 5199 --strictPort --host 127.0.0.1
//   BASE=http://127.0.0.1:5199/ HEADED=1 node e2e/ny-photo.mjs
// Phase 1 (the photo open): the room @novyy_god_podgotovka is made, the admin and a second player
// (@photo_bob, through the API) get the badge «2027»; bob stands on the photo; the admin opens it
// from the home circle, chooses the camera, stands, drags herself and a hand; the server keeps both
// rows apart; the same on a phone; the badge's card shows the area with the button.
// Phase 2 (PHASE=2, the server restarted with SEASON_SHIFT=2027-01-05T00:10 on the same DATA_DIR):
// the circle is gone, the admin's home draws the final picture, the badge shows it.
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5199/';
const API = process.env.API ?? 'http://localhost:8141/api';
const PHASE = process.env.PHASE ?? '1';
const OUT = 'e2e/out/ny-photo';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};

const call = async (path, init = {}, token) => {
  const r = await fetch(API + path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 240000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
  if (m.text().includes('[photo]')) log('page:', m.text().slice(0, 300));
});
const waitScreen = (n, timeout = 60000) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout }, n);
const token = () => page.evaluate(() => window.__antiVoid.backend.get().token);

async function signIn() {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => ['auth', 'home'].includes(window.__antiVoid?.screen.get().name), { timeout: 120000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) === 'auth') {
    let r = await page.evaluate(() => window.__antiVoid.authenticate('register', 'faygooich', 'secret-pass', 18, true));
    if (r?.error === 'auth_usernameTaken') r = await page.evaluate(() => window.__antiVoid.authenticate('login', 'faygooich', 'secret-pass', 18, true));
    if (r) throw new Error(`sign in: ${JSON.stringify(r)}`);
  }
  await waitScreen('home');
  // award scenes out of the way
  for (let i = 0; i < 8 && (await page.$('.baward')); i++) {
    await page.click('.baward');
    await sleep(2500);
  }
  await page.evaluate(() => window.__antiVoid.closeProfile?.());
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
}

async function dismissAwards() {
  await sleep(2500);
  for (let i = 0; i < 8 && (await page.$('.baward')); i++) {
    await page.click('.baward').catch(() => undefined);
    await sleep(2500);
  }
  await page.evaluate(() => window.__antiVoid.closeProfile?.());
  await page.evaluate(() => document.querySelector('.whats-new-x')?.click());
}

async function openPhoto(name) {
  await dismissAwards();
  await page.waitForSelector('.photo-circle', { timeout: 30000 });
  await sleep(2000);
  // (the circles settle in a row as they come; the one before opens over it under the pointer)
  await page.$eval('.photo-circle', (e) => e.click());
  await page.waitForSelector('.photo-window', { timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('.photo-message'), { timeout: 90000 }).catch(() => undefined);
  await sleep(4000);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

try {
  if (PHASE === '1') {
    await signIn();
    // The admin's Матия and the room @novyy_god_podgotovka.
    await page.evaluate(async () => {
      const a = window.__antiVoid;
      a.createMatia({ kind: 'home' });
      await new Promise((res) => setTimeout(res, 400));
      await a.finishMatia({ ...a.screen.get().character, name: 'Админ' }, { kind: 'home' });
    });
    await waitScreen('home');
    const made = await page.evaluate(() => window.__antiVoid.createSubspace('Новый год', 'novyy_god_podgotovka', null));
    log('room', made ?? 'made');
    if (!made) {
      await waitScreen('game').catch(() => undefined);
      await sleep(3000);
    }
    await page.evaluate(() => window.__antiVoid.leaveGame?.());
    await sleep(1500);
    await page.evaluate(() => window.__antiVoid.screen.set({ name: 'home' }));
    await waitScreen('home');
    const admin = await token();
    const matia = await page.evaluate(() => window.__antiVoid.character.get());

    // A second player through the API, with the badge and a Матия on the photo.
    let bob = await call('/auth/register', { method: 'POST', body: JSON.stringify({ consent: 1, username: 'photo_bob', password: 'secret-pass' }) });
    if (bob.status !== 200) bob = await call('/auth/login', { method: 'POST', body: JSON.stringify({ username: 'photo_bob', password: 'secret-pass' }) });
    const bt = bob.body.token;
    const bobMatia = { ...matia, id: 'm_bob_1', name: 'Боб' };
    log('bob matia', (await call(`/matias/${bobMatia.id}`, { method: 'PUT', body: JSON.stringify({ character: bobMatia }) }, bt)).status);
    for (const u of ['faygooich', 'photo_bob']) log('grant', u, (await call('/admin/badges/ny2027/grant', { method: 'POST', body: JSON.stringify({ username: u, on: true }) }, admin)).status);

    const st = await call('/event/ny2027/photo', {}, bt);
    check(st.status === 200 && st.body.scene, 'the room was copied by itself (the photo is open)');
    check(st.body.member === true, 'bob is a member');
    const pose = { armR: 2.2, armRBend: 0.4, headRot: 0.3 };
    const put = await call('/event/ny2027/photo/me', { method: 'PUT', body: JSON.stringify({ characterId: bobMatia.id, x: -1.2, z: 0.5, facing: -1, pose, baseVersion: null }) }, bt);
    check(put.status === 200 && put.body.version === 1, 'bob stands on the photo');
    const again = await call('/event/ny2027/photo/me', { method: 'PUT', body: JSON.stringify({ characterId: bobMatia.id, x: 3, z: 0.5, facing: -1, pose, baseVersion: null }) }, bt);
    check(again.status === 409 && again.body.error === 'photo_conflict', 'a stale version is refused');
    const off = await call('/event/ny2027/photo/me', { method: 'PUT', body: JSON.stringify({ characterId: bobMatia.id, x: 99, z: 0, facing: 1, pose: {}, baseVersion: 1 }) }, bt);
    check(off.status === 400 && off.body.error === 'photo_offFloor', 'off the floor is refused');

    // The admin: the home circle opens the editor.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitScreen('home', 120000);
    await sleep(1500);
    await page.screenshot({ path: `${OUT}/1-home-circle.png` });
    await openPhoto('2-editor-open');
    // choose the camera (admin) and keep it
    const btn = (text) => page.evaluate((t) => [...document.querySelectorAll('.photo-window button')].find((b) => b.textContent.trim() === t)?.click() ?? false, text);
    await btn('Выбрать камеру');
    await sleep(800);
    const frame = await page.$eval('.photo-frame', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    log('frame', JSON.stringify(frame), 'ratio', (frame.w / frame.h).toFixed(3));
    check(Math.abs(frame.w / frame.h - 1.5) < 0.01, 'the frame is 3:2');
    await page.mouse.move(frame.x + frame.w / 2, frame.y + frame.h / 2);
    await page.mouse.down();
    await page.mouse.move(frame.x + frame.w / 2 + 80, frame.y + frame.h / 2 + 30, { steps: 8 });
    await page.mouse.up();
    await sleep(1000);
    await btn('Запомнить камеру');
    await sleep(1500);
    const cam = await call('/event/ny2027/photo', {}, admin);
    check(!!cam.body.scene?.camera, 'the camera is kept on the server');
    // then a camera that shows the whole empty room from the south, at eye level
    await call('/event/ny2027/photo/camera', { method: 'PUT', body: JSON.stringify({ pos: { x: 0, y: 2.6, z: 9 }, target: { x: 0, y: 0.9, z: 0 }, fov: 40 }) }, admin);
    // the admin's browser draws the backdrop for the new camera by itself; the editor then shows it flat
    const drawn = await page.waitForSelector('.photo-backdrop', { timeout: 120000 }).then(() => true, () => false);
    check(drawn, 'the backdrop is drawn by the admin\'s browser and shown');
    await page.waitForFunction(() => !document.querySelector('.photo-message'), { timeout: 30000 }).catch(() => undefined);
    await sleep(1500);
    const bd = await call('/event/ny2027/photo', {}, admin);
    check(!!bd.body.scene?.backdrop?.image && bd.body.scene.backdrop.light?.ambient?.length === 3, 'the server keeps the backdrop and its light');
    check((await page.$$eval('.photo-window canvas', (c) => c.length)) === 1, 'one canvas in the editor (only the Матии over the picture)');
    // stand on the photo
    await btn('Встать на фото');
    await sleep(2500);
    await page.screenshot({ path: `${OUT}/3-standing.png` });
    // drag her by the body
    const hips = await page.evaluate(() => {
      const h = document.querySelector('.photo-handle-headTop').getBoundingClientRect();
      const f = document.querySelector('.photo-handle-footL').getBoundingClientRect();
      return { x: (h.x + f.x) / 2 + 22, y: (h.y + f.y) / 2 + 22 };
    });
    await page.mouse.move(hips.x, hips.y);
    await page.mouse.down();
    await page.mouse.move(hips.x + 120, hips.y + 40, { steps: 10 });
    await page.mouse.up();
    await sleep(1200);
    // raise the right hand
    const hand = await page.$eval('.photo-handle-handR', (e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    await page.mouse.move(hand.x, hand.y);
    await page.mouse.down();
    await page.mouse.move(hand.x + 30, hand.y - 90, { steps: 10 });
    await page.mouse.up();
    await sleep(2000);
    await page.screenshot({ path: `${OUT}/4-posed.png` });
    const after = await call('/event/ny2027/photo', {}, admin);
    const me = after.body.entries?.find((e) => e.username === 'faygooich');
    const them = after.body.entries?.find((e) => e.username === 'photo_bob');
    log('me', JSON.stringify(me && { x: me.x, z: me.z, v: me.version, armR: me.pose.armR }));
    check(me && me.version >= 2 && Math.abs(me.pose.armR) > 0.3, 'her move and pose are saved');
    check(them && them.x === -1.2 && them.version === 1, 'bob is untouched');
    check(after.body.entries.length === 2, 'two Матии, one each');
    await btn('Отразить');
    await sleep(1500);
    await btn('Готово');
    await sleep(500);

    // On a phone: the same frame.
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitScreen('home', 120000);
    await sleep(1500);
    await page.screenshot({ path: `${OUT}/5-phone-home.png` });
    check((await page.$$eval('canvas', (cs) => cs.filter((c) => c.getBoundingClientRect().left < -1000).length)) === 0, 'nothing of the photo is drawn off screen behind the home');
    await openPhoto('6-phone-editor');
    const pf = await page.$eval('.photo-frame', (e) => e.getBoundingClientRect().width / e.getBoundingClientRect().height);
    check(Math.abs(pf - 1.5) < 0.01, 'the phone frame is 3:2 as well');
    await page.evaluate(() => [...document.querySelectorAll('.photo-window button')].find((b) => b.textContent.trim() === 'Готово')?.click());
    await page.setViewport({ width: 1280, height: 800 });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitScreen('home', 120000);

    // The badge's card: the area with the button.
    await page.evaluate(() => window.__antiVoid.openProfile('faygooich'));
    await page.waitForSelector('.bplate-slot[data-badge-pin="ny2027"]', { timeout: 20000 });
    await sleep(1000);
    await page.click('.bplate-slot[data-badge-pin="ny2027"]');
    await page.waitForSelector('.bcard-photo', { timeout: 10000 });
    await sleep(800);
    await page.screenshot({ path: `${OUT}/7-badge-card.png` });
    await page.evaluate(() => document.querySelector('.bcard-photo button')?.click());
    await page.waitForSelector('.photo-window', { timeout: 10000 });
    check(true, 'the badge opens the same editor');
    await sleep(3000);
    await page.screenshot({ path: `${OUT}/8-from-badge.png` });
  } else {
    await signIn();
    await sleep(3000);
    check(!(await page.$('.photo-circle')), 'after 5.01 there is no circle on the home screen');
    // the admin's home draws the final picture by itself
    const admin = await token();
    let fin = null;
    for (let i = 0; i < 40 && !fin; i++) {
      await sleep(3000);
      fin = (await call('/event/ny2027/photo', {}, admin)).body.finalImage;
    }
    check(!!fin, 'the final picture is drawn and kept on the server');
    await page.evaluate(() => window.__antiVoid.openProfile('faygooich'));
    await page.waitForSelector('.bplate-slot[data-badge-pin="ny2027"]', { timeout: 20000 });
    await sleep(1000);
    await page.click('.bplate-slot[data-badge-pin="ny2027"]');
    await page.waitForSelector('.bcard-photo-done img', { timeout: 20000 });
    await sleep(1500);
    await page.screenshot({ path: `${OUT}/9-badge-final.png` });
    await page.click('.bcard-photo-img');
    await sleep(1500);
    await page.screenshot({ path: `${OUT}/10-final-big.png` });
    if (fin) {
      const r = await fetch(`${API}/assets/${fin}`);
      const buf = Buffer.from(await r.arrayBuffer());
      const { writeFileSync } = await import('node:fs');
      writeFileSync(`${OUT}/final.${r.headers.get('content-type')?.includes('webp') ? 'webp' : 'png'}`, buf);
      log('final', r.headers.get('content-type'), buf.length, 'bytes');
    }
  }
} catch (err) {
  failures++;
  log('ERROR', err.message);
  await page.screenshot({ path: `${OUT}/error-${PHASE}.png` }).catch(() => undefined);
}
console.log(errors.length ? 'PAGE ERRORS\n' + errors.slice(0, 10).join('\n') : 'no page errors');
console.log(failures ? `${failures} FAILED` : 'all good');
await browser.close();
