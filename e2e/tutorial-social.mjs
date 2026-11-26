// Tutorial, stages 5 and 6: talking, the profile, their own world. A player with a Матия goes through the intro and
// stage 4's 2б, then: «Сёрфинг Сабспейсов» → «Публичные» → any room → «Играть»; in the room the chat
// (they say something), @links, held Tab with Церетэл's own row (his real @cereteel profile opens from
// it and is closed again); home onto the guestbook; their own profile from the @nick menu, edit,
// save, and his kiss sticker lands on it for real (once).
// Needs a FRESH local server and the dev server pointed at it (see e2e/tutorial-intro.mjs).
//   BASE=http://127.0.0.1:5221/ node e2e/tutorial-social.mjs          HEADED=1 to watch
// VIEW=4|5|6|list sets the subspace menu's view first; OWN=1 gives the player a room of their own
// (stage 6 then goes «Мои» → «Играть»); PHONE=1 (VW=390 VH=844 for the narrow layout with its bar).
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5221/';
// PHONE=1: a phone's screen and the touch interface (taps instead of / and Tab, the arrow back for Ctrl+Z).
const PHONE = process.env.PHONE === '1';
// VIEW=4|5|6|list: the view of the subspace menu (cards in a row, or «Список»), as the player left it.
const VIEW = process.env.VIEW ?? '4';
// OWN=1: the player already has a room of their own, so stage 6 sends them to «Мои» and «Играть».
const OWN = process.env.OWN === '1';
const OUT = process.env.OUT ?? `${PHONE ? 'e2e/out/tutorial-phone' : 'e2e/out/tutorial-social'}${VIEW === '4' ? '' : `-${VIEW}`}${OWN ? '-own' : ''}`;
/** «Играть» of the chosen room: on its card or row, on a narrow screen on the bar under the grid (markPlay finds the shown one). */
const PLAY = '[data-e2e-play]';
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
// A cold dev server can take longer than the default 30 s to serve the first load.
page.setDefaultNavigationTimeout(180000);
page.on('pageerror', (e) => errors.push(e.message));
await page.setViewport(PHONE ? { width: Number(process.env.VW ?? 844), height: Number(process.env.VH ?? 390), deviceScaleFactor: 2 } : { width: Number(process.env.VW ?? 1280), height: Number(process.env.VH ?? 800), deviceScaleFactor: 1 });
const app = (fn, ...a) => page.evaluate(fn, ...a);
const shot = async (name, wait = 0) => {
  await sleep(wait);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name);
};
const screen = () => app(() => window.__antiVoid.screen.get().name);
const waitScreen = (n) => page.waitForFunction((x) => window.__antiVoid?.screen.get().name === x, { timeout: 60000 }, n);
const signIn = async (name) => {
  const reg = await app((n) => window.__antiVoid.authenticate('register', n, 'secret-pass'), name);
  if (reg) await app((n) => window.__antiVoid.authenticate('login', n, 'secret-pass'), name);
  await waitScreen('home');
  await sleep(900);
  await app(() => document.querySelector('.whats-new-x')?.click());
};
const giveMatia = (name) =>
  app(async (n) => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    const c = a.screen.get().character;
    await a.finishMatia({ ...c, name: n }, { kind: 'home' });
  }, name);
const signOut = async () => {
  await app(() => window.__antiVoid.logout());
  await waitScreen('auth');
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
const said = (start) => app((s) => window.__said.some((x) => x.startsWith(s)), start);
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
const hurryTo = (start, ms) => hurry(new Function(`return window.__said.some((x) => x.startsWith(${JSON.stringify(start)}))`), ms);
const loopOn = (sel) =>
  app((s) => {
    const l = document.querySelector('.tut-loop')?.getBoundingClientRect();
    const e = document.querySelector(s)?.getBoundingClientRect();
    return !!l && !!e && l.left <= e.left + 2 && l.right >= e.right - 2 && l.top <= e.top + 2 && l.bottom >= e.bottom - 2;
  }, sel);
const waitLoop = async (sel, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await loopOn(sel)) return true;
    await sleep(250);
  }
  return false;
};
/** A real click at the middle of the element (goes through the fence like the player's would). */
const press = async (sel) => {
  // (A phone's short screen: brought into view first, as a finger would scroll.)
  const r = await app((s) => {
    const e = document.querySelector(s);
    const out = (r) => r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth;
    if (e && out(e.getBoundingClientRect())) e.scrollIntoView({ block: 'center' });
    return e?.getBoundingClientRect().toJSON();
  }, sel);
  if (r) await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await sleep(300);
};
const markPlay = () =>
  app(() => {
    for (const x of document.querySelectorAll('[data-e2e-play]')) x.removeAttribute('data-e2e-play');
    [...document.querySelectorAll('.subs-grid [aria-pressed="true"] .sub-play, .subs-phone-bar > .btn-primary')].find((b) => b.offsetParent)?.setAttribute('data-e2e-play', '');
  });
const pressText = async (sel, text) => {
  const r = await app((s, t) => {
    const e = [...document.querySelectorAll(s)].find((x) => x.textContent.includes(t));
    const r0 = e?.getBoundingClientRect();
    if (e && (r0.top < 0 || r0.bottom > innerHeight)) e.scrollIntoView({ block: 'center' });
    return e?.getBoundingClientRect().toJSON();
  }, sel, text);
  if (r) await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  await sleep(300);
  return !!r;
};

try {
  await page.goto(`${BASE}?e2e=1`);
  await page.waitForFunction(() => document.readyState !== 'loading');
  await app((v) => localStorage.setItem('anti-void.subspaceCols', v), VIEW);
  // The dev server's own module: the same store the game reads.
  if (PHONE) await page.waitForFunction(() => window.__antiVoid, { timeout: 120000 }).then(() => app(async () => (await import('/src/game/input/touch.ts')).touchUI.set(true)));
  await waitScreen('auth');
  const n = Date.now() % 100000;

  // ── his account (on the real site the author keeps it) and someone's open room ──
  await signIn('cereteel');
  if (!(await app(() => window.__antiVoid.matias.get().length))) await giveMatia('Церетэл');
  await app(() => document.querySelector('.tut-invite button:last-child')?.click());
  await signOut();
  await signIn(`tut_host${n}`);
  await giveMatia('Хозяйка');
  await app(() => document.querySelector('.tut-invite button:last-child')?.click());
  await app(() => window.__antiVoid.postHomeGuestbook({ text: 'Привет, пустота!', portrait: null, drawing: null, link: null }));
  await app((h) => window.__antiVoid.createSubspace('Сон хозяйки', h, null), `son${n}`);
  await waitScreen('game');
  await sleep(2500);
  await app(() => window.__antiVoid.screen.get().session.client.updateSettings({ access: 'public', openWhenAway: true }));
  await sleep(1200);
  await app(() => window.__antiVoid.leaveGame());
  await waitScreen('worlds');
  await app(() => window.__antiVoid.home());
  await signOut();

  // ── the player ──
  const nick = `tut_s${n}`;
  await signIn(nick);
  await giveMatia('Моя');
  await waitScreen('home');
  if (OWN) {
    await app((h) => window.__antiVoid.createSubspace('Мой угол', h, null), `mine${n}`);
    await waitScreen('game');
    await sleep(2000);
    await app(() => window.__antiVoid.leaveGame());
    await waitScreen('worlds');
    await app(() => window.__antiVoid.home());
    await waitScreen('home');
    // The first room earns «Свой сабспейс»: its scene is marked as played now, so it does not cover
    // the tutorial's steps later.
    const seen = await app(async () => {
      const b = window.__antiVoid.backend.get();
      const { badges = [] } = await b.takeNotices();
      for (const x of badges) await b.badgeSeen(x.id);
      return badges.length;
    });
    log('badges marked as seen:', seen);
  }
  await sleep(800);
  await listen();
  await app(() => [...document.querySelectorAll('.tut-invite button')].find((b) => b.textContent.trim() === 'Да')?.click());
  check(await hurryTo('...но меня и одного', 120000), 'through the intro and 2б');
  check(await waitLoop('.home .stack .btn-primary'), 'the loop goes round «Сёрфинг Сабспейсов»');
  await shot('1-surf', 600);
  await press('.home .stack > .btn:not(.btn-primary)');
  check((await screen()) === 'home', '«Войти по @id» does nothing meanwhile');
  await press('.home .stack .btn-primary');
  await waitScreen('worlds');
  check(await hurryTo('Тут можно заглянуть', 20000), '«Тут можно заглянуть в чужие миры.»');
  await shot('2-worlds', 500);
  check(await app((v) => document.querySelector('.subs-grid')?.dataset.cols === v, VIEW), `the menu is in the «${VIEW}» view`);
  await press('.subs-grid > .sub-new');
  check(await app(() => !document.querySelector('[role="dialog"]')), '«Создать новый» does nothing in this step');
  await pressText('.subs-tabs .subs-tab', 'Публичные');
  await sleep(500);
  const marked = await app((h) => {
    const r = [...document.querySelectorAll('.subs-grid > [data-sub]')].find((x) => x.textContent.includes(`@${h}`) && x.offsetParent);
    r?.setAttribute('data-e2e', '');
    return !!r;
  }, `son${n}`);
  check(marked, 'the host\'s room is in «Публичные»');
  await press('.subs-grid > [data-e2e]');
  await markPlay();
  check(await waitLoop(PLAY, 8000), 'a room picked: the loop on «Играть»');
  await shot('3-picked', 300);
  await press(PLAY);
  await waitScreen('game');
  check(true, 'in the room');

  // ── the chat ──
  if (PHONE) {
    check(await hurryTo('Нажмите сюда и скажите', 30000), 'phone: «Нажмите сюда и скажите что-нибудь»');
    check(await waitLoop('.chat-open', 8000) || (await loopOn('.chat-input')), 'phone: the loop on the chat');
    await shot('4-chat', 800);
    await press('.chat-open');
  } else {
    check(await hurryTo('Нажмите /', 30000), '«Нажмите / и скажите что-нибудь» (the real chat key)');
    await shot('4-chat', 800);
    await page.keyboard.press('/');
  }
  await sleep(400);
  await page.keyboard.type('Церетэл милашка');
  await page.keyboard.press('Enter');
  // «Церетэл милашка» for real: an air kiss and his flattered line before «Я услышал».
  check(await page.waitForFunction(() => window.__said.some((x) => x.startsWith('Ох, вы мне льстите')), { timeout: 15000 }).then(() => true, () => false), '«Церетэл милашка» said: «Ох, вы мне льстите...»');
  await shot('4a-sweetie', 700);
  check(await hurryTo('Я услышал', 15000), 'something said: «Я услышал...»');
  if (PHONE) {
    check(await hurryTo('Нажмите сюда.', 30000), 'phone: «Нажмите сюда.» for the list');
    check(await waitLoop('.hud-tr .chip[title]', 8000), 'phone: the loop on the list’s chip');
    await shot('4b-chip', 300);
    await press('.hud-tr .chip[title]');
    await sleep(400);
  } else {
    check(await hurryTo('Зажмите Tab', 30000), '«Зажмите Tab.»');
    await page.keyboard.down('Tab');
    await sleep(500);
    await page.keyboard.up('Tab');
    await sleep(400);
  }
  check(await app(() => !!document.querySelector('.tab-list')), 'the Tab list stays open after Tab is let go');
  await page.waitForFunction(() => document.querySelector('.guide-text')?.textContent.startsWith('Это все, кто тут'), { timeout: 1500 }).then(() => check(true, 'Tab pressed mid-line: he goes on to the next line at once'), () => check(false, 'Tab pressed mid-line: he goes on to the next line at once'));
  await app(() => document.querySelector('.hud')?.setAttribute('data-idle', 'true'));
  await sleep(1000);
  check(await app(() => getComputedStyle(document.querySelector('.tab-list')).opacity === '1' && !document.querySelector('.tab-list').closest('.hud')), 'the Tab list does not fade with the idle HUD');
  check(await app(() => document.querySelector('.tab-row[data-guide]')?.textContent.includes('@cereteel')), 'his own row @cereteel in it');
  check(await hurryTo('Нажмёте на имя', 30000), '«Нажмёте на имя - откроется профиль.»');
  await shot('5-tab', 600);
  await press('.tab-row[data-guide]');
  await page.waitForFunction(() => window.__antiVoid.profile.get()?.username === 'cereteel', { timeout: 10000 });
  check(true, 'his real profile opens from his row');
  await page.waitForFunction(() => document.querySelector('.profile-head'), { timeout: 10000 }).catch(() => {});
  check(await hurryTo('Можешь оставить тут свой стикер', 15000), '«Можешь оставить тут свой стикер, я буду рад d;)»');
  await shot('6-his-profile', 800);
  await press('.profile-close');
  await page.waitForFunction(() => !window.__antiVoid.profile.get(), { timeout: 10000 });

  // ── the guestbook ──
  await waitScreen('home');
  check(await hurryTo('В сабспейсах могут', 40000), 'home: his guestbook lines');
  check(await app(() => [...document.querySelectorAll('.guide-text .gp')].filter((e) => e.dataset.style === 'heading' || e.classList.contains('gp-heading')).length > 0 || !!document.querySelector('.guide-text [data-style="heading"], .guide-text .heading')), '«ЦЕННОСТЬ» in the heading font');
  await shot('7-guestbook', 400);

  // ── the profile ──
  check(await hurryTo('А теперь вы', 30000), '«А теперь вы. Откройте свой профиль.»');
  check(await waitLoop('.home .my-nick-menu > .link-btn'), 'the loop on the @nick');
  await press('.home .my-nick-menu > .link-btn');
  await page.waitForFunction(() => document.querySelector('.my-nick-menu .nick-menu-pop'), { timeout: 5000 });
  await sleep(1200);
  await shot('8a-menu', 0);
  check(await app(() => {
    const m = document.querySelector('.my-nick-menu .nick-menu-pop').getBoundingClientRect();
    const b = window.__guideStage.ctrl.frameNow.box;
    return !!b && (b.right < m.left || b.left > m.right || b.bottom < m.top || b.top > m.bottom);
  }), "he steps out of the @nick menu's way");
  await press('.my-nick-menu .nick-menu-pop .btn:first-child');
  await page.waitForFunction(() => document.querySelector('.profile-head'), { timeout: 10000 });
  check(await hurryTo('Попробуйте что-нибудь', 30000), '«Попробуйте что-нибудь сотворить»');
  await press('.profile-close');
  check(await app(() => !!window.__antiVoid.profile.get()), 'closing the profile does nothing in this step');
  await shot('8-profile', 300);
  await pressText('.profile-actions .btn', 'Редактировать');
  await page.waitForFunction(() => document.querySelector('.pf-savebar'), { timeout: 5000 });
  await press('.pf-savebar .btn-ghost');
  check(await app(() => !!document.querySelector('.pf-savebar')), '«Отмена» does nothing');
  await pressText('.pf-bar-tab', 'Цвета').catch(() => {});
  await shot('9-editing', 600);
  await app(() => document.querySelector('.pf-pop-bar') && document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await press('.pf-savebar .btn-primary');
  await page.waitForFunction(() => !document.querySelector('.pf-savebar'), { timeout: 10000 });
  check(await hurryTo('Гости могут клеить', 20000), '«Гости могут клеить сюда стикеры.»');
  await page.waitForFunction(() => document.querySelector('.pf-sticker'), { timeout: 15000 }).catch(() => {});
  check(await app(() => [...document.querySelectorAll('.pf-sticker-btn')].some((b) => b.getAttribute('aria-label') === 'Сладких снов d:*')), 'his kiss sticker lands on the profile');
  await shot('10-kiss', 900);
  const again = await app(async () => {
    const r = await fetch(`${window.__antiVoid.serverUrl.get()}/api/tutorial/kiss`, { method: 'POST', headers: { Authorization: `Bearer ${window.__antiVoid.backend.get().token}`, 'Content-Type': 'application/json' }, body: '{"lang":"ru"}' });
    return (await r.json()).sticker;
  });
  check(again === null, 'only once: a second kiss is refused');

  // ── stage 6: their own world ──
  check(await hurryTo('Теперь самое интересное', 20000), '«Теперь самое интересное. ВАШ мир.»');
  check(await waitLoop('.profile-close', 8000), "the loop on the profile's cross");
  await press('.profile-close');
  await page.waitForFunction(() => !window.__antiVoid.profile.get(), { timeout: 10000 });
  check(await waitLoop('.home .stack .btn-primary'), 'then on «Сёрфинг Сабспейсов»');
  await press('.home .stack .btn-primary');
  await waitScreen('worlds');
  if (OWN) {
    // Rooms of their own already: «Мои» first (the menu opens on «Все»), then «Играть» of one of theirs.
    check(await hurryTo('О, у вас уже есть', 20000), 'rooms of their own: «О, у вас уже есть что показать?...»');
    check(await waitLoop('.subs-tab[aria-pressed="false"]:nth-child(2)', 8000), 'the loop on «Мои»');
    await shot('11-mine', 300);
    await pressText('.subs-tabs .subs-tab', 'Мои');
    await sleep(500);
    check(await app((h) => !!document.querySelector('.subs-grid [aria-pressed="true"]')?.textContent.includes(`@${h}`), `mine${n}`), 'in «Мои» their own room is the chosen one');
    await markPlay();
    check(await waitLoop(PLAY, 8000), 'then the loop on its «Играть»');
    await shot('11b-play', 300);
    await press(PLAY);
    await waitScreen('game');
    check(true, 'in their own room');
  } else {
    check(await hurryTo('Создайте сабспейс', 20000), 'no subspaces yet: «Создайте сабспейс...»');
    check(await waitLoop('.subs-grid > .sub-new', 8000), 'the loop on «Создать новый»');
    await shot('11-create', 300);
    await press('.subs-grid > [data-sub]');
    await press('.subs-grid > .sub-new');
    await page.waitForFunction(() => document.querySelector('[role="dialog"] input'), { timeout: 5000 });
    await press('[role="dialog"] input');
    await page.keyboard.type(`Мой сон ${n}`);
    await sleep(600);
    await pressText('[role="dialog"] .btn', 'Создать и войти');
    await waitScreen('game');
    check(true, 'created and in');
  }
  check(await hurryTo('Пусто!', 30000), '«Пусто! Но это поправимо...»');
  await shot('12-empty', 300);
  check(await waitLoop('.hud .btn-primary', 8000), 'the loop on «Редактор»');
  await pressText('.hud .btn', 'Меню');
  check(await app(() => !document.querySelector('.menu-pop, [role="menu"]')), '«Меню» does nothing meanwhile');
  await pressText('.hud .btn-primary', 'Редактор');
  await page.waitForFunction(() => window.__antiVoid.game?.stores.editor.get().active, { timeout: 10000 });
  check(await hurryTo('Это простой режим', 20000), '«Это простой режим. Добавьте что-нибудь...»');
  check(await app(() => document.querySelector('.object-panel')?.dataset.editorMode === 'simple'), 'the editor is in its simple mode');
  await shot('13-editor', 300);
  await press('.editor-head > .btn-primary');
  check(await app(() => window.__antiVoid.game.stores.editor.get().active), '«Готово» does nothing yet');
  await pressText('.object-panel .profile-card', 'Лампа');
  await page.waitForFunction(() => window.__antiVoid.game.session.client.state.subspace.objects.length > 0, { timeout: 10000 });
  check(await hurryTo('Двигайте, крутите', 20000), 'something added: «Двигайте, крутите...»');
  if (PHONE) check(await app(() => window.__said.some((x) => x.includes('вот стрелка назад'))) && (await loopOn('.editor-tools > .btn:first-child')), 'phone: «...вот стрелка назад» with the loop on it');
  await shot('14-added', 600);
  // Turned (as the gizmo or «Место» would do it).
  await app(() => {
    const c = window.__antiVoid.game.session.client;
    const o = c.state.subspace.objects[c.state.subspace.objects.length - 1];
    c.updateObject({ ...o, rotation: (o.rotation + 30) % 360 });
  });
  check(await hurryTo('Полный режим', 20000), 'turned: «Полный режим - для правил и логики...»');
  await shot('15-full', 300);
  check(await waitLoop('.editor-head > .btn-primary', 15000), 'then the loop on «Готово»');
  await pressText('.editor-mode .segmented button', 'Полный');
  check(await app(() => document.querySelector('.object-panel')?.dataset.editorMode === 'full'), '«Полный» can be looked at');
  await press('.editor-head > .btn-primary');
  await page.waitForFunction(() => !window.__antiVoid.game.stores.editor.get().active, { timeout: 10000 });
  check(true, '«Готово» leaves the editor');
  await shot('16-done', 600);

  // ── stage 7: the end, in their room ──
  check(await hurryTo('Вот и всё', 20000), '«Вот и всё. Дальше вы как-нибудь сами.»');
  await shot('17-in-room', 300);
  check(await app(() => !window.__guideStage.ctrl.visible && !!window.__guideStage.ctrl.follow), 'he sits in the room itself (the page layer only carries his bubbles)');
  // Their room is theirs: the camera turns, the Матия walks, while he talks.
  const camBefore = await app(() => window.__antiVoid.game.engine.camera.position.toArray().map((v) => v.toFixed(2)).join());
  await page.mouse.move(200, 300);
  await page.mouse.down();
  await page.mouse.move(420, 300, { steps: 8 });
  await page.mouse.up();
  await sleep(400);
  check(await app((b) => window.__antiVoid.game.engine.camera.position.toArray().map((v) => v.toFixed(2)).join() !== b, camBefore), 'the camera turns during the finale');
  const me = () => app(() => {
    const p = window.__antiVoid.game.player;
    return `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
  });
  const at = await me();
  await page.keyboard.down('KeyD');
  await sleep(700);
  await page.keyboard.up('KeyD');
  await sleep(300);
  check((await me()) !== at, 'and the Матия walks');
  await shot('17b-walked', 0);
  check(await hurryTo('Сладких снов', 30000), `«Сладких снов, ${nick}.»`);
  check(await app((n) => window.__said.some((x) => x === `Сладких снов, ${n}.`), nick), 'the nick without @');
  // The last «Пуф!»: frames of the cap left hanging.
  await page.waitForFunction(() => !document.querySelector('.guide-bubble'), { timeout: 15000 }).catch(() => {});
  for (let i = 0; i < 8; i++) await shot(`18-puff-${i}`, 120);
  await page.waitForFunction(() => !document.querySelector('.tut-exit'), { timeout: 15000 });
  check(await app(() => window.__antiVoid.game.stores.chat.get().some((l) => l.kind === 'system' && l.system === 'left' && l.text === '@cereteel')), 'the chat says he has left, like a player');
  await shot('18z-left', 0);
  check(await app(() => localStorage.getItem(`anti-void.tutorial.${window.__antiVoid.backend.get().account.id}`) === 'done'), 'the tutorial is marked as gone through');
  await app(() => window.__antiVoid.leaveGame());
  await waitScreen('worlds');
  await app(() => window.__antiVoid.home());
  await waitScreen('home');
  await sleep(800);
  check(await app(() => !document.querySelector('.tut-cap-circle') && !document.querySelector('.tut-invite')), 'home: no cap circle and no invitation any more');
  await shot('19-home-after', 0);
} catch (e) {
  failed += 1;
  log('ERROR', e.message);
  await shot('error').catch(() => {});
} finally {
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
  await browser.close();
  log(failed ? `${failed} FAILED` : 'ALL OK');
  process.exit(failed ? 1 : 0);
}
