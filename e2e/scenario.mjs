// End-to-end walk through both editions in real Firefox (isolated browser contexts = separate
// devices). Needs the games built and served:
//   npm run build && PORT=8090 DATA_DIR=<empty dir> npm run server
//   npm run build:pages && node e2e/staticServer.mjs dist-pages 8095     (for MODE=pages|all)
//   npm run e2e                                    BASE, PAGES_BASE, HEADED=1, MODE=server|pages|all
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8090/';
const MODE = process.env.MODE ?? 'server';
const OUT = 'e2e/out';
// Firefox needs native paths (backslashes on Windows) for uploads.
const ABS_OUT = path.resolve(OUT);
const SPRITES = path.join(ABS_OUT, 'sprites');
mkdirSync(OUT, { recursive: true });
const url = (q = '') => `${BASE}?e2e=1${q}`;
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
  page.on('console', (m) => {
    if (m.type() === 'error') log(`[${name}] console.error`, m.text());
  });
  page.__name = name;
  return page;
}

async function installDownloadHook(page) {
  await page.evaluate(() => {
    window.__downloads = [];
    // Headless Firefox cancels programmatic file pickers at once; keep the hidden <input>
    // waiting so the test can hand it a file with uploadFile().
    const inputClick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () {
      if (this.type !== 'file') return inputClick.call(this);
    };
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) {
        const name = this.download;
        void fetch(this.href)
          .then((r) => r.arrayBuffer())
          .then((buf) => {
            let s = '';
            const bytes = new Uint8Array(buf);
            for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
            window.__downloads.push({ name, b64: btoa(s) });
          });
        return;
      }
      return orig.call(this);
    };
  });
}

async function saveDownload(page, index, file) {
  await page.waitForFunction((i) => window.__downloads && window.__downloads.length > i, { timeout: 20000 }, index);
  const d = await page.evaluate((i) => window.__downloads[i], index);
  writeFileSync(file, Buffer.from(d.b64, 'base64'));
  return d.name;
}

async function waitText(page, text, timeout = 20000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
}

async function clickText(page, text, selector = 'button') {
  await page.waitForFunction(
    (t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled),
    { timeout: 20000 },
    text,
    selector,
  );
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled);
      // Prefer the most specific (shortest) match.
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(250);
}

/** The editor's «Новый объект»: from an object's card go back to the list first (its ← arrow); an empty room opens the kinds at once. */
async function addObject(page) {
  await page.evaluate(() => document.querySelector('[data-editor-view="object"] .editor-view-head button')?.click());
  await sleep(300);
  await page.evaluate(() => {
    if (document.querySelector('[data-editor-view="add"]')) return;
    [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Новый объект'))?.click();
  });
  await page.waitForSelector('[data-editor-view="add"] .profile-card', { timeout: 20000 });
  await sleep(250);
}

/** «Создать новый» in «Сабспейсы»: a card (or the button over an empty «Мои»), not a plain button since 26w45a. */
async function openCreate(page) {
  await page.waitForSelector('.sub-new:not(.sub-go), .subs-empty-actions .btn-primary', { timeout: 20000 });
  await page.evaluate(() => document.querySelector('.sub-new:not(.sub-go), .subs-empty-actions .btn-primary').click());
  await waitText(page, 'Новый сабспейс');
}

/** Clicks a button that opens the OS file picker and feeds it a file. */
async function upload(page, buttonText, file) {
  await clickText(page, buttonText);
  const input = await page.waitForSelector('body > input[type=file]', { timeout: 5000 });
  await input.uploadFile(file);
  await sleep(900);
}

async function typeInto(page, labelText, value, tag = 'input') {
  await page.evaluate(
    (l, tg) => {
      const label = [...document.querySelectorAll('label.field')].find((e) => e.querySelector('span')?.textContent.trim() === l);
      const el = label?.querySelector(tg);
      el.focus();
      el.select?.();
    },
    labelText,
    tag,
  );
  await page.keyboard.down('Control');
  await page.keyboard.press('a');
  await page.keyboard.up('Control');
  await page.keyboard.type(value);
  await page.keyboard.press('Tab');
  await sleep(200);
}

async function nudgeSlider(page, labelText, key, times) {
  await page.evaluate((l) => {
    const s = [...document.querySelectorAll('.slider')].find((e) => e.querySelector('span')?.textContent.trim() === l);
    s.querySelector('input').focus();
  }, labelText);
  for (let i = 0; i < times; i++) await page.keyboard.press(key);
}

const state = (page) =>
  page.evaluate(() => {
    const app = window.__antiVoid;
    const s = app.screen.get();
    if (s.name !== 'game') return { screen: s.name };
    const c = s.session.client;
    return {
      screen: 'game',
      room: c.room.get(),
      role: c.role.get(),
      objects: c.state.subspace.objects.map((o) => ({ id: o.id, kind: o.kind, asset: o.sprite.assetId, frames: o.sprite.frameCount, fw: o.sprite.frameWidth, playing: o.animation.playing, rules: o.rules.length, hitbox: o.hitbox })),
      music: c.state.subspace.music,
      version: c.state.version,
    };
  });

async function waitScreen(page, name, timeout = 30000) {
  await page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
  await sleep(300);
}

async function waitGame(page) {
  await waitScreen(page, 'game', 40000);
  await sleep(1500);
}

/** Clicks the big submit button (its label repeats the tab name on the auth screen). */
const clickPrimaryBig = (page) => page.evaluate(() => document.querySelector('.btn-primary.btn-big:not([disabled])')?.click());

/** The account form (26w43a+): a password strong enough for the meter, typed for real (React keeps the fields). */
const PASSWORD = 'Secret-pass-24';
async function typeSel(page, selector, value, index = 0) {
  const els = await page.$$(selector);
  await els[index].click();
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.type(value);
}

async function register(page, username) {
  await waitScreen(page, 'auth');
  await clickText(page, 'Регистрация', '.segmented button');
  await typeSel(page, 'input[autocomplete="username"]', username);
  await typeSel(page, 'input[type="password"]', PASSWORD, 0);
  await typeSel(page, 'input[type="password"]', PASSWORD, 1);
  await clickText(page, 'Мне есть 18', '.age-pick button');
  await clickPrimaryBig(page);
  await waitScreen(page, 'home');
}

async function login(page, username) {
  await waitScreen(page, 'auth');
  await typeSel(page, 'input[autocomplete="username"]', username);
  await typeSel(page, 'input[type="password"]', PASSWORD, 0);
  await clickPrimaryBig(page);
  await waitScreen(page, 'home');
}

/** Quick Матия: default white creature with a name, saved to the library. */
async function quickMatia(page, name) {
  await clickText(page, 'Создать Матию');
  await waitText(page, 'Не закрывайте страницу');
  await typeInto(page, 'Имя', name);
  await clickText(page, 'Дальше');
  await clickText(page, 'Сохранить Матию');
}

const bubbles = (p) => p.evaluate(() => [...document.querySelectorAll('.bubble')].map((b) => b.textContent));
const chips = (p) => p.evaluate(() => [...document.querySelectorAll('.players .chip')].map((e) => e.textContent));

// ─────────────────────────────────────────────────────────────
async function serverScenario() {
  const suffix = Math.random().toString(36).slice(2, 6);
  const ownerName = `oblako_${suffix}`;
  const guestName = `gost_${suffix}`;

  log('== owner signs up and creates a permanent subspace');
  const host = await newPage('owner');
  await host.goto(url());
  await register(host, ownerName);
  await installDownloadHook(host);
  check(true, `account @${ownerName} registered`);
  await host.screenshot({ path: `${OUT}/01-home.png` });

  await clickText(host, 'Сёрфинг Сабспейсов');
  await waitScreen(host, 'worlds');
  await openCreate(host);
  await typeInto(host, 'Название', 'Комната Облачка');
  await waitText(host, 'Свободен ✓');
  const handle = await host.evaluate(() => [...document.querySelectorAll('.dialog input.mono')][0]?.value);
  check(handle === 'komnata_oblachka', `@id suggested from the name: @${handle}`);
  await host.screenshot({ path: `${OUT}/02-create-subspace.png` });
  await clickText(host, 'Создать и войти');
  await waitText(host, 'Сначала - Матия');

  log('== Матия editor: GIF head, sheet arm, facing, draft recovery');
  await clickText(host, 'Создать Матию');
  await waitText(host, 'Не закрывайте страницу и не перезагружайте её во время редактирования.');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'blink.gif'));
  check(await host.evaluate(() => document.body.innerText.includes('Нужна картинка 256 × 240 px')), 'GIF of another size gets the calm size note');
  await clickText(host, 'Подогнать размер под картинку');
  await sleep(600);
  await clickText(host, 'Туловище', '.part-pill');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'torso.png'));
  await clickText(host, 'Левая рука', '.part-pill');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'arm-sheet.png'));
  check(await host.evaluate(() => document.body.innerText.includes('4 кадра в листе')), 'sprite sheet detected: 4 frames');
  await clickText(host, 'влево', '.segmented button');
  await typeInto(host, 'Имя', 'Облачко');
  await clickText(host, 'идёт', '.segmented button');
  await sleep(1500); // debounced draft autosave
  await host.screenshot({ path: `${OUT}/03-editor-facing.png` });

  await host.reload();
  await host.waitForFunction(() => window.__antiVoid?.dialog.get()?.kind === 'draft', { timeout: 30000 });
  await clickText(host, 'Продолжить');
  await waitText(host, 'Не закрывайте страницу');
  const restored = await host.evaluate(() => {
    const s = window.__antiVoid.screen.get();
    return { name: s.character.name, head: s.character.parts.head.sprite, facing: s.character.artFacing };
  });
  check(restored.name === 'Облачко' && restored.head.assetId && restored.head.frameWidth === 48 && restored.facing === 'left', `draft restored with GIF head and facing (${JSON.stringify(restored)})`);
  await installDownloadHook(host);
  await clickText(host, 'Дальше');
  await clickText(host, 'Сохранить Матию');
  // Saving from the Матия step continues where we were heading: into the new subspace.
  await waitGame(host);
  let st = await state(host);
  check(st.role === 'owner' && st.room.handle === 'komnata_oblachka' && st.objects.length === 0, `inside @${st.room.handle} as owner, empty room`);
  const lib = await host.evaluate(() => window.__antiVoid.matias.get().map((m) => ({ name: m.name, facing: m.artFacing })));
  check(lib.length === 1 && lib[0].facing === 'left', `Матия stored in the library: ${JSON.stringify(lib)}`);

  log('== objects: GIF poster, sheet re-split, AUTO hitbox, a rule');
  await clickText(host, 'Редактор');
  await addObject(host);
  await sleep(250);
  await clickText(host, 'Настенный', '.profile-card');
  await waitText(host, 'Название');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'blink.gif'));
  await waitText(host, 'Анимированный GIF');
  await addObject(host);
  await clickText(host, 'Пространственный', '.profile-card');
  await waitText(host, 'Загрузить картинку');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'lamp-sheet.png'));
  // «Кадров в листе» lives in «Анимация...» now: cut the strip in two there.
  await clickText(host, 'Анимация...');
  await host.waitForSelector('.anim-cut input', { timeout: 20000 });
  await host.click('.anim-cut input');
  await host.keyboard.down('Control');
  await host.keyboard.press('KeyA');
  await host.keyboard.up('Control');
  await host.keyboard.type('2');
  await host.keyboard.press('Enter');
  await clickText(host, 'Разрезать', '.anim-dialog button');
  await clickText(host, 'Готово', '.anim-dialog button');
  await sleep(800);
  // Rules live on the card's «Поведение» tab (26w40c+); «Простой» adds one right there.
  await clickText(host, 'Поведение', '.editor-tabs-row button');
  await clickText(host, 'Добавить правило', '.simple-rules button');
  await sleep(500);
  await host.evaluate(() => {
    const ta = [...document.querySelectorAll('.simple-rules textarea, .rule textarea')][0];
    ta.focus();
    ta.select();
  });
  await host.keyboard.type('Дверь открыта');
  await host.keyboard.press('Tab');
  await sleep(600);
  await addObject(host);
  await clickText(host, 'Пространственный', '.profile-card');
  // The card keeps the last tab («Поведение» after the rule): the picture is on «Вид».
  await clickText(host, 'Вид', '.editor-tabs-row button');
  await waitText(host, 'Загрузить картинку');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'arch.png'));
  await sleep(1200);
  // «Хитбокс» is on the «Ещё» tab of the «Полный» editor now.
  await clickText(host, 'Полный', '.editor-mode button');
  await clickText(host, 'Ещё', '.editor-tabs-row button');
  await clickText(host, 'Хитбокс', '.section > button');
  await sleep(500);
  await host.screenshot({ path: `${OUT}/04-hitbox-editor.png` });
  await clickText(host, 'Простой', '.editor-mode button');
  await clickText(host, 'Готово');
  await sleep(800);
  st = await state(host);
  const poster = st.objects.find((o) => o.kind === 'wall');
  const [lamp, arch] = st.objects.filter((o) => o.kind === 'spatial');
  check(poster?.asset && poster.frames === 1 && poster.playing, `GIF poster placed and playing (${JSON.stringify(poster)})`);
  check(lamp?.frames === 2 && lamp.fw === 200 && lamp.playing && lamp.rules === 1, `«Анимация...» «Кадров в листе» re-splits the uploaded sheet (frames ${lamp?.frames}, frame ${lamp?.fw}px)`);
  check(arch?.hitbox.mode === 'auto' && arch.hitbox.rects.length >= 2, `AUTO hitbox fitted to the arch: ${arch?.hitbox.rects.length} rectangles`);
  await host.screenshot({ path: `${OUT}/05-room-objects.png` });

  log('== background music: add a file, it plays for the room');
  await clickText(host, 'Музыка');
  await waitText(host, 'Плейлист');
  await upload(host, 'Файл (mp3, ogg, wav...)', path.join(SPRITES, 'tune.wav'));
  await sleep(1200);
  st = await state(host);
  check(st.music.tracks.length === 1 && st.music.playing && st.music.playback.trackId === st.music.tracks[0].id, `music track added and playing (${st.music.tracks[0]?.name})`);
  await host.screenshot({ path: `${OUT}/06-music.png` });
  await clickText(host, 'Готово');

  log('== privacy: password');
  await clickText(host, 'Меню');
  await clickText(host, 'Настройки сабспейса');
  await host.waitForSelector('.dialog input[type=password]');
  await host.type('.dialog input[type=password]', 'pa55word');
  await clickText(host, 'Установить');
  await sleep(500);
  check(await host.evaluate(() => window.__antiVoid.screen.get().session.client.settings.get()?.hasPassword), 'password set');
  await host.screenshot({ path: `${OUT}/07-settings.png` });
  await clickText(host, 'Закрыть');

  log('== a second person enters by @id with the password');
  const guest = await newPage('guest');
  await guest.goto(url());
  await register(guest, guestName);
  await installDownloadHook(guest);
  await clickText(guest, 'Войти по @id');
  await guest.type('input.idw-input', '@komnata_oblachka');
  await clickText(guest, 'Подключиться');
  await waitText(guest, 'Сначала - Матия');
  await quickMatia(guest, 'Гость');
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name === 'join' && window.__antiVoid.screen.get().needPassword, { timeout: 20000 });
  check(true, 'password asked');
  await guest.type('input[type=password]', 'nope');
  await clickText(guest, 'Подключиться');
  await guest.waitForFunction(() => window.__antiVoid.screen.get().error === 'join_wrongPassword', { timeout: 20000 });
  check(true, 'wrong password refused');
  await guest.type('input[type=password]', 'pa55word');
  await clickText(guest, 'Подключиться');
  await waitGame(guest);
  let gs = await state(guest);
  check(gs.role === 'guest' && gs.objects.length === 3 && gs.music.playing, `guest is in: ${gs.objects.length} objects, music playing`);
  await sleep(2500);
  const assetsOk = await guest.evaluate(async (ids) => {
    const a = window.__antiVoid.persistence.assets;
    return (await Promise.all(ids.map((id) => a.has(id)))).every(Boolean);
  }, [...st.objects.map((o) => o.asset), st.music.tracks[0].source.assetId]);
  check(assetsOk, 'sprites, GIF and music arrived from the server (checksummed)');
  check((await chips(host)).some((p) => p.includes('Гость')), 'owner sees the guest in the player list');

  log('== interaction from the guest → synced effect');
  await guest.evaluate(() => {
    const app = window.__antiVoid;
    const obj = app.screen.get().session.client.state.subspace.objects.find((o) => o.kind === 'spatial' && o.rules.length);
    app.game.teleport(obj.position.x + 0.6, obj.position.z + 0.6);
  });
  await sleep(300);
  await guest.keyboard.press('KeyE');
  await sleep(1200);
  check((await bubbles(guest)).includes('Дверь открыта') && (await bubbles(host)).includes('Дверь открыта'), 'both see the speech bubble');

  log('== moderation: co-editor, @id change, ban');
  await host.bringToFront();
  await clickText(host, 'Гость', '.players .chip');
  await clickText(host, 'Сделать соредактором');
  await guest.waitForFunction(() => window.__antiVoid.screen.get().session.client.role.get() === 'editor', { timeout: 10000 });
  check(true, 'guest became a co-editor');
  await guest.bringToFront();
  await clickText(guest, 'Редактор');
  await addObject(guest);
  await sleep(250);
  await clickText(guest, 'Настенный', '.profile-card');
  await sleep(1200);
  await clickText(guest, 'Готово');
  st = await state(host);
  check(st.objects.length === 4, `co-editor's object reached the owner (${st.objects.length})`);

  await host.bringToFront();
  await clickText(host, 'Меню');
  await clickText(host, 'Настройки сабспейса');
  await typeInto(host, '@id сабспейса', 'oblachko_home');
  await clickText(host, 'Сохранить', '.dialog button');
  await waitText(host, 'Сохранено');
  gs = await state(guest);
  check(gs.room.handle === 'oblachko_home' && gs.room.id === st.room.id, `@id changed live, same subspace id (${gs.room.id})`);
  await clickText(host, 'Закрыть');

  await guest.evaluate(() => {
    window.__sawBan = false;
    new MutationObserver(() => {
      if (document.body.textContent.includes('Вас заблокировали')) window.__sawBan = true;
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await clickText(host, 'Гость', '.players .chip');
  await clickText(host, 'Заблокировать', '.menu-pop button');
  await clickText(host, 'Заблокировать', '.dialog button');
  await guest.waitForFunction(() => window.__antiVoid.screen.get().name !== 'game', { timeout: 10000 });
  // The reason is a toast that comes and goes by itself: watch for it, instead of looking at the right moment.
  check(await guest.evaluate(() => window.__sawBan === true), 'banned guest was shown out with the reason');
  await clickText(guest, 'Назад').catch(() => undefined);
  await waitScreen(guest, 'home').catch(() => undefined);
  await clickText(guest, 'Войти по @id');
  await guest.type('input.idw-input', '@oblachko_home');
  await clickText(guest, 'Подключиться');
  await guest.waitForFunction(() => window.__antiVoid.screen.get().error === 'join_banned', { timeout: 20000 });
  check(true, 'banned guest cannot come back');
  await guest.close();

  log('== permanence: the owner on another device');
  await clickText(host, 'Меню');
  await clickText(host, 'Выйти');
  await waitScreen(host, 'worlds');
  await waitText(host, 'oblachko_home');
  await host.screenshot({ path: `${OUT}/08-worlds-list.png` });
  await host.close();

  const device2 = await newPage('owner-2');
  await device2.goto(url());
  await login(device2, ownerName);
  const lib2 = await device2.evaluate(async () => {
    const app = window.__antiVoid;
    const m = app.character.get();
    return { name: m?.name, head: m ? await app.persistence.assets.has(m.parts.head.sprite.assetId) : false };
  });
  check(lib2.name === 'Облачко' && lib2.head, 'Матия and its images come along to a new device');
  await clickText(device2, 'Сёрфинг Сабспейсов');
  await waitText(device2, 'oblachko_home');
  await clickText(device2, 'Играть');
  await waitGame(device2);
  const again = await state(device2);
  check(again.objects.length === 4 && again.music.tracks.length === 1 && again.room.handle === 'oblachko_home', `subspace kept everything: ${again.objects.length} objects, music, @${again.room.handle}`);
  await device2.screenshot({ path: `${OUT}/09-second-device.png` });
  await device2.close();
}

/** GitHub Pages edition: no server; the room runs in the host's tab and is found by @id. */
async function pagesScenario() {
  const PAGES = process.env.PAGES_BASE ?? 'http://localhost:8095/';
  const handle = `e2e_${Math.random().toString(36).slice(2, 8)}`;
  log('== pages: host creates a subspace in the browser');
  const host = await newPage('pages-host');
  await host.goto(`${PAGES}?e2e=1`);
  await waitScreen(host, 'home');
  await clickText(host, 'Сёрфинг Сабспейсов');
  await openCreate(host);
  await typeInto(host, 'Название', 'P2P');
  await typeInto(host, '@id сабспейса', handle);
  await clickText(host, 'Создать и войти');
  await waitText(host, 'Сначала - Матия');
  await quickMatia(host, 'Хозяин');
  await waitGame(host);
  await host.waitForFunction(() => window.__antiVoid.screen.get().session.signaling.get() === 'online', { timeout: 30000 }).catch(() => undefined);
  const online = await host.evaluate(() => window.__antiVoid.screen.get().session.signaling.get());
  check(online === 'online', `announced at the broker as @${handle} (${online})`);

  const guest = await newPage('pages-guest');
  await guest.goto(`${PAGES}?e2e=1&join=@${handle}`);
  await waitText(guest, 'Сначала - Матия');
  await quickMatia(guest, 'Гость');
  await waitGame(guest);
  const gs = await state(guest);
  check(gs.role === 'guest' && gs.room.handle === handle, `guest joined @${handle} over WebRTC`);
  check((await chips(host)).some((p) => p.includes('Гость')), 'host sees the guest');
  await host.close();
  await guest.close();
}

try {
  if (MODE === 'all' || MODE === 'server') await serverScenario();
  if (MODE === 'all' || MODE === 'pages') await pagesScenario();
} catch (err) {
  failures++;
  log('FAILED:', err.message);
  for (const p of (await browser.pages()).filter((p) => p.__name)) await p.screenshot({ path: `${OUT}/fail-${p.__name}.png` }).catch(() => undefined);
}
await browser.close();
log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
