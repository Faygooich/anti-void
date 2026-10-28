// A Blinkie set to «В главное меню»: the EXIT button, the pixel veil, and out to the menu.
// Needs a server with a fresh DATA_DIR:
//   npm run build && PORT=8091 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8091/ node e2e/blinkie-menu.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8091/';
const OUT = 'e2e/out/blinkie-menu';
mkdirSync(OUT, { recursive: true });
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

const waitScreen = (page, name, timeout = 30000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);
const waitText = (page, text, timeout = 20000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
const screenName = (page) => page.evaluate(() => window.__antiVoid.screen.get().name);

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

async function scenario() {
  const sfx = Math.random().toString(36).slice(2, 6);
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1280, height: 800 });
  page.on('pageerror', (e) => log('PAGEERROR', e.message));
  page.on('console', (m) => m.type() === 'error' && log('console', m.text()));

  await page.goto(`${BASE}?e2e=1`);
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `exit_${sfx}`);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Выходящая' }, { kind: 'home' });
  });
  await page.evaluate((h) => window.__antiVoid.createSubspace('Комната', h, null), `room_${sfx}`);
  await waitScreen(page, 'game', 40000);
  await sleep(1500);

  log('== a Blinkie switched to the main menu');
  await clickText(page, 'Редактор');
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Новый объект'))?.click());
  await sleep(250);
  await clickText(page, 'Блинк', '.profile-card');
  await waitText(page, 'Куда ведёт');
  await clickText(page, 'В главное меню', '.segmented button');
  await sleep(700);
  await page.screenshot({ path: `${OUT}/01-editor.png` });
  const b = await page.evaluate(() => {
    const o = window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.rules.some((r) => r.actions.some((a) => a.type === 'goToSubspace')));
    return o ? { x: o.position.x, z: o.position.z, action: o.rules[0].actions[0] } : null;
  });
  check(b?.action.toMenu === true, `saved as leading to the menu (${JSON.stringify(b?.action)})`);
  check(!(await page.evaluate(() => document.body.innerText.includes('Куда ведёт'))), 'the @id field is hidden');
  check(await page.evaluate(() => document.body.innerText.includes('выйдет из сабспейса')), 'the hint says where it leads');
  await clickText(page, 'Готово');
  await sleep(800);
  for (let i = 0; i < 5; i++) await page.keyboard.press('Equal');
  await page.evaluate((p) => window.__antiVoid.game.teleport(p.x - 0.6, p.z + 1.2), b);
  await sleep(1200);
  await page.screenshot({ path: `${OUT}/02-exit-button.png` });

  log('== through it: out to the menu');
  await page.evaluate((p) => window.__antiVoid.game.teleport(p.x + 0.25, p.z + 0.25), b);
  await sleep(500);
  log('   hint:', await page.evaluate(() => document.querySelector('.hint-pill')?.textContent ?? '(none)'));
  await page.keyboard.press('KeyE');
  const frames = [];
  const t0 = Date.now();
  for (let i = 0; i < 12 && Date.now() - t0 < 3000; i++) {
    const on = await page.evaluate(() => document.documentElement.dataset.portal === 'on');
    await page.screenshot({ path: `${OUT}/03-out-${String(i).padStart(2, '0')}.png` });
    frames.push({ t: Date.now() - t0, on, screen: await screenName(page) });
  }
  log('   frames', frames.map((f) => `${f.t}ms${f.on ? '▓' : '·'}${f.screen[0]}`).join(' '));
  check(frames.some((f) => f.on && f.screen === 'game'), 'the veil covered the room before leaving');
  await waitScreen(page, 'worlds', 10000);
  await sleep(400);
  check(!(await page.evaluate(() => document.documentElement.dataset.portal === 'on')), 'in the menu, the veil is gone');
  await page.screenshot({ path: `${OUT}/04-menu.png` });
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
