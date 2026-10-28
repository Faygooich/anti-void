// Матии busy with something: the room editor, a guestbook (reading, writing), a profile, the chat —
// each player's Матия plays its temperament's loop meanwhile, and the others see it (also someone
// who comes in later). Real Firefox, separate browser contexts (= separate people), a server with
// a fresh DATA_DIR:
//   vite build --outDir <dist> && esbuild server/index.ts … --outfile <server.mjs>
//   PORT=8096 DATA_DIR=<empty dir> STATIC_DIR=<dist> node <server.mjs>
//   BASE=http://127.0.0.1:8096/ node e2e/activities.mjs            HEADED=1, PROFILE=<temperament>
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8096/';
const OUT = 'e2e/out/activities';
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

const waitScreen = (page, name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const waitText = (page, text, timeout = 20000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
const waitGame = async (page) => {
  await waitScreen(page, 'game', 40000);
  await sleep(1500);
};

async function clickText(page, text, selector = 'button') {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 20000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(250);
}

/** Registers and makes a quick Матия with that name (and temperament). */
async function signUp(page, username, matia, profileId) {
  await page.goto(url());
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), username);
  if (r) throw new Error(`register ${username}: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(
    async (name, profile) => {
      const a = window.__antiVoid;
      a.createMatia({ kind: 'home' });
      await new Promise((res) => setTimeout(res, 400));
      await a.finishMatia({ ...a.screen.get().character, name, ...(profile ? { profileId: profile } : {}) }, { kind: 'home' });
    },
    matia,
    profileId ?? null,
  );
}

/** What `page` sees the Матия named `name` busy with, and how far its loop has blended in. */
const seen = (page, name) =>
  page.evaluate((n) => {
    for (const a of window.__antiVoid.game.remotes.avatars.values()) {
      if (a.character.name !== n) continue;
      const clock = a.renderer.animator.activityClock;
      return { activity: a.renderer.activity, k: clock ? Math.round(clock.k * 100) / 100 : 0 };
    }
    return null;
  }, name);

/**
 * Waits until `page` sees `name` busy with `activity` (null = nothing), fully blended. A page in
 * the background draws nothing (no animation frames), so the one looking is brought to the front.
 */
async function waitSeen(page, name, activity, timeout = 6000) {
  await page.bringToFront();
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeout) {
    last = await seen(page, name);
    if (last && last.activity === activity && (activity === null || last.k > 0.95)) return last;
    await sleep(150);
  }
  return last;
}

/** A shot of the Матия named `name` as `page` sees it (cropped around its name label). */
async function shot(page, name, file) {
  const box = await page.evaluate((n) => {
    const el = [...document.querySelectorAll('.label')].find((e) => e.textContent.trim() === n);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height };
  }, name);
  if (!box) return page.screenshot({ path: `${OUT}/${file}` });
  const w = 300;
  const h = 330;
  return page.screenshot({ path: `${OUT}/${file}`, clip: { x: Math.max(0, box.x - w / 2), y: Math.max(0, box.y - 20), width: w, height: h } });
}

/** `page` does something (its game only runs, and sends, while it is in front). */
async function act(page, fn, arg) {
  await page.bringToFront();
  const r = await page.evaluate(fn, arg);
  await sleep(400);
  return r;
}

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 5);
  const profile = process.env.PROFILE ?? null;

  log('== owner and guest sign up; the owner makes a room with a guestbook');
  const owner = await newPage('owner');
  await signUp(owner, `host_${sfx}`, 'Хозяйка', profile);
  const guest = await newPage('guest');
  await signUp(guest, `guest_${sfx}`, 'Гостья', profile);
  await owner.evaluate(() => window.__antiVoid.createSubspace('Дом', `dom_${Math.random().toString(36).slice(2, 6)}`, null));
  await waitGame(owner);
  const handle = await owner.evaluate(() => window.__antiVoid.screen.get().session.client.room.get().handle);
  await clickText(owner, 'Меню');
  await clickText(owner, 'Настройки сабспейса');
  await clickText(owner, 'Гостевая книга включена', 'label.toggle');
  await sleep(500);
  await clickText(owner, 'Поставить книгу в комнату');
  await sleep(800);
  await owner.keyboard.press('Escape');
  await sleep(300);
  await guest.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
  await waitGame(guest);
  // Stand side by side in front of the camera.
  await act(owner, () => window.__antiVoid.game.teleport(-0.8, 1.2));
  await act(guest, () => window.__antiVoid.game.teleport(0.8, 1.2));
  await sleep(500);
  check((await waitSeen(guest, 'Хозяйка', null))?.activity === null, 'nobody is busy to begin with');

  log('== the room editor: the owner builds');
  await act(owner, () => window.__antiVoid.game.enterEditor());
  check((await act(owner, () => window.__antiVoid.game.avatar.activity)) === 'build', 'her own Матия builds on her own screen');
  let s = await waitSeen(guest, 'Хозяйка', 'build');
  check(s?.activity === 'build' && s.k > 0.95, `the guest sees the owner building (${JSON.stringify(s)})`);
  await sleep(1200);
  await shot(guest, 'Хозяйка', '1-build.png');

  log('== someone who comes in later finds her building');
  const late = await newPage('late');
  await signUp(late, `late_${sfx}`, 'Опоздавший', profile);
  await late.evaluate((h) => window.__antiVoid.requestEnter(h, null), handle);
  await waitGame(late);
  s = await waitSeen(late, 'Хозяйка', 'build');
  check(s?.activity === 'build' && s.k > 0.95, `the late one sees it at once (${JSON.stringify(s)})`);
  await act(owner, () => window.__antiVoid.game.exitEditor());
  s = await waitSeen(guest, 'Хозяйка', null);
  check(s?.activity === null, 'done building: nothing any more');

  log('== the guestbook: reading, then writing');
  await act(guest, () => {
    const app = window.__antiVoid;
    const book = app.screen.get().session.client.state.subspace.objects.find((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
    app.game.teleport(book.position.x + 0.7, book.position.z + 0.7);
  });
  await guest.keyboard.press('KeyE');
  await waitText(guest, 'Оставить запись');
  await sleep(400);
  s = await waitSeen(owner, 'Гостья', 'read');
  check(s?.activity === 'read' && s.k > 0.95, `the owner sees the guest reading (${JSON.stringify(s)})`);
  await sleep(1500);
  await shot(owner, 'Гостья', '2-read.png');
  await guest.bringToFront();
  await guest.type('.dialog textarea', 'Очень уютно');
  await sleep(400);
  s = await waitSeen(owner, 'Гостья', 'write');
  check(s?.activity === 'write' && s.k > 0.95, `and writing once she types (${JSON.stringify(s)})`);
  await sleep(1800);
  await shot(owner, 'Гостья', '3-write.png');
  await act(guest, () => document.querySelector('.dialog textarea').blur());
  s = await waitSeen(owner, 'Гостья', 'write');
  check(s?.activity === 'write', 'an unsent text keeps her writing after the field is left');
  // Throwing the text away and leaving the book.
  await guest.bringToFront();
  await guest.keyboard.press('Escape');
  await sleep(300);
  await clickText(guest, 'Выбросить');
  await sleep(400);
  s = await waitSeen(owner, 'Гостья', null);
  check(s?.activity === null, `the book closed: nothing (${JSON.stringify(s)})`);

  log('== the chat: typing');
  await guest.bringToFront();
  await guest.keyboard.press('/');
  await sleep(300);
  await guest.keyboard.type('Привет');
  await sleep(400);
  s = await waitSeen(owner, 'Гостья', 'type');
  check(s?.activity === 'type' && s.k > 0.95, `the owner sees her typing (${JSON.stringify(s)})`);
  let most = 0;
  for (let i = 0; i < 25; i++) {
    most = Math.max(
      most,
      await owner.evaluate(() => {
        for (const a of window.__antiVoid.game.remotes.avatars.values()) if (a.character.name === 'Гостья') return a.renderer.fx.items.length;
        return 0;
      }),
    );
    if (i === 8) await shot(owner, 'Гостья', '4-type.png');
    await sleep(120);
  }
  check(most > 0, `a "…" rises over her head (${most} at most)`);
  await guest.bringToFront();
  await guest.keyboard.press('Enter');
  await sleep(400);
  s = await waitSeen(owner, 'Гостья', null);
  check(s?.activity === null, 'sent: nothing any more');

  log("== a profile: the owner reads the guest's page");
  await act(owner, (u) => window.__antiVoid.openProfile(u), `guest_${sfx}`);
  s = await waitSeen(guest, 'Хозяйка', 'read');
  check(s?.activity === 'read', `the guest sees the owner reading (${JSON.stringify(s)})`);
  await act(owner, () => window.__antiVoid.closeProfile());
  s = await waitSeen(guest, 'Хозяйка', null);
  check(s?.activity === null, 'closed: nothing');
}

try {
  await scenario();
} catch (e) {
  failures++;
  log('FAILED', e);
} finally {
  await browser.close();
}
log(failures ? `${failures} failure(s)` : 'all good');
process.exitCode = failures ? 1 : 0;
