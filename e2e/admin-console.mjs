// The staff's Ctrl+K console: opens for an admin over any screen, runs commands against the real
// API, gives each command's full help («mute help»), resizes, and carries the old chat commands
// (fly, size, hide...) and the debug ones (info, pos, move, perf, js...). A "/" line in the chat
// now only points to the console.
//   BASE=http://127.0.0.1:8123/ ADMIN=amintest42 ADMIN_PASS=... node e2e/admin-console.mjs   HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8123/';
const ADMIN = process.env.ADMIN ?? 'amintest42';
const ADMIN_PASS = process.env.ADMIN_PASS ?? 'bluecow';
const OUT = 'e2e/out/admin-console';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ok', what);
  else {
    failures++;
    log('  FAIL', what);
  }
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const press = async () => {
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyK');
  await page.keyboard.up('Control');
};
const output = () => page.evaluate(() => document.querySelector('.admin-console-out')?.textContent ?? '');
/** Runs a command and gives what it printed (the output after its own line). */
const run = async (cmd) => {
  const before = (await output()).length;
  await page.type('.admin-console input', cmd);
  await page.keyboard.press('Enter');
  await sleep(150);
  await page.waitForFunction(() => !document.querySelector('.admin-console-bar')?.textContent?.includes('…'), { timeout: 15000 });
  await sleep(250);
  return (await output()).slice(before);
};

try {
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 240000 });
  const r = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), ADMIN, ADMIN_PASS);
  if (r) throw new Error(`login: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => ['home', 'matiaChoice', 'editor'].includes(window.__antiVoid?.screen.get().name), { timeout: 60000 });
  await sleep(1500);

  log('outside a room');
  await press();
  await page.waitForSelector('.admin-console input', { timeout: 5000 });
  check(true, 'Ctrl+K opens the console');
  check(await page.evaluate(() => document.activeElement?.closest('.admin-console') !== null), 'the command line has the focus');
  check(/(сейчас играют|playing): \d+/.test(await run('stats')), 'stats prints the site numbers');
  check((await run(`who ${ADMIN}`)).includes(`@${ADMIN}`), 'who finds the admin');
  const list = await run('help');
  check(['mute', 'fly', 'summon', 'perf', 'js', 'win'].every((c) => list.includes(c)), 'help lists the moved and the debug commands');
  const mute = await run('mute help');
  check(mute.includes('10m, 1h, 1d, 1w') && mute.includes('unshut'), '«mute help» gives the full help');
  check((await run('help ban')).includes('mo'), '«help ban» works too');
  check((await run('fly ?')).includes('fly'), '«fly ?» works too');
  check(/(только в комнате|in a room only)/.test(await run('fly')), 'fly outside a room says why not');
  check((await run('info')).includes('client 26w'), 'info shows the versions');
  check((await run('js 1 + 2')).includes('3'), 'js evaluates');
  check((await run('js const a = 2; return a * 5')).includes('10'), 'js runs statements');
  await run('win 700x300');
  const box = await page.evaluate(() => {
    const b = document.querySelector('.admin-console').getBoundingClientRect();
    return { w: Math.round(b.width), h: Math.round(b.height) };
  });
  check(box.w === 700 && box.h === 300, `win resizes the window (${box.w}x${box.h})`);
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.admin-console')).resize === 'both'), 'the corner can resize it');
  await run('win reset');

  log('in a room');
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    if (!a.character.get()) {
      a.createMatia({ kind: 'home' });
      await new Promise((res) => setTimeout(res, 400));
      await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
    }
  });
  await sleep(800);
  const made = await page.evaluate(() => window.__antiVoid.createSubspace('Консоль', `cons${Math.random().toString(36).slice(2, 6)}`, null));
  if (made) throw new Error(`createSubspace: ${made}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  await sleep(2500);
  // The tutorial offer, if any.
  await page.evaluate(() => [...document.querySelectorAll('.dialog button')].find((b) => b.textContent.trim() === 'Нет')?.click());
  await sleep(500);

  await page.evaluate(() => window.__antiVoid.game.sendChat('/fly'));
  await sleep(300);
  const chat = await page.evaluate(() => window.__antiVoid.game.stores.chat.get().map((l) => l.system ?? l.text));
  check(chat.includes('adminMoved'), 'a "/" line in the chat points to the console');
  check(!(await page.evaluate(() => window.__antiVoid.game.adminModesNow().includes('fly'))), 'and does not switch fly on');

  await press();
  await page.waitForSelector('.admin-console input', { timeout: 5000 });
  check(/fly: (вкл|on)/.test(await run('fly')), 'fly switches on');
  check(await page.evaluate(() => window.__antiVoid.game.adminModesNow().includes('fly')), 'the game has fly on');
  check((await run('modes')).includes('+fly'), 'modes shows it');
  await run('fly');
  check(!(await page.evaluate(() => window.__antiVoid.game.adminModesNow().includes('fly'))), 'fly switches off again');
  check((await run('size 2')).includes('2'), 'size 2');
  check(/(от|to)/.test(await run('size 9')), 'size 9 is refused');
  await run('size');
  check(/(невидимка: вкл|invisible: on)/.test(await run('hide')), 'hide on');
  await sleep(500);
  check(await page.evaluate(() => window.__antiVoid.game.session.client.hidden.get()), 'the room has us hidden');
  await run('hide');
  check(/x -?\d/.test(await run('pos')), 'pos prints the position');
  const moved = await run('move 0.5 0.5');
  const p = await page.evaluate(() => window.__antiVoid.game.selfPosition());
  check(Math.abs(p.x - 0.5) < 0.01 && Math.abs(p.z - 0.5) < 0.01, `move puts the Matia there (${moved.trim()})`);
  check((await run('players')).includes(`@${ADMIN}`), 'players lists us');
  check(/calls \d+ · triangles \d+/.test(await run('perf')), 'perf shows the renderer numbers');
  check(/room \S+ @cons/.test(await run('where')), 'where shows the room');
  check(/(объявлено|announced)/.test(await run('say проверка консоли')), 'say');
  await page.screenshot({ path: `${OUT}/room.png` });

  await page.keyboard.press('Escape');
  await sleep(300);
  check(!(await page.$('.admin-console')), 'Esc closes it');
  await press();
  await page.waitForSelector('.admin-console', { timeout: 5000 });
  check((await output()).includes('stats'), 'the output stays after reopening');
  await press();
  await sleep(300);
  check(!(await page.$('.admin-console')), 'Ctrl+K closes it again');
  check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
} catch (e) {
  failures++;
  log('ERROR', e.message);
  await page.screenshot({ path: `${OUT}/error.png` }).catch(() => {});
} finally {
  await browser.close();
}
log(failures ? `${failures} failed` : 'all ok');
process.exit(failures ? 1 : 0);
