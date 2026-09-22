// End-to-end walk through the Definition of Done in real Firefox (two isolated browser
// contexts = two devices). Needs the game built and served:
//   npm run build && PORT=8090 npm run server      (or any static host + BASE=...)
//   npm run e2e                                    BASE, HEADED=1, MODE=p2p|server|all
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8090/';
const MODE = process.env.MODE ?? 'all';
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
      code: s.session.code.get(),
      role: s.session.role,
      objects: c.state.subspace.objects.map((o) => ({ id: o.id, kind: o.kind, asset: o.sprite.assetId, rules: o.rules.length })),
      version: c.state.version,
    };
  });

async function waitGame(page) {
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'game', { timeout: 40000 });
  await sleep(1500);
}

async function waitHome(page) {
  // IndexedDB creation in a fresh profile can take several seconds.
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 30000 });
  await sleep(300);
}

/** Quick Матия for a guest: default white creature with a name. */
async function quickMatia(page, name) {
  await clickText(page, 'Создать Матию');
  await waitText(page, 'Не закрывайте страницу');
  await typeInto(page, 'Имя', name);
  await clickText(page, 'Дальше: характер');
  await clickText(page, 'Подняться в свой сабспейс');
}

// ─────────────────────────────────────────────────────────────
async function p2pScenario() {
  log('== host: create a room, build a Матия');
  const host = await newPage('host');
  await host.goto(url());
  await waitHome(host);
  await installDownloadHook(host);
  await host.screenshot({ path: `${OUT}/01-home.png` });

  await clickText(host, 'Создать сабспейс');
  await waitText(host, 'Сначала — Матия');
  const code = await host.evaluate(() => document.querySelector('.chip .mono')?.textContent);
  check(/^AV-[2-9A-HJ-NP-Z]{6}$/.test(code ?? ''), `room code generated: ${code}`);

  await clickText(host, 'Создать Матию');
  await waitText(host, 'Не закрывайте страницу и не перезагружайте её во время создания Матии.');
  check(true, 'editor warning shown');

  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'head.png'));
  await clickText(host, 'Туловище', '.part-pill');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'wrong.png'));
  check(await host.evaluate(() => document.body.innerText.includes('Нужна картинка 240 × 280 px')), 'wrong image size rejected calmly');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'torso.png'));
  await clickText(host, 'Левая рука', '.part-pill');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'arm-sheet.png'));
  check(await host.evaluate(() => document.body.innerText.includes('4 кадра в листе')), 'sprite sheet detected: 4 frames');
  await clickText(host, 'Правая рука', '.part-pill');
  check(await host.evaluate(() => [...document.querySelectorAll('label.toggle')].find((l) => l.textContent.includes('Зеркальная правая рука'))?.querySelector('input').checked), 'right arm mirrors the left');
  await clickText(host, 'Левая нога', '.part-pill');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'leg.png'));
  await nudgeSlider(host, 'Рост', 'ArrowRight', 12);
  await nudgeSlider(host, 'Размер головы', 'ArrowLeft', 8);
  await typeInto(host, 'Имя', 'Облачко');
  await sleep(1500); // debounced draft autosave
  await host.screenshot({ path: `${OUT}/02-editor.png` });

  log('== reload during creation → draft recovery');
  await host.reload();
  await host.waitForFunction(() => window.__antiVoid?.dialog.get()?.kind === 'draft', { timeout: 30000 });
  check(true, 'dialog "Найден черновик Матии"');
  await clickText(host, 'Продолжить');
  await waitText(host, 'Не закрывайте страницу');
  const restored = await host.evaluate(() => {
    const s = window.__antiVoid.screen.get();
    return { name: s.character.name, head: s.character.parts.head.sprite.assetId, arm: s.character.parts.leftArm.sprite.frameCount, height: s.character.proportions.height };
  });
  check(restored.name === 'Облачко' && restored.head && restored.arm === 4 && restored.height > 1, `draft restored (${JSON.stringify(restored)})`);
  await installDownloadHook(host);

  await clickText(host, 'Дальше: характер');
  await waitText(host, 'Какой характер у Матии?');
  await clickText(host, 'Энергичный', '.profile-card');
  await host.screenshot({ path: `${OUT}/03-character.png` });
  await clickText(host, 'Подняться в свой сабспейс');
  const matiaName = await saveDownload(host, 0, `${OUT}/matia.subspace`);
  check(matiaName.endsWith('.subspace'), `.subspace downloaded: ${matiaName}`);
  await waitText(host, 'Куда подняться?');
  // The page is served by the LAN server, which would be the default: pick P2P explicitly.
  await clickText(host, 'В этой вкладке (P2P)');
  const code2 = await host.evaluate(() => document.querySelector('.room-code')?.textContent);
  check(/^AV-/.test(code2 ?? ''), `room code shown large: ${code2}`);
  await clickText(host, 'Создать новый');
  await waitGame(host);
  let st = await state(host);
  check(st.objects.length === 0, 'new subspace is completely empty');
  await host.screenshot({ path: `${OUT}/04-empty-room.png` });

  log('== objects: wall poster + spatial object with Interact → text');
  await clickText(host, 'Создать объект');
  await clickText(host, 'Настенный', '.profile-card');
  await waitText(host, 'Название');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'poster.png'));
  await sleep(600);
  await clickText(host, 'Новый объект');
  await clickText(host, 'Пространственный', '.profile-card');
  await waitText(host, 'Кадров в листе');
  await typeInto(host, 'Кадров в листе', '2');
  await upload(host, 'Загрузить картинку', path.join(SPRITES, 'lamp-sheet.png'));
  await clickText(host, 'Взаимодействие', '.section > button');
  await clickText(host, 'Добавить правило');
  await sleep(300);
  await host.evaluate(() => {
    const ta = [...document.querySelectorAll('.rule textarea')][0];
    ta.focus();
    ta.select();
  });
  await host.keyboard.type('Дверь открыта');
  await host.keyboard.press('Tab');
  await sleep(800);
  await host.screenshot({ path: `${OUT}/05-object-editor.png` });
  await clickText(host, 'Готово');
  await sleep(800);
  st = await state(host);
  const wall = st.objects.find((o) => o.kind === 'wall');
  const spatial = st.objects.find((o) => o.kind === 'spatial');
  check(wall?.asset && spatial?.asset && spatial.rules === 1, `poster on a wall and a spatial object with a rule (${JSON.stringify(st.objects)})`);
  await host.screenshot({ path: `${OUT}/06-room-with-objects.png` });

  await clickText(host, 'Меню');
  await clickText(host, 'Сохранить сабспейс');
  const roomFile = await saveDownload(host, 1, `${OUT}/room.subspace`);
  check(roomFile.endsWith('.subspace'), `subspace saved to a file: ${roomFile}`);
  const zip = readFileSync(`${OUT}/room.subspace`);
  check(zip[0] === 0x50 && zip[1] === 0x4b, '.subspace is a ZIP container');

  log('== guest joins by code over P2P');
  const guest = await newPage('guest');
  await guest.goto(url());
  await waitHome(guest);
  await installDownloadHook(guest);
  await clickText(guest, 'Подключиться по коду');
  await guest.type('input.input-code', st.code);
  await clickText(guest, 'P2P', '.segmented button');
  await clickText(guest, 'Подключиться');
  await waitText(guest, 'Сначала — Матия');
  await quickMatia(guest, 'Гость');
  await host.evaluate(() => {
    window.__moves = 0;
    window.__antiVoid.screen.get().session.client.events.on('playerMove', () => window.__moves++);
  });
  await waitGame(guest);
  const gs = await state(guest);
  check(gs.role === 'guest' && gs.objects.length === 2, `guest received the room: ${gs.objects.length} objects, v${gs.version}`);
  await sleep(2500);
  const assetsOk = await guest.evaluate(async (ids) => {
    const a = window.__antiVoid.persistence.assets;
    return (await Promise.all(ids.map((id) => a.has(id)))).every(Boolean);
  }, st.objects.map((o) => o.asset));
  check(assetsOk, 'sprites arrived over the DataChannel and were cached (checksummed)');
  const hostPlayers = await host.evaluate(() => [...document.querySelectorAll('.players .chip')].map((e) => e.textContent));
  check(hostPlayers.some((p) => p.includes('Гость')), `host sees the guest: ${hostPlayers.join(' | ')}`);
  const guestHasHostChar = await guest.evaluate(async () => {
    const players = window.__antiVoid.screen.get().session.client.initialPlayers;
    const head = players[0]?.character.parts.head.sprite.assetId;
    return players[0]?.info.name === 'Облачко' && head && (await window.__antiVoid.persistence.assets.has(head));
  });
  check(guestHasHostChar, "guest sees the host's Матия and got its sprites");

  log('== interaction from the guest → synced effect');
  await guest.bringToFront();
  // Step next to the object (spawn points are spread out randomly), then press E.
  await guest.evaluate(() => {
    const app = window.__antiVoid;
    const obj = app.screen.get().session.client.state.subspace.objects.find((o) => o.kind === 'spatial');
    app.game.teleport(obj.position.x + 0.6, obj.position.z + 0.6);
  });
  await sleep(300);
  await guest.keyboard.press('KeyE');
  await sleep(1200);
  const bubbles = async (p) => p.evaluate(() => [...document.querySelectorAll('.bubble')].map((b) => b.textContent));
  check((await bubbles(guest)).includes('Дверь открыта'), 'guest sees the speech bubble');
  check((await bubbles(host)).includes('Дверь открыта'), 'host sees the same bubble (P2P)');
  await guest.screenshot({ path: `${OUT}/07-guest-view.png` });

  log('== guest movement is streamed');
  await guest.keyboard.down('KeyD');
  await sleep(900);
  await guest.keyboard.up('KeyD');
  await sleep(700);
  const moves = await host.evaluate(() => window.__moves);
  check(moves >= 3 && moves < 40, `host got throttled move updates: ${moves}`);
  await host.screenshot({ path: `${OUT}/08-host-sees-guest.png` });

  log('== a world change by the owner reaches the guest');
  await host.bringToFront();
  await clickText(host, 'Меню');
  await clickText(host, 'Объекты');
  await clickText(host, 'Новый объект');
  await clickText(host, 'Настенный', '.profile-card');
  await sleep(1200);
  await clickText(host, 'Готово');
  const g2 = await state(guest);
  check(g2.objects.length === 3, `guest sees the new object (${g2.objects.length})`);

  log('== reload the host → last subspace, then import the saved file');
  await host.reload();
  await host.waitForFunction(() => window.__antiVoid?.dialog.get()?.kind === 'lastSubspace', { timeout: 30000 });
  check(true, 'dialog "Найден последний сабспейс"');
  await clickText(host, 'Открыть');
  await waitGame(host);
  const reopened = await state(host);
  check(reopened.objects.length === 3 && reopened.code !== st.code, `autosaved room reopened with a fresh code ${reopened.code} (${reopened.objects.length} objects)`);
  await installDownloadHook(host);
  await clickText(host, 'Меню');
  await upload(host, 'Загрузить сабспейс', path.join(ABS_OUT, 'room.subspace'));
  await sleep(1200);
  const imported = await state(host);
  check(imported.objects.length === 2, `.subspace imported back: ${imported.objects.length} objects`);
  await host.close();
  await guest.close();
}

async function serverScenario() {
  log('== server-hosted room (LAN mode)');
  const host = await newPage('lan-host');
  await host.goto(url());
  await waitHome(host);
  await installDownloadHook(host);
  await host.waitForFunction(() => window.__antiVoid.serverUrl.get() !== null, { timeout: 10000 });
  check(true, 'same-origin Anti-void server detected');
  await clickText(host, 'Загрузить Матию');
  const input = await host.waitForSelector('body > input[type=file]');
  await input.uploadFile(path.join(ABS_OUT, 'matia.subspace'));
  await waitText(host, 'Облачко');
  check(true, 'Матия loaded from the downloaded .subspace');
  await clickText(host, 'Создать сабспейс');
  await waitText(host, 'Куда подняться?');
  await clickText(host, 'Создать новый');
  await waitGame(host);
  const hs = await state(host);
  check(hs.role === 'owner' && /^AV-/.test(hs.code), `server room created: ${hs.code}`);

  const guest = await newPage('lan-guest');
  await guest.goto(url(`&join=${hs.code}`));
  await guest.waitForFunction(() => window.__antiVoid?.screen.get().name === 'join', { timeout: 30000 });
  await installDownloadHook(guest);
  await guest.waitForFunction(() => window.__antiVoid.serverUrl.get() !== null, { timeout: 10000 });
  await clickText(guest, 'Подключиться');
  await waitText(guest, 'Сначала — Матия');
  await quickMatia(guest, 'Сосед');
  await waitGame(guest);
  const gs = await state(guest);
  check(gs.role === 'guest', 'guest joined the server room');
  await sleep(1000);
  const players = await host.evaluate(() => [...document.querySelectorAll('.players .chip')].map((e) => e.textContent));
  check(players.some((p) => p.includes('Сосед')), `owner sees the LAN guest: ${players.join(' | ')}`);

  log('== room survives the owner leaving');
  await host.close();
  await sleep(800);
  const still = await state(guest);
  check(still.screen === 'game', 'guest stays in the server room after the owner left');
  await guest.close();
}

try {
  if (MODE === 'all' || MODE === 'p2p') await p2pScenario();
  if (MODE === 'all' || MODE === 'server') await serverScenario();
} catch (err) {
  failures++;
  log('FAILED:', err.message);
  for (const p of (await browser.pages()).filter((p) => p.__name)) await p.screenshot({ path: `${OUT}/fail-${p.__name}.png` }).catch(() => undefined);
}
await browser.close();
log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
