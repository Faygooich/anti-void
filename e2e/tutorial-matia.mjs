// Tutorial, stage 4: the first Матия with Церетэл. A new player: he knocks on «Ваша Матия» (pink
// pencil loop), nothing else answers, «Мои Матии» → «Новая Матия», the editor step by step (body,
// «Дальше», a character, a name, «Сохранить»), home, he walks round her, «Прелестно...». A player who
// already has a Матия: he looks her over and his two tiny flies buzz and go «Пуф!».
// Needs a FRESH local server and the dev server pointed at it (see e2e/tutorial-intro.mjs).
//   BASE=http://127.0.0.1:5221/ node e2e/tutorial-matia.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5221/';
const OUT = process.env.OUT ?? 'e2e/out/tutorial-matia';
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
await page.setViewport({ width: Number(process.env.VW ?? 1280), height: Number(process.env.VH ?? 800), deviceScaleFactor: process.env.VW ? 1 : 2 });
const app = (fn, ...a) => page.evaluate(fn, ...a);
const shot = async (name, wait = 0) => {
  await sleep(wait);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const screen = () => app(() => window.__antiVoid.screen.get().name);
const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 60000 }, n);
const signIn = async (name) => {
  // Registration asks for the consent ticks now: sign up over the API with them, then log in.
  await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: name, password: 'secret-pass' }) });
  await app((n) => window.__antiVoid.authenticate('login', n, 'secret-pass'), name);
  await waitScreen('home');
  await sleep(900);
};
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
/** Hurries him through his lines until `test` holds (clicks his bubble, or the dark). */
const hurry = async (test, ms = 90000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await app(test)) return true;
    await app(() => document.querySelector('.tut-scene[data-blocking]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    await app(() => document.querySelector('.guide-bubble')?.click());
    await sleep(350);
  }
  return false;
};
const loopOn = (sel) =>
  app((s) => {
    const l = document.querySelector('.tut-loop')?.getBoundingClientRect();
    const e = document.querySelector(s)?.getBoundingClientRect();
    return !!l && !!e && l.left <= e.left && l.right >= e.right && l.top <= e.top && l.bottom >= e.bottom;
  }, sel);
/** A real click at the middle of the element (goes through the fence like the player's would). */
const press = async (sel) => {
  const r = await app((s) => document.querySelector(s)?.getBoundingClientRect().toJSON(), sel);
  if (r) await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await sleep(300);
};

try {
  await page.goto(`${BASE}?e2e=1`);
  await waitScreen('auth');
  const nick = `tut_m${Date.now() % 100000}`;
  await signIn(nick);
  await app(() => document.querySelector('.whats-new-x')?.click());
  await listen();
  await app(() => [...document.querySelectorAll('.tut-invite button')].find((b) => b.textContent.trim() === 'Да').click());

  // ── through the intro to the chip ──
  check(await hurry(() => !!document.querySelector('.tut-loop')), 'he points at something');
  await sleep(1200);
  check(await loopOn('.home .matia-chip'), 'the pink loop is round «Ваша Матия»');
  await shot('1-chip', 300);
  await press('.home .btn-big.btn-primary');
  check((await screen()) === 'home', 'other buttons do nothing while he waits');
  // Off for the whole tutorial: «Что нового?», the language, the guestbook...
  await press('.whats-new-btn');
  check(await app(() => !document.querySelector('.whats-new')), '«Что нового?» does not open');
  await app(() => [...document.querySelectorAll('.home .link-btn')].find((b) => b.textContent === 'English'))?.catch?.(() => {});
  const en = await app(() => [...document.querySelectorAll('.home .link-btn')].findIndex((b) => b.textContent === 'English'));
  if (en >= 0) await press(`.home .row-wrap .link-btn:nth-of-type(${en + 1})`);
  check(await app(() => document.documentElement.lang !== 'en' && !!document.querySelector('.home .title')?.textContent.includes('Анти')), 'the language stays');
  // A new player has no Матия, so none on the home screen (no stand-in since 710e500).
  check(await app(() => !document.querySelector('.home .home-matia')), 'no home Матия before the first one');
  await shot('1b-no-matia', 600);
  await press('.home .matia-chip');
  await waitScreen('matias');
  check(true, 'the chip opens «Мои Матии»');

  // ── «Новая Матия» ──
  await page.waitForFunction(() => document.querySelector('.tut-loop'), { timeout: 15000 });
  await shot('2-new', 1800);
  await press('.worlds .btn-ghost');
  check((await screen()) === 'matias', '«Назад» does nothing while he waits');
  await press('.worlds .btn-primary');
  await waitScreen('editor');
  check(true, '«Новая Матия» opens the editor');

  // ── the editor ──
  check(await hurry(() => window.__said.some((s) => s.startsWith('Так подайте'))), 'his editor lines');
  check(await hurry(() => window.__said.some((s) => s.startsWith('Начнём с головы')), 30000), 'the parts one by one: the head first');
  await sleep(600);
  check(await app(() => !!document.querySelector('.tut-loop')), 'a loop on the head part / its «Загрузить картинку»');
  await shot('3-editor', 600);
  // going on to another part moves him on
  await press('.med-rows .med-layer:nth-child(3)');
  check(await hurry(() => window.__said.some((s) => s.startsWith('Теперь туловище') || s.startsWith('Руки')), 20000), 'another part: he goes on');
  await press('.med-rows .med-layer:nth-child(3)');
  check(await app(() => document.querySelector('.med-rows .med-layer:nth-child(3)')?.getAttribute('aria-pressed') === 'true'), 'the editor works (a part picked)');
  await press('.med-top .btn-ghost');
  check((await screen()) === 'editor', '«Отмена» does nothing in the tutorial');
  await press('.med-anim');
  await sleep(500);
  await press('.med-right .part-pill:nth-child(1)');
  await page.waitForFunction(() => document.querySelector('.profile-card'), { timeout: 10000 });
  check(await hurry(() => window.__said.some((s) => s.startsWith('Мои анимации')), 30000), 'his character lines');
  await shot('4-character', 600);
  // The second temperament card (each card has its own box, with its emotes under the picked one).
  {
    const r = await app(() => document.querySelectorAll('.med-right .profile-card')[1]?.getBoundingClientRect().toJSON());
    if (r) await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    await sleep(300);
  }
  check(await hurry(() => window.__said.some((s) => s.startsWith('И имя')), 30000), 'the name line after a character is picked');
  await press('.med-name');
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type('Тутошка');
  await shot('5-name', 800);
  const onSave = async () => {
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      if (await loopOn('.med-top .btn-primary')) return true;
      await sleep(300);
    }
    return false;
  };
  check(await onSave(), 'then the loop goes to «Сохранить Матию»');
  await shot('5b-save', 300);
  await press('.med-top .btn-primary');
  await waitScreen('home');
  check(true, 'saved: back home');
  check(await hurry(() => window.__said.some((s) => s.startsWith('Прелестно')), 40000), '«Прелестно. Почти так же хорошо, как я dB)»');
  await shot('6-lovely', 300);
  check(await app(() => window.__antiVoid.matias.get().length === 1 && window.__antiVoid.character.get().name === 'Тутошка'), 'the new Матия is the active one');
  check(await hurry(() => window.__said.some((s) => s.startsWith('...но меня и одного')), 40000), 'then the flies');
  check(await hurry(() => !!document.querySelector('.tut-loop'), 20000), 'and on to «Сёрфинг Сабспейсов» (stage 5)');

  // ── 2б: another account that already has a Матия ──
  await app(() => document.querySelector('.tut-exit').click());
  await page.waitForFunction(() => !document.querySelector('.tut-exit'), { timeout: 30000 });
  await app(() => window.__antiVoid.logout());
  await waitScreen('auth');
  await signIn(`${nick}b`);
  await app(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    const c = a.screen.get().character;
    await a.finishMatia({ ...c, name: 'Старая' }, { kind: 'home' });
  });
  await waitScreen('home');
  await sleep(800);
  await listen();
  await app(() => [...document.querySelectorAll('.tut-invite button')].find((b) => b.textContent.trim() === 'Да')?.click());
  // Every face he makes, and whether it is the drawn one.
  await app(() => {
    window.__faces = [];
    setInterval(() => {
      const c = window.__guideStage?.ctrl;
      if (!c?.face) return;
      const drawn = c.renderer.data.parts.head.sprite.assetId !== c.character.parts.head.sprite.assetId;
      const last = window.__faces[window.__faces.length - 1];
      if (!last || last.face !== c.face || last.drawn !== drawn) window.__faces.push({ face: c.face, drawn });
    }, 40);
  });
  // From the end of the intro: where he is every frame (he must not jump anywhere on the way to her).
  check(await hurry(() => window.__said.some((s) => s.startsWith('Пойдёмте'))), 'the intro ends');
  await app(() => {
    window.__track = [];
    const t0 = performance.now();
    const rec = () => {
      const f = window.__guideStage.ctrl.frameNow;
      window.__track.push([Math.round(performance.now() - t0), f.box ? Math.round(f.box.x + f.box.width / 2) : null, f.box ? Math.round(f.box.y + f.box.height) : null, window.__guideStage.ctrl.floorEl?.className ?? '-', window.__guideStage.ctrl.task?.kind ?? '']);
      if (performance.now() - t0 < 7000) requestAnimationFrame(rec);
    };
    rec();
  });
  for (let i = 0; i < 8; i++) await shot(`6b-way-${i}`, 400);
  await sleep(3000);
  const track = await app(() => window.__track);
  const joinTop = await app(() => document.querySelector('.home .btn-big:not(.btn-primary)').getBoundingClientRect().top);
  log('rects', JSON.stringify(await app(() => ['.home .title', '.home .matia-chip', '.home .btn-big.btn-primary', '.home .btn-big:not(.btn-primary)'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().top)))));
  const onJoin = track.filter(([, , y, floor]) => y !== null && floor !== 'tut-spot-floor' && Math.abs(y - joinTop) < 6);
  log('track', JSON.stringify(track.filter((_, i) => i % 6 === 0)));
  if (onJoin.length) log('on join', JSON.stringify(onJoin));
  check(onJoin.length === 0, `he never stands on «Войти по @id» on the way (${onJoin.length} frames)`);
  check(await hurry(() => window.__said.some((s) => s.startsWith('О, у вас уже есть'))), 'with a Матия: «О, у вас уже есть Матия»');
  const faces = await app(() => window.__faces);
  log('faces', JSON.stringify(faces));
  check(faces.some((f) => f.face === 'squint' && f.drawn), 'he squints at her with the drawn face');
  check(faces.some((f) => f.face === 'wink' && f.drawn), 'and winks with the drawn face');
  await page.waitForFunction(() => window.__guideStage?.ctrl.flies?.length > 0, { timeout: 30000 });
  await shot('7-flies', 400);
  check(await app(() => window.__guideStage.ctrl.flies.length === 2), 'two tiny flies buzz round him');
  await page.waitForFunction(() => window.__guideStage.ctrl.flies.length === 0, { timeout: 8000 }).catch(() => {});
  check(await app(() => window.__guideStage.ctrl.flies.length === 0), 'and go «Пуф!»');
  await shot('8-flies-gone', 0);
} catch (e) {
  failed += 1;
  log('ERROR', e.message);
} finally {
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  log(failed ? `${failed} FAILED` : 'ALL OK');
  process.exit(failed ? 1 : 0);
}
