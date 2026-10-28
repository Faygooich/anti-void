// Tutorial, stage 1: the one-time invitation «Показать туториал?», the cap circle in the top-left
// corner it flies into on «Нет», the hover pill, the Account screen's «again».
// Needs a FRESH local server and the dev server pointed at it:
//   PORT=8121 DATA_DIR=<empty dir> node dist-server/server.mjs
//   DEV_API=http://127.0.0.1:8121 node node_modules/vite/bin/vite.js --port 5221 --host 127.0.0.1
//   BASE=http://127.0.0.1:5221/ node e2e/tutorial-invite.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5221/';
const OUT = process.env.OUT ?? 'e2e/out/tutorial-invite';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  log(ok ? 'ok  ' : 'FAIL', what);
  if (!ok) failed += 1;
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
log('firefox up, pid', browser.process()?.pid);
const errors = [];
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
const app = (fn, ...a) => page.evaluate(fn, ...a);
const shot = async (name, wait = 600) => {
  await sleep(wait);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 60000 }, n);
const invite = () => app(() => !!document.querySelector('.tut-invite'));
const circle = () => app(() => !!document.querySelector('.tut-cap-circle'));
const running = () => app(() => !!document.querySelector('.tut-exit'));
/** Leaves a tutorial under way (the exit circle) and waits for the cap circle to come back. */
const leaveTutorial = async () => {
  await page.waitForFunction(() => document.querySelector('.tut-exit'), { timeout: 10000 });
  await app(() => document.querySelector('.tut-exit').click());
  await page.waitForFunction(() => !document.querySelector('.tut-exit'), { timeout: 30000 });
  await sleep(500);
};
const clickText = (sel, text) => app((s, t) => [...document.querySelectorAll(s)].find((b) => b.textContent.trim() === t)?.click(), sel, text);
const signIn = async (name) => {
  const reg = await app((n) => window.__antiVoid.authenticate('register', n, 'secret-pass'), name);
  if (reg) await app((n) => window.__antiVoid.authenticate('login', n, 'secret-pass'), name);
  await waitScreen('home');
  await sleep(900);
};
const closeNews = () => app(() => document.querySelector('.whats-new-x')?.click());

try {
  await page.goto(`${BASE}?e2e=1`);
  await waitScreen('auth');

  // ── a new account: the invitation right after registering ──
  await signIn('tut_new');
  check(await invite(), 'new account: invitation shown');
  check(!(await circle()), 'no circle while the invitation is open');
  await shot('1-invite');

  // «Нет»: the card flies into the corner circle (frames during the 350 ms flight)
  await closeNews();
  // the flight, frozen at a few moments of its 350 ms (all its animations paused and moved together)
  await app(async () => {
    [...document.querySelectorAll('.tut-invite button')].find((b) => b.textContent.trim() === 'Нет').click();
    await new Promise((r) => setTimeout(r, 0));
    window.__flight = document.getAnimations().filter((a) => a.effect?.target?.closest?.('.tut-invite-backdrop, .tut-corner'));
    for (const a of window.__flight) a.pause();
    return window.__flight.length;
  }).then((n) => check(n >= 4, `flight animations caught (${n})`));
  for (const ms of [0, 90, 180, 270, 330]) {
    await app((t) => window.__flight.forEach((a) => (a.currentTime = t)), ms);
    await shot(`2-fly-${String(ms).padStart(3, '0')}`, 150);
  }
  await app(() => window.__flight.forEach((a) => a.play()));
  await sleep(800);
  check(!(await invite()), '«Нет»: invitation gone');
  check(await circle(), '«Нет»: circle in the corner');
  const box = await app(() => document.querySelector('.tut-cap-circle').getBoundingClientRect().toJSON());
  check(box.left === 16 && box.top === 16 && box.width === 37, `circle at 16,16 37px (${box.left},${box.top} ${box.width})`);
  check(await app(() => localStorage.getItem(`anti-void.tutorial.${window.__antiVoid.backend.get().account.id}`) === 'declined'), 'flag = declined');
  await shot('3-circle');

  // hover: the circle unfolds into a pill «Туториал»
  await shot('4-folded', 300);
  await page.mouse.move(30, 34);
  await sleep(30);
  // the growth, frozen at a few moments (its CSS transitions paused and moved together)
  await app(() => {
    window.__grow = document.getAnimations().filter((a) => a instanceof CSSTransition && a.effect?.target?.closest?.('.tut-corner'));
    for (const a of window.__grow) a.pause();
  });
  for (const ms of [60, 140, 220]) {
    await app((t) => window.__grow.forEach((a) => (a.currentTime = t)), ms);
    await shot(`4-grow-${ms}`, 150);
  }
  await app(() => window.__grow.forEach((a) => a.play()));
  await shot('4-hover', 600);
  const w = await app(() => document.querySelector('.tut-cap-circle').getBoundingClientRect().width);
  check(w > 90, `hover grows the circle into a pill (${w}px)`);
  await page.mouse.move(640, 600);
  await sleep(600);
  check((await app(() => document.querySelector('.tut-cap-circle').getBoundingClientRect().width)) === 37, 'pointer away: a circle again');

  // once only: a reload brings the circle, not the window
  await page.reload();
  await waitScreen('home');
  await sleep(1200);
  check(!(await invite()), 'reload: no invitation again');
  check(await circle(), 'reload: circle stays');

  // the circle asks again; «Нет» flies back, «Да» starts (stage 1: a toast)
  await app(() => document.querySelector('.tut-cap-circle').click());
  await sleep(500);
  check((await invite()) && !(await circle()), 'circle opens the question again');
  await shot('5-asked-again', 200);
  await clickText('.tut-invite button', 'Нет');
  await sleep(700);
  check(!(await invite()) && (await circle()), '«Нет» again: back into the circle');
  await app(() => document.querySelector('.tut-cap-circle').click());
  await sleep(500);
  await clickText('.tut-invite button', 'Да');
  await sleep(500);
  check(await running(), '«Да» from the circle starts the tutorial (the exit circle is up)');
  await shot('5-started', 200);
  await leaveTutorial();
  check(await circle(), 'left the tutorial: the cap circle is back');

  // done: no circle; the Account screen has «Пройти туториал снова»
  await app(() => localStorage.setItem(`anti-void.tutorial.${window.__antiVoid.backend.get().account.id}`, 'done'));
  await app(() => window.__antiVoid.openAccount());
  await waitScreen('account');
  await app(() => window.__antiVoid.home());
  await waitScreen('home');
  await sleep(600);
  check(!(await circle()), 'done: no circle');
  await app(() => window.__antiVoid.openAccount());
  await waitScreen('account');
  await app(() => [...document.querySelectorAll('.btn')].find((b) => b.textContent.includes('Пройти туториал'))?.scrollIntoView({ block: 'center' }));
  await shot('6-account');
  await clickText('.btn', 'Пройти туториал снова');
  await waitScreen('home');
  await sleep(600);
  check(await running(), 'Account «again» → home, the tutorial starts');
  await leaveTutorial();
  check(await circle(), 'left it: circle back (started)');

  // ── another account on the same browser: its own invitation; «Да» ──
  await app(() => window.__antiVoid.logout());
  await waitScreen('auth');
  await signIn('tut_old');
  check(await invite(), 'second account: its own invitation');
  await clickText('.tut-invite button', 'Да');
  await sleep(700);
  check(!(await invite()), '«Да»: invitation gone');
  check(await running(), '«Да»: the tutorial runs');
  check(await app(() => localStorage.getItem(`anti-void.tutorial.${window.__antiVoid.backend.get().account.id}`) === 'started'), 'flag = started');
  await shot('7-yes');

  // phone size
  await app(() => window.__antiVoid.logout());
  await waitScreen('auth');
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await signIn('tut_phone');
  await shot('8-phone-invite');
  await clickText('.tut-invite button', 'Нет');
  await shot('9-phone-circle', 900);
} catch (e) {
  failed += 1;
  log('ERROR', e.message);
} finally {
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  log(failed ? `${failed} FAILED` : 'ALL OK');
  process.exit(failed ? 1 : 0);
}
