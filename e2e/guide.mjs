// Tutorial, stage 2: Церетэл the guide on the interface layer (?guide, no sign-up needed): he comes
// out of a point, walks along a plate, jumps to a near one, «Пуф!»s to a far one, lets clicks
// through, and speaks in dream-cloud bubbles typed letter by letter.
// Needs the dev server (any edition); with a server edition also signs up to try the home screen:
//   PORT=8121 DATA_DIR=<empty dir> node dist-server/server.mjs
//   DEV_API=http://127.0.0.1:8121 node node_modules/vite/bin/vite.js --port 5221 --host 127.0.0.1
//   BASE=http://127.0.0.1:5221/ node e2e/guide.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5221/';
const OUT = process.env.OUT ?? 'e2e/out/guide';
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
const shot = async (name, wait = 300) => {
  await sleep(wait);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 60000 }, n);
const frame = () => app(() => {
  const f = window.__guide.ctrl.frameNow;
  return { head: f.head, box: f.box && { x: f.box.x, y: f.box.y, w: f.box.width, h: f.box.height } };
});
/** Moves him to the first element matching, at `at` of its width; waits for the move to settle. */
const go = (sel, at = 0.5, how = 'goTo') => app(async (s, a, h) => {
  const el = document.querySelector(s);
  await window.__guide.ctrl[h](el, a);
}, sel, at, how);
const slow = (k) => app((x) => (window.__guide.ctrl.timeScale = x), k);

try {
  await page.goto(`${BASE}?e2e=1&guide`);
  await waitScreen('auth').catch(() => waitScreen('home'));
  await page.waitForFunction(() => !!window.__guide, { timeout: 60000 });
  check(true, 'guide loaded (his character file read)');
  await sleep(800);

  // ── comes out of a point, the cap falling after him (slowed down 5× for the frames) ──
  const first = await app(() => {
    const el = [...document.querySelectorAll('.card, .btn')].find((e) => !e.closest('.guide-demo') && e.getBoundingClientRect().width > 120);
    el?.setAttribute('data-guide-test', 'a');
    return !!el;
  });
  check(first, 'a plate to stand on');
  await slow(0.2);
  go('[data-guide-test="a"]', 0.3, 'appearOn').catch(() => {});
  for (const ms of [100, 450, 900, 1600, 2600, 3800]) await shot(`1-appear-${String(ms).padStart(4, '0')}`, ms === 100 ? 100 : 350);
  await slow(1);
  await sleep(1500);
  const a = await frame();
  check(!!a.head, 'he is on the page after appearing');
  const plate = await app(() => document.querySelector('[data-guide-test="a"]').getBoundingClientRect().toJSON());
  check(a.box && Math.abs(a.box.y + a.box.h - plate.top) < 6, `feet on the plate's top (${a.box && Math.round(a.box.y + a.box.h)} vs ${Math.round(plate.top)})`);

  // clicks go through him to the interface under him
  const through = await app((x, y) => {
    const el = document.elementFromPoint(x, y);
    return el && !el.closest('.guide-layer') ? el.className || el.tagName : null;
  }, a.head.x, a.head.y + 10);
  check(!!through, `a click on him reaches the page (${through})`);

  // ── walks along the plate ──
  const x0 = a.head.x;
  await go('[data-guide-test="a"]', 0.8);
  const b = await frame();
  check(b.head.x > x0 + 40, `walked right along the plate (${Math.round(x0)} → ${Math.round(b.head.x)})`);
  await shot('2-walked');

  // ── a jump to a near plate, a «Пуф!» to a far one ──
  const near = await app(() => {
    const a = document.querySelector('[data-guide-test="a"]').getBoundingClientRect();
    const el = [...document.querySelectorAll('.btn, .card, .chip, .h2, h1.title, .input')].find((e) => {
      if (e.closest('.guide-demo') || e.getAttribute('data-guide-test')) return false;
      const r = e.getBoundingClientRect();
      return r.width > 60 && Math.abs(r.top - a.top) > 30 && Math.abs(r.top - a.top) < 220 && Math.abs(r.left + r.width / 2 - (a.left + a.width * 0.8)) < 360;
    });
    el?.setAttribute('data-guide-test', 'near');
    return !!el;
  });
  if (near) {
    await slow(0.25);
    go('[data-guide-test="near"]', 0.5).catch(() => {});
    for (const ms of [150, 500, 900, 1400]) await shot(`3-jump-${String(ms).padStart(4, '0')}`, ms === 150 ? 150 : 350);
    await slow(1);
    await sleep(1200);
    const c = await frame();
    const r = await app(() => document.querySelector('[data-guide-test="near"]').getBoundingClientRect().toJSON());
    check(Math.abs(c.box.y + c.box.h - r.top) < 6, 'landed on the near plate');
  } else log('skip  no near plate on this screen');

  await app(() => window.__guide.ctrl.goTo(null, 0.5)); // the page's bottom edge: far
  await sleep(300);
  const d = await frame();
  check(d.head && d.box.y + d.box.h > 760, `«Пуф!» to the bottom of the page (${d.box && Math.round(d.box.y + d.box.h)})`);
  await shot('4-poofed-bottom');

  // ── speaks: a dream cloud, typed letter by letter, gone by itself ──
  await go('[data-guide-test="a"]', 0.5);
  await sleep(1200);
  app(() => window.__guide.say('Всё вокруг - мои владения. **Анти-пустота**#Особым шрифтом')).catch(() => {});
  await sleep(500);
  const typing = await app(() => [...document.querySelectorAll('.gp')].filter((s) => s.hasAttribute('data-on')).length);
  const total = await app(() => document.querySelectorAll('.gp').length);
  check(typing > 0 && typing < total, `typing letter by letter (${typing}/${total} at 0.5 s)`);
  await shot('5-typing', 0);
  await page.waitForFunction(() => document.querySelector('.gp') && document.querySelectorAll('.gp:not([data-on])').length === 0, { timeout: 8000 }).catch(() => {});
  check(await app(() => !!document.querySelector('.gp') && document.querySelectorAll('.gp:not([data-on])').length === 0), 'typed out');
  check(await app(() => !!document.querySelector('.gp-heading') && getComputedStyle(document.querySelector('.gp-heading')).fontFamily.toLowerCase().includes('buccaneer')), '«Анти-пустота» in the heading font');
  await shot('6-said', 0);
  const bubble = await app(() => document.querySelector('.guide-bubble').getBoundingClientRect().toJSON());
  const f = await frame();
  // His box is an estimate (0.9 of his height wide): a sliver of overlap at its edge is not covering him.
  const ox = Math.max(0, Math.min(bubble.right, f.box.x + f.box.w) - Math.max(bubble.left, f.box.x));
  const oy = Math.max(0, Math.min(bubble.bottom, f.box.y + f.box.h) - Math.max(bubble.top, f.box.y));
  check((ox * oy) / (f.box.w * f.box.h) < 0.08, `the cloud does not cover him (${Math.round(((ox * oy) / (f.box.w * f.box.h)) * 100)}% of him)`);
  await page.waitForFunction(() => !document.querySelector('.guide-bubble'), { timeout: 12000 });
  check(true, 'the cloud went by itself');

  // a smiley whole, a wink at the end
  app(() => window.__guide.say('Ваш дорогой друг d;) (подмигивает)')).catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll('.gp:not([data-on])').length === 0 && document.querySelector('.gp-quirk'), { timeout: 8000 });
  const said = await app(() => ({ quirk: document.querySelector('.gp-quirk')?.textContent, text: document.querySelector('.guide-text')?.textContent, face: window.__guide.ctrl.face }));
  log('said', JSON.stringify(said));
  check(said.quirk === 'd;)', 'his smiley shows whole');
  check(!said.text?.includes('подмигивает'), 'the stage direction is not shown');
  check(said.face === 'wink', 'he winks (the usual head until the drawn one comes)');
  // a click on the cloud: next
  await app(() => document.querySelector('.guide-bubble').click());
  await sleep(400);
  check(await app(() => !document.querySelector('.guide-bubble')), 'a click sends the cloud away');

  // the bubble keeps clear of what must be pressed
  const avoidOk = await app(async () => {
    const g = window.__guide;
    const head = g.ctrl.frameNow.head;
    const target = document.createElement('div');
    target.style.cssText = `position:fixed;left:${head.x - 150}px;top:${head.y - 140}px;width:300px;height:110px`;
    document.body.appendChild(target);
    void g.say('Нажмите. Не бойтесь, я рядом.', { avoid: [target] });
    await new Promise((r) => setTimeout(r, 400));
    const b = document.querySelector('.guide-bubble').getBoundingClientRect();
    const t = target.getBoundingClientRect();
    target.remove();
    g.hush();
    return !(b.left < t.right && b.right > t.left && b.top < t.bottom && b.bottom > t.top);
  });
  check(avoidOk, 'the cloud moves aside from what the player must press');

  // ── the demo panel: a line from the author's file ──
  await app(() => [...document.querySelectorAll('.guide-demo button')].find((b) => b.textContent === 'Скажи')?.click());
  await sleep(2500);
  await shot('7-demo-line', 0);

  // ── phone ──
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await sleep(600);
  await go('[data-guide-test="a"]', 0.5);
  app(() => window.__guide.say('Каждый сабспейс тут - маленький мир фантазий. Чей-то сон, или чьи то воспоминания.')).catch(() => {});
  await sleep(4500);
  const pb = await app(() => document.querySelector('.guide-bubble')?.getBoundingClientRect().toJSON());
  check(pb && pb.left >= 0 && pb.right <= 390, 'phone: the cloud stays on the screen');
  await shot('8-phone', 0);

  // ── the home screen (a server edition: sign up first): a jump between near plates ──
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
  const reg = await app(() => window.__antiVoid.authenticate('register', 'guide_e2e', 'secret-pass'));
  if (reg) await app(() => window.__antiVoid.authenticate('login', 'guide_e2e', 'secret-pass'));
  await waitScreen('home');
  await sleep(1500);
  await app(() => {
    document.querySelector('.tut-invite-backdrop')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    document.querySelector('.whats-new-x')?.click();
  });
  await sleep(800);
  await go('.home .title', 0.5);
  await sleep(1600);
  await shot('9-home-title');
  await slow(0.2);
  go('.home .matia-chip', 0.85).catch(() => {});
  for (const ms of [120, 450, 900, 1400, 2000, 2800]) await shot(`10-jump-${String(ms).padStart(4, '0')}`, ms === 120 ? 120 : 300);
  await slow(1);
  await sleep(1500);
  const j = await frame();
  const chip = await app(() => document.querySelector('.home .matia-chip').getBoundingClientRect().toJSON());
  check(Math.abs(j.box.y + j.box.h - chip.top) < 6, 'jumped onto the chip');
  await go('.home .btn-big.btn-primary', 0.2);
  await sleep(800);
  await shot('11-home-button');
} catch (e) {
  failed += 1;
  log('ERROR', e.message);
} finally {
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  log(failed ? `${failed} FAILED` : 'ALL OK');
  process.exit(failed ? 1 : 0);
}
