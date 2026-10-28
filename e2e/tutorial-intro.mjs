// Tutorial, stage 3: «Да» → the loading bar (paper, ink pouring in, «Тушим свет...») → the dark → the
// spotlight → Церетэл comes out of a point in it, introduces himself (his lines in the author's
// order), the light comes back and he jumps onto the title. Nothing is fetched after the bar. Leaving
// in the middle: his goodbye, «Пуф!», the cap circle back. The sound circle.
// Needs a FRESH local server and the dev server pointed at it:
//   PORT=8121 DATA_DIR=<empty dir> node dist-server/server.mjs
//   DEV_API=http://127.0.0.1:8121 node node_modules/vite/bin/vite.js --port 5221 --host 127.0.0.1
//   BASE=http://127.0.0.1:5221/ node e2e/tutorial-intro.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5221/';
const OUT = process.env.OUT ?? 'e2e/out/tutorial-intro';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => {
  log(ok ? 'ok  ' : 'FAIL', what);
  if (!ok) failed += 1;
};
const RU = [
  'Здравствуйте! Добро пожаловать в мой мир d:)',
  'Позвольте представиться. Меня зовут Церетэл, я - архитектор фантазий и снов, ваш дорогой друг d;)',
  'А вы, стало быть, NICK? Настало ваше время заполнить Пустоту!',
  'Всё вокруг - мои владения. Анти-пустота',
  'Каждый сабспейс тут - маленький мир фантазий. Чей-то сон или чьи-то воспоминания.',
  'Пойдёмте, покажу.',
];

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
const shot = async (name, wait = 0) => {
  await sleep(wait);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 60000 }, n);
const signIn = async (name) => {
  const reg = await app((n) => window.__antiVoid.authenticate('register', n, 'secret-pass'), name);
  if (reg) await app((n) => window.__antiVoid.authenticate('login', n, 'secret-pass'), name);
  await waitScreen('home');
  await sleep(900);
};
/** Collects every line he says (the bubble's full text once typed out). */
const listen = () =>
  app(() => {
    window.__said = [];
    new MutationObserver(() => {
      const p = document.querySelector('.guide-text');
      if (!p || document.querySelector('.gp:not([data-on])')) return;
      const text = p.textContent;
      if (window.__said[window.__said.length - 1] !== text) window.__said.push(text);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-on'] });
  });
const said = () => app(() => window.__said);

try {
  await page.goto(`${BASE}?e2e=1`);
  await waitScreen('auth');
  const nick = `tut_i${Date.now() % 100000}`;
  await signIn(nick);
  await app(() => document.querySelector('.whats-new-x')?.click());
  await listen();

  // ── «Да»: the loading bar on paper ──
  await app(() => [...document.querySelectorAll('.tut-invite button')].find((b) => b.textContent.trim() === 'Да').click());
  await page.waitForFunction(() => !!document.querySelector('.load'), { timeout: 5000 });
  check(true, 'the loading bar is up');
  check(await app(() => document.querySelector('.load-caption').textContent === 'Тушим свет...'), 'caption «Тушим свет...»');
  await shot('1-loading', 250);
  const t0 = Date.now();
  await page.waitForFunction(() => !document.querySelector('.load'), { timeout: 30000 });
  check(Date.now() - t0 >= 400, `the bar pours for a while (${Date.now() - t0} ms after the shot)`);
  // From here on nothing is fetched: everything the scene uses came with the bar.
  const before = await app(() => performance.getEntriesByType('resource').length);

  // ── the dark, the spotlight, the entrance ──
  await shot('2-dark', 500);
  await page.waitForFunction(() => document.querySelector('.tut-spot.on'), { timeout: 8000 });
  await shot('3-spot', 450);
  await page.waitForFunction(() => window.__guideStage, { timeout: 8000 });
  // His clock 4× slower for the frames of the cap coming down.
  await app(() => (window.__guideStage.ctrl.timeScale = 0.25));
  await page.waitForFunction(() => window.__guideStage?.ctrl.visible, { timeout: 8000 });
  for (let i = 0; i < 9; i++) await shot(`4-entrance-${i}`, 1600);
  await app(() => (window.__guideStage.ctrl.timeScale = 1));
  await page.waitForFunction(() => document.querySelector('.guide-bubble'), { timeout: 10000 });
  await shot('5-first-line', 1200);
  // A click anywhere hurries him on, and reaches nothing of the page under the dark (here: «Войти по @id»).
  const join = await app(() => document.querySelector('.home .btn-big:not(.btn-primary)').getBoundingClientRect().toJSON());
  const n0 = await app(() => window.__said.length);
  await page.mouse.click(join.x + join.width / 2, join.y + join.height / 2);
  await sleep(150);
  await page.mouse.click(join.x + join.width / 2, join.y + join.height / 2);
  await sleep(400);
  check(await app(() => window.__antiVoid.screen.get().name === 'home'), 'the page under the dark does not react');
  // (The next line may wait for the cap to come down first: up to ~3 s.)
  check(await page.waitForFunction((n) => window.__said.length > n, { timeout: 5000 }, n0).then(() => true, () => false), 'a click anywhere skips his line');

  // ── all his lines, in order, then the light and the title ──
  await page.waitForFunction(() => window.__said.length >= 2 && document.querySelector('.guide-bubble'), { timeout: 60000 });
  await shot('6-wink', 200);
  await page.waitForFunction(() => window.__said.length >= 4, { timeout: 60000 });
  await shot('7-anti-void', 1500);
  await page.waitForFunction(() => window.__said.length >= 6, { timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector('.guide-bubble'), { timeout: 20000 });
  // The moment the dark stops catching clicks, before he has landed: the buttons still do nothing.
  await page.waitForFunction(() => !document.querySelector('.tut-scene[data-blocking]'), { timeout: 10000 });
  for (const q of ['.home .stack > .btn-primary', '.home .stack > .btn:not(.btn-primary)', '.home .matia-chip']) {
    const r = await app((s) => document.querySelector(s)?.getBoundingClientRect().toJSON(), q);
    if (r) await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  }
  await sleep(300);
  check(await app(() => window.__antiVoid.screen.get().name === 'home' && !document.querySelector('[role="dialog"]')), 'right after the light comes back «Сёрфинг», «Войти по @id», «Ваша Матия» do nothing');
  for (let i = 0; i < 10; i++) await shot(`8-light-back-${i}`, 250);
  await shot('9-on-title', 0);
  // The intro's lines (the first Матия's scene follows them).
  const lines = (await said()).slice(0, RU.length);
  const want = RU.map((l) => l.replace('NICK', nick));
  check(JSON.stringify(lines) === JSON.stringify(want), `his lines in the author's order${JSON.stringify(lines) === JSON.stringify(want) ? '' : `\n${lines.join('\n')}`}`);
  const dark = await app(() => Number(getComputedStyle(document.querySelector('.tut-dark')).opacity));
  check(dark < 0.05, `the light is back (dark ${dark})`);
  const onTitle = await app(() => {
    const f = window.__guideStage?.ctrl.frameNow;
    const r = document.querySelector('.home .title').getBoundingClientRect();
    return f?.box ? Math.abs(f.box.y + f.box.height - r.top) < 8 : null;
  });
  check(onTitle !== false, `he stands on the title (${onTitle})`);
  const after = await app((n) => performance.getEntriesByType('resource').slice(n).map((e) => e.name).filter((u) => !u.includes('/api/')), before);
  check(after.length === 0, `nothing fetched after the bar${after.length ? `: ${after.join(', ')}` : ''}`);

  // ── the sound circle ──
  await app(() => document.querySelector('.tut-sound').click());
  check(await app(() => localStorage.getItem('anti-void.tutorial.muted') === '1'), 'the speaker mutes (remembered)');
  await page.mouse.move(30, 80);
  await shot('10-sound-hover', 500);
  await app(() => document.querySelector('.tut-sound').click());
  await page.mouse.move(640, 600);

  // ── another account: leaves in the middle ──
  await app(() => document.querySelector('.tut-exit').click());
  await page.waitForFunction(() => !document.querySelector('.tut-exit'), { timeout: 20000 });
  await app(() => window.__antiVoid.logout());
  await waitScreen('auth');
  await signIn(`${nick}b`);
  await listen();
  await app(() => [...document.querySelectorAll('.tut-invite button')].find((b) => b.textContent.trim() === 'Да').click());
  await page.waitForFunction(() => window.__said.length >= 2, { timeout: 60000 });
  await page.mouse.move(30, 34);
  await shot('11-exit-hover', 500);
  await app(() => document.querySelector('.tut-exit').click());
  await page.waitForFunction(() => window.__said.includes('Уходите? Ну и ладно.'), { timeout: 15000 });
  check(await app(() => Number(getComputedStyle(document.querySelector('.tut-dark')).opacity) > 0.9), 'the dark stays while he says goodbye');
  await shot('12-leaving', 300);
  await page.waitForFunction(() => window.__said.some((s) => s.startsWith('Я буду стоять в углу')), { timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('.tut-exit') && document.querySelector('.tut-cap-circle'), { timeout: 20000 });
  await shot('13-circle-back', 600);
  check(await app(() => localStorage.getItem(`anti-void.tutorial.${window.__antiVoid.backend.get().account.id}`) === 'started'), 'left in the middle: still «started», the circle is back');
  check(await app(() => Number(getComputedStyle(document.querySelector('.tut-dark') ?? document.body).opacity) < 0.05 || !document.querySelector('.tut-dark')), 'no dark left behind');
} catch (e) {
  failed += 1;
  log('ERROR', e.message);
} finally {
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  log(failed ? `${failed} FAILED` : 'ALL OK');
  process.exit(failed ? 1 : 0);
}
