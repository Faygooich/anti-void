// Donation badges, end to end on a fresh server: the admin makes one in «Значки» → «За донаты»,
// gives it to a player with a thanks, changes the thanks in the donor list, and the thanks shows in
// the award scene and on the badge's card in the player's profile (seen by another player too).
//   PORT=8141 DATA_DIR=<empty dir> STATIC_DIR=<built client> node dist-server/server.mjs
//   BASE=http://localhost:8141/ node e2e/donation-badge.mjs        HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8141/';
const OUT = 'e2e/out/donation-badge';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, what) => {
  if (!cond) failures++;
  log(cond ? '  ✓' : '  ✗', what);
};

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const errors = [];
const open = async (name) => {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1200, height: 860 });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 120000 });
  let r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-77'), name);
  if (r?.error === 'auth_usernameTaken') r = await page.evaluate((n) => window.__antiVoid.authenticate('login', n, 'secret-pass-77'), name);
  if (r) throw new Error(`sign in ${name}: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  return page;
};
/** Clicks the first button (inside `within`) whose text is exactly `text`. */
const press = (page, text, within = 'body') =>
  page.evaluate(
    (t, w) => {
      const b = [...document.querySelector(w).querySelectorAll('button')].find((x) => x.textContent.trim() === t || x.textContent.trim() === '+' + t);
      if (!b) throw new Error(`no button «${t}»`);
      b.click();
    },
    text,
    within,
  );
const typeInto = async (page, selector, text) => {
  await page.focus(selector);
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.press('Backspace');
  await page.type(selector, text);
};

try {
  const donor = await open('donorkot');
  const boss = await open('faygooich');
  // The admin's own badge scene comes first on a fresh server: tap it away.
  await sleep(4000);
  await boss.evaluate(() => document.querySelector('.baward')?.click());
  await sleep(1500);
  await boss.evaluate(() => window.__antiVoid.openAdmin());
  await boss.waitForFunction(() => window.__antiVoid.screen.get().name === 'admin', { timeout: 30000 });
  await press(boss, 'Значки');
  await boss.waitForSelector('.abadges', { timeout: 10000 });
  await sleep(500);

  // 1. «За донаты»: a sub-tab of its own; the ordinary badges are not in it.
  await press(boss, 'За донаты', '.abadges');
  await sleep(400);
  check(await boss.$eval('.abadges', (e) => e.textContent.includes('Значки за донаты')), 'the «За донаты» sub-tab opens');
  await press(boss, 'Новый донатный', '.abadges');
  await boss.waitForSelector('.abadges-editor');
  check(await boss.$eval('.abadges-editor', (e) => e.textContent.includes('Выдаётся только здесь')), 'a new one comes «За донат»');
  await press(boss, 'Сохранить', '.abadges-editor');
  await boss.waitForFunction(() => document.querySelector('.abadges-editor')?.textContent.includes('Донатеры: 0'), { timeout: 10000 });
  await boss.screenshot({ path: `${OUT}/1-tab.png` });

  // 2. Given with its thanks.
  await typeInto(boss, '.abadges-donor-new input.input', 'donorkot');
  await typeInto(boss, '.abadges-donor-new textarea', 'Спасибо, что поддержал игру! Без тебя не было бы лампочек.');
  await press(boss, 'Выдать', '.abadges-donor-new');
  await boss.waitForFunction(() => document.querySelectorAll('.abadges-donor:not(.abadges-donor-new)').length === 1, { timeout: 10000 });
  check(await boss.$eval('.abadges-donor textarea', (e) => e.value.includes('лампочек')), 'the donor list shows the thanks');

  // 3. The thanks changed in the list.
  await typeInto(boss, '.abadges-donor:not(.abadges-donor-new) textarea', 'Спасибо, котик! Ты лучший.');
  await press(boss, 'Сохранить', '.abadges-donor:not(.abadges-donor-new)');
  await boss.waitForFunction(() => document.querySelector('.abadges-owners')?.textContent.includes('сохранена'), { timeout: 10000 });
  await boss.screenshot({ path: `${OUT}/2-donors.png` });
  check(true, 'the thanks is saved');

  // The ordinary tab does not show the donation badge.
  await press(boss, 'Значки', '.abadges');
  await sleep(400);
  check(!(await boss.$eval('.abadges', (e) => e.textContent.includes('Спасибо!'))), 'the «Значки» sub-tab leaves it out');

  // 4. The player gets the award scene with the thanks.
  await donor.bringToFront();
  // A fresh page asks the server for its notices at once (a tab in the background may sleep through the push).
  await donor.reload({ waitUntil: 'domcontentloaded' });
  await donor.waitForSelector('.baward .baward-note', { timeout: 30000 });
  await sleep(2600);
  await donor.screenshot({ path: `${OUT}/3-award.png` });
  check((await donor.$eval('.baward-note', (e) => e.textContent)) === 'Спасибо, котик! Ты лучший.', 'the award scene shows the latest thanks');
  await donor.evaluate(() => document.querySelector('.baward').click());
  await sleep(3000);

  // 5. Another player opens the donor's profile: the card has the thanks.
  await boss.bringToFront();
  await boss.evaluate(() => window.__antiVoid.openProfile('donorkot'));
  await boss.waitForSelector('.bplate-slot', { timeout: 20000 });
  await sleep(800);
  await boss.evaluate(() => [...document.querySelectorAll('.bplate-slot')].at(-1).click());
  await boss.waitForSelector('.bcard', { timeout: 5000 });
  await sleep(600);
  await boss.screenshot({ path: `${OUT}/4-card.png` });
  check((await boss.$eval('.bcard', (e) => e.textContent)).includes('Ты лучший'), 'the card shows the thanks to another player');
} catch (e) {
  failures++;
  log('FAILED', e.message);
} finally {
  if (errors.length) log('page errors:', errors);
  await browser.close();
  log(failures ? `${failures} failed` : 'all green');
  process.exit(failures ? 1 : 0);
}
