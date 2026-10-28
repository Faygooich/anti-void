// Blinkies: the "Блинк" object leads from one subspace to another with a pixel dissolve.
// Needs a server with a fresh DATA_DIR:
//   npm run build && PORT=8091 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8091/ node e2e/blinkie.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8091/';
const OUT = 'e2e/out/blinkie';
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
  page.on('console', (m) => m.type() === 'error' && log(`[${name}] console`, m.text()));
  return page;
}

const waitScreen = (page, name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const waitText = (page, text, timeout = 20000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
const roomHandle = (page) => page.evaluate(() => window.__antiVoid.screen.get().session?.client.room.get().handle ?? null);
const playerPos = (page) => page.evaluate(() => ({ x: window.__antiVoid.game.player.x, z: window.__antiVoid.game.player.z }));
const veilOn = (page) => page.evaluate(() => document.documentElement.dataset.portal === 'on');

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

async function typeInto(page, labelText, value) {
  await page.evaluate((l) => {
    const label = [...document.querySelectorAll('label.field')].find((e) => e.querySelector('span')?.textContent.trim() === l);
    const el = label.querySelector('input, textarea');
    el.focus();
    el.select?.();
  }, labelText);
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type(value);
  await page.keyboard.press('Tab');
  await sleep(200);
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
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
  }, matia);
}

/** Creates a Blinkie through the real menu and form, leading to `target`. */
async function makeBlinkie(page, target, arrival) {
  await clickText(page, 'Редактор');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Новый объект'))?.click());
  await sleep(250);
  await clickText(page, 'Блинк', '.profile-card');
  await waitText(page, 'Куда ведёт');
  await typeInto(page, 'Куда ведёт', `@${target}`);
  if (arrival) {
    await clickText(page, 'Своя точка появления', 'label.toggle');
    await typeInto(page, 'X', String(arrival.x));
    await typeInto(page, 'Z', String(arrival.z));
  }
  await sleep(700);
}

const blinkieIn = (page, target) =>
  page.evaluate((t) => {
    const objs = window.__antiVoid.screen.get().session.client.state.subspace.objects;
    const o = objs.find((x) => x.rules.some((r) => r.actions.some((a) => a.type === 'goToSubspace' && a.handle.replace('@', '') === t)));
    return o ? { id: o.id, x: o.position.x, z: o.position.z, action: o.rules[0].actions[0] } : null;
  }, target);

async function walkUpTo(page, b) {
  await page.evaluate((p) => window.__antiVoid.game.teleport(p.x + 0.25, p.z + 0.25), b);
  await sleep(500);
  log('   hint:', await page.evaluate(() => document.querySelector('.hint-pill')?.textContent ?? '(none)'));
}

/** Page time runs `k` times slower (animations only read it through rAF / performance.now). */
const slowClock = (page, k) =>
  page.evaluate((k) => {
    window.__realClock ??= { now: performance.now.bind(performance), raf: window.requestAnimationFrame.bind(window) };
    const { now: real, raf } = window.__realClock;
    if (k === 1) {
      performance.now = real;
      window.requestAnimationFrame = raf;
      return;
    }
    const start = real();
    performance.now = () => start + (real() - start) / k;
    window.requestAnimationFrame = (cb) => raf(() => cb(performance.now()));
  }, k);

/** Presses E and films the dissolve: frames as fast as the browser gives them. */
async function goThrough(page, name, count = 14, maxMs = 3500) {
  await page.keyboard.press('KeyE');
  const frames = [];
  const t0 = Date.now();
  for (let i = 0; i < count && Date.now() - t0 < maxMs; i++) {
    const on = await veilOn(page);
    const path = `${OUT}/${name}-${String(i).padStart(2, '0')}.png`;
    await page.screenshot({ path });
    frames.push({ t: Date.now() - t0, on });
  }
  log('   frames', frames.map((f) => `${f.t}ms${f.on ? '▓' : '·'}`).join(' '));
  return frames;
}

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 6);
  const A = `alpha_${sfx}`;
  const B = `beta_${sfx}`;

  log('== the owner builds two subspaces');
  const owner = await newPage('owner');
  await signUp(owner, `host_${sfx}`, 'Хозяйка');
  await owner.evaluate((h) => window.__antiVoid.createSubspace('Бета', h, null), B);
  await waitScreen(owner, 'game', 40000);
  await sleep(1200);
  await owner.evaluate(() => window.__antiVoid.leaveGame());
  await waitScreen(owner, 'worlds');
  await owner.evaluate((h) => window.__antiVoid.createSubspace('Альфа', h, null), A);
  await waitScreen(owner, 'game', 40000);
  await sleep(1500);

  log('== a Blinkie from the menu, leading to B with its own arrival point');
  await makeBlinkie(owner, B, { x: 3, z: 2 });
  await owner.screenshot({ path: `${OUT}/01-editor.png` });
  const b1 = await blinkieIn(owner, B);
  check(b1 && b1.action.customArrival && b1.action.x === 3 && b1.action.z === 2, `the blinkie is saved with its target and point (${JSON.stringify(b1?.action)})`);
  await clickText(owner, 'Готово');
  await sleep(800);
  for (let i = 0; i < 5; i++) await owner.keyboard.press('Equal');
  await owner.evaluate((p) => window.__antiVoid.game.teleport(p.x - 1.1, p.z - 0.4), b1);
  await sleep(1200);
  await owner.screenshot({ path: `${OUT}/02-banner-a.png` });
  await owner.evaluate((p) => window.__antiVoid.game.teleport(p.x + 1.1, p.z - 0.4), b1);
  await sleep(1200);
  await owner.screenshot({ path: `${OUT}/02-banner-b.png` });
  await walkUpTo(owner, b1);
  const hint = await owner.evaluate(() => document.querySelector('.hint-pill')?.textContent ?? '');
  check(hint.includes(`→ @${B}`), `the hint says where it leads ("${hint}")`);

  log('== through it: A → B');
  const f1 = await goThrough(owner, '03-a-to-b');
  check(f1.some((f) => f.on), 'the veil was up during the jump');
  await owner.waitForFunction((h) => window.__antiVoid.screen.get().session?.client.room.get().handle === h, { timeout: 20000 }, B);
  await owner.waitForFunction(() => document.documentElement.dataset.portal !== 'on', { timeout: 5000 });
  const p1 = await playerPos(owner);
  check(Math.hypot(p1.x - 3, p1.z - 2) < 0.5, `arrived at the Blinkie's point (${p1.x.toFixed(2)}, ${p1.z.toFixed(2)})`);
  await owner.screenshot({ path: `${OUT}/04-in-b.png` });

  log('== back: B → A, no arrival point = spawn (filmed in slow motion)');
  await makeBlinkie(owner, A, null);
  await clickText(owner, 'Готово');
  await sleep(800);
  await walkUpTo(owner, await blinkieIn(owner, A));
  await slowClock(owner, 8);
  await goThrough(owner, '05-b-to-a', 80, 30000);
  await owner.waitForFunction((h) => window.__antiVoid.screen.get().session?.client.room.get().handle === h, { timeout: 20000 }, A);
  await owner.waitForFunction(() => document.documentElement.dataset.portal !== 'on', { timeout: 20000 });
  await slowClock(owner, 1);
  await sleep(1200);
  const p2 = await playerPos(owner);
  check(Math.hypot(p2.x, p2.z) < 1.3, `arrived near A's spawn (${p2.x.toFixed(2)}, ${p2.z.toFixed(2)})`);

  log('== a Blinkie to nowhere: a message, and you stay');
  await makeBlinkie(owner, `nope_${sfx}`, null);
  const missing = await owner.evaluate(() => document.body.innerText.includes('Такого сабспейса пока нет'));
  check(missing, 'the form warns that the @id does not exist');
  await clickText(owner, 'Готово');
  await sleep(800);
  await walkUpTo(owner, await blinkieIn(owner, `nope_${sfx}`));
  await owner.keyboard.press('KeyE');
  await waitText(owner, 'не найден', 15000).catch(async (e) => {
    await owner.screenshot({ path: `${OUT}/06-FAILED.png` });
    log('   room now', await roomHandle(owner));
    throw e;
  });
  await sleep(900);
  check((await roomHandle(owner)) === A && !(await veilOn(owner)), 'still in A, veil gone');
  await owner.screenshot({ path: `${OUT}/06-not-found.png` });

  log('== a password: asked over the game');
  // B gets a password; the owner's blinkie in A still points at it.
  await owner.evaluate((h) => window.__antiVoid.requestEnter(h, null), B);
  await owner.waitForFunction((h) => window.__antiVoid.screen.get().session?.client.room.get().handle === h, { timeout: 20000 }, B);
  await sleep(1000);
  await owner.evaluate(() => window.__antiVoid.screen.get().session.client.updateSettings({ password: 'door-pass' }));
  await sleep(600);
  await owner.evaluate((h) => window.__antiVoid.requestEnter(h, null), A);
  await owner.waitForFunction((h) => window.__antiVoid.screen.get().session?.client.room.get().handle === h, { timeout: 20000 }, A);
  const guest = await newPage('guest');
  await signUp(guest, `guest_${sfx}`, 'Гостья');
  await guest.evaluate((h) => window.__antiVoid.requestEnter(h, null), A);
  await waitScreen(guest, 'game', 40000);
  await sleep(1500);
  await walkUpTo(guest, await blinkieIn(guest, B));
  await guest.keyboard.press('KeyE');
  await waitText(guest, `Пароль от @${B}`, 15000);
  await sleep(700);
  await guest.screenshot({ path: `${OUT}/07-password.png` });
  check((await roomHandle(guest)) === A, 'the guest is still in A while asked');
  await guest.type('.dialog input[type=password]', 'wrong');
  await guest.keyboard.press('Enter');
  await waitText(guest, 'Пароль не подошёл', 15000);
  check(true, 'a wrong password is said so, in the same dialog');
  await guest.evaluate(() => {
    const el = document.querySelector('.dialog input[type=password]');
    el.focus();
    el.select();
  });
  await guest.type('.dialog input[type=password]', 'door-pass');
  await guest.keyboard.press('Enter');
  await guest.waitForFunction((h) => window.__antiVoid.screen.get().session?.client.room.get().handle === h, { timeout: 20000 }, B);
  await sleep(1200);
  const p3 = await playerPos(guest);
  check(Math.hypot(p3.x - 3, p3.z - 2) < 0.5, `the guest is in B at the Blinkie's point (${p3.x.toFixed(2)}, ${p3.z.toFixed(2)})`);
  await guest.screenshot({ path: `${OUT}/08-guest-in-b.png` });
}

try {
  await scenario();
} catch (e) {
  failures++;
  log('FAILED', e);
} finally {
  await browser.close();
}
log(failures ? `${failures} check(s) failed` : 'all good');
process.exit(failures ? 1 : 0);
