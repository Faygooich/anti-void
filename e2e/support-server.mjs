// «Поддержать игру» on a real server in demo mode: a player goes through the receipt (amount, sticker,
// spot, «Оплатить»), the sticker is on the wall for another player too (nick and amount in its card),
// the admin takes it off with «Снять», and it is gone for everyone.
//   PORT=8151 DATA_DIR=<empty dir> STATIC_DIR=<built client> SUPPORT_DEMO=1 node <built server.mjs>
//   BASE=http://localhost:8151/ node e2e/support-server.mjs        HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8151/';
const OUT = 'e2e/out/support-server';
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
  timeout: 400000,
  protocolTimeout: 400000,
});
const errors = [];
const open = async (name) => {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1366, height: 860 });
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 120000 });
  let r = await page.evaluate((n) => window.__antiVoid.authenticate('register', n, 'secret-pass-77'), name);
  if (r?.error === 'auth_usernameTaken') r = await page.evaluate((n) => window.__antiVoid.authenticate('login', n, 'secret-pass-77'), name);
  if (r) throw new Error(`sign in ${name}: ${JSON.stringify(r)}`);
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'home', { timeout: 60000 });
  await sleep(3000);
  // A fresh account's own scenes (badges, the tutorial invite) out of the way.
  await page.evaluate(() => document.querySelector('.baward')?.click());
  await page.keyboard.press('Escape');
  await sleep(800);
  return page;
};
const openSupport = async (page) => {
  await page.evaluate(() => document.querySelector('.support-pop > button').click());
  await page.waitForSelector('.support-site', { timeout: 5000 });
  await page.evaluate(() => document.querySelector('.support-site').click());
  await page.waitForSelector('.sup-receipt', { timeout: 10000 });
  await sleep(1800);
};
const wallIds = (page) => page.$$eval('.sup-sticker:not(.sup-placing)', (l) => l.map((e) => e.dataset.wallSticker));

try {
  const donor = await open('donorkot');
  await openSupport(donor);
  check((await wallIds(donor)).length === 0, 'a fresh server has an empty wall (no demo stickers)');
  // 500 ₽, with the nick and the amount shown.
  await donor.focus('.sup-price-row input[type=range]');
  for (let k = 0; k < 4; k++) await donor.keyboard.press('ArrowRight');
  await donor.click('.sup-next');
  await sleep(1200);
  await donor.click('.sup-doodle');
  await donor.waitForSelector('.sup-draw canvas.drawing-pad', { timeout: 10000 });
  await sleep(800);
  const c = await donor.$eval('.sup-draw canvas.drawing-pad', (el) => el.getBoundingClientRect().toJSON());
  await donor.mouse.move(c.x + c.width * 0.2, c.y + c.height * 0.5);
  await donor.mouse.down();
  for (let k = 1; k <= 14; k++) await donor.mouse.move(c.x + c.width * (0.2 + k * 0.045), c.y + c.height * (0.5 + Math.sin(k / 2) * 0.25));
  await donor.mouse.up();
  await donor.$$eval('.sup-draw .btn-primary', (b) => b[0].click());
  await sleep(800);
  await donor.click('.sup-next'); // на стену
  await sleep(900);
  await donor.click('.sup-next'); // оплата
  await sleep(500);
  await donor.click('.sup-next'); // оплатить
  await donor.waitForSelector('.sup-thanks', { timeout: 20000 });
  await sleep(800);
  const mine = await wallIds(donor);
  check(mine.length === 1 && mine[0].startsWith('so_'), `the paid sticker is on the wall from the server (${mine})`);
  await donor.screenshot({ path: `${OUT}/donor-paid.png` });
  const stored = (await (await fetch(new URL('api/support/wall', BASE))).json()).stickers[0];
  check(!!stored?.phone && ['top', 'bottom'].includes(stored.phone.zone), `placed on a computer, it has a phone spot of its own too (${JSON.stringify(stored?.phone)})`);

  const guest = await open('guestlis');
  await openSupport(guest);
  const seen = await wallIds(guest);
  check(seen.length === 1 && seen[0] === mine[0], 'another player sees it');
  await guest.click(`[data-wall-sticker="${seen[0]}"] .sup-sticker-btn`);
  await sleep(400);
  const card = await guest.$eval(`[data-wall-sticker="${seen[0]}"] .sup-sticker-card`, (e) => e.textContent).catch(() => '');
  check(card.includes('donorkot') && card.includes('500'), `its card says who and how much (${card})`);
  check(!(await guest.$(`[data-wall-sticker="${seen[0]}"] .btn-quiet-danger`)), 'a player has no «Снять»');
  const pic = await guest.$eval(`[data-wall-sticker="${seen[0]}"] img`, (i) => ({ w: i.naturalWidth, ok: i.complete })).catch(() => null);
  check(!!pic && pic.w >= 1000, `the picture loads from the server at full size (${pic?.w} px)`);
  await guest.screenshot({ path: `${OUT}/guest-wall.png` });

  const boss = await open('faygooich');
  await openSupport(boss);
  await boss.click(`[data-wall-sticker="${seen[0]}"] .sup-sticker-btn`);
  await sleep(400);
  const removeBtn = await boss.$(`[data-wall-sticker="${seen[0]}"] .btn-quiet-danger`);
  check(!!removeBtn, 'the admin sees «Снять»');
  if (removeBtn) {
    await removeBtn.click();
    await sleep(800);
    check((await wallIds(boss)).length === 0, 'taken off for the admin');
    await guest.keyboard.press('Escape');
    await sleep(600);
    await openSupport(guest);
    check((await wallIds(guest)).length === 0, 'and for everyone');
  }
  const list = await boss.evaluate(async () => {
    const token = window.__antiVoid.backend.get().token;
    const r = await fetch('/api/admin/support', { headers: { Authorization: `Bearer ${token}` } });
    return r.ok ? r.json() : { status: r.status };
  });
  const order = list.orders?.find((o) => o.id === seen[0]);
  check(!!order && order.username === 'donorkot' && order.amount === 500 && order.stickerRemoved && !order.badgeGivenAt && list.waiting >= 1, `the author's list: the order waits for the badge, its sticker off (${JSON.stringify(order)})`);

  // A second payer, the badge only (no sticker), straight through the API.
  const second = await guest.evaluate(async () => {
    const r = await fetch('/api/support/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${window.__antiVoid.backend.get().token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 50, anon: true, hideAmount: false, sticker: null }),
    });
    return r.json();
  });
  check(second.paid === true, 'a badge-only order goes through');
  const badOne = await guest.evaluate(async () => {
    const r = await fetch('/api/support/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${window.__antiVoid.backend.get().token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 75, anon: false, hideAmount: false, sticker: null }),
    });
    return r.status;
  });
  check(badOne === 400, `an amount off the receipt's steps is refused (${badOne})`);

  // «#?!»: the admin's row of those waiting; it opens «Значки → За донаты».
  // To the home page (a reload of /support would open the receipt again over it).
  await boss.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
  await boss.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
  await sleep(3000);
  await boss.evaluate(() => document.querySelector('.baward')?.click());
  await sleep(500);
  await boss.click('.notice-circle');
  await sleep(500);
  const row = await boss.$eval('.notice-row-action', (e) => e.textContent).catch(() => '');
  check(row.includes('Благодарность') && /\d/.test(row), `«#?!» says who waits (${row})`);
  await boss.screenshot({ path: `${OUT}/notices.png` });
  await boss.click('.notice-row-action');
  await boss.waitForSelector('.sup-wait', { timeout: 15000 });
  await sleep(800);
  const names = await boss.$$eval('.sup-wait-row', (l) => l.map((e) => e.textContent));
  check(names.some((n) => n.includes('donorkot')) && names.some((n) => n.includes('guestlis')), `the list in «За донаты» (${names.length} rows)`);
  const hadBadge = await boss.evaluate(async () => (await window.__antiVoid.adminApi().adminBadges()).badges.some((b) => b.data.rule.kind === 'donation'));
  if (!hadBadge) {
    check(!!(await boss.$('.sup-wait .note')), 'no donation badge yet: it says to make one');
    // The badge «Спасибо!» made right there, then given to donorkot with a thanks.
    await boss.evaluate(() => [...document.querySelectorAll('.abadges button')].find((b) => b.textContent.includes('Новый донатный')).click());
    await boss.waitForSelector('.abadges-editor', { timeout: 10000 });
    await boss.evaluate(() => [...document.querySelectorAll('.abadges-editor button')].find((b) => b.textContent.trim() === 'Сохранить').click());
    await sleep(1500);
  }
  const donorRow = await boss.evaluateHandle(() => [...document.querySelectorAll('.sup-wait-row')].find((e) => e.textContent.includes('donorkot')));
  const input = await donorRow.$('input');
  await input.type('Спасибо, котик!');
  await boss.screenshot({ path: `${OUT}/waiting.png` });
  await boss.evaluate((r) => [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Выдать').click(), donorRow);
  await sleep(1500);
  let left = await boss.$$eval('.sup-wait-row', (l) => l.map((e) => e.textContent));
  check(!left.some((n) => n.includes('donorkot')), '«Выдать» gives the badge and takes donorkot off the list');
  const owners = await boss.evaluate(async () => {
    const api = window.__antiVoid.adminApi();
    const r = await api.adminBadges();
    const b = r.badges.find((x) => x.data.rule.kind === 'donation');
    return b ? r.owners[b.id] : -1;
  });
  check(owners >= 1, `the donation badge has its owner (${owners})`);
  await boss.evaluate(() => [...[...document.querySelectorAll('.sup-wait-row')].find((e) => e.textContent.includes('guestlis')).querySelectorAll('button')].find((b) => b.textContent.trim() === 'Уже есть').click());
  await sleep(1200);
  left = await boss.$$eval('.sup-wait-row', (l) => l.map((e) => e.textContent));
  check(!left.some((n) => n.includes('guestlis')), '«Уже есть» takes guestlis off too');
  await boss.screenshot({ path: `${OUT}/waiting-done.png` });

  // «Выдать стикер»: the money came, the sticker did not; guestlis puts one on without paying.
  await boss.$eval('.sup-grant-form input[placeholder="@"]', (el) => el.focus());
  await boss.keyboard.type('@guestlis');
  await boss.evaluate(() => [...document.querySelectorAll('.sup-wait button')].find((b) => b.textContent.trim() === 'Выдать стикер').click());
  await sleep(1200);
  const given = await boss.$$eval('.sup-wait .stack-sm', (l) => l.map((e) => e.textContent).join(' '));
  check(given.includes('guestlis') && given.includes('Выдано'), 'the admin sees the sticker given and not put on yet');
  await guest.keyboard.press('Escape');
  await sleep(600);
  await openSupport(guest);
  check(!!(await guest.$('.sup-grant')) && !(await guest.$('.sup-price-row input[type=range]')), 'the receipt says the sticker is paid already, no slider');
  await guest.click('.sup-next');
  await sleep(1200);
  await guest.click('.sup-doodle');
  await guest.waitForSelector('.sup-draw canvas.drawing-pad', { timeout: 10000 });
  await sleep(800);
  const gc = await guest.$eval('.sup-draw canvas.drawing-pad', (el) => el.getBoundingClientRect().toJSON());
  await guest.mouse.move(gc.x + gc.width * 0.3, gc.y + gc.height * 0.3);
  await guest.mouse.down();
  for (let k = 1; k <= 10; k++) await guest.mouse.move(gc.x + gc.width * (0.3 + k * 0.04), gc.y + gc.height * (0.3 + k * 0.04));
  await guest.mouse.up();
  await guest.$$eval('.sup-draw .btn-primary', (b) => b[0].click());
  await sleep(800);
  await guest.click('.sup-next'); // на стену
  await sleep(900);
  await guest.click('.sup-next'); // дальше
  await sleep(500);
  const putLabel = await guest.$eval('.sup-next', (b) => b.textContent.trim());
  check(putLabel === 'Поставить стикер', `the button puts it on instead of paying (${putLabel})`);
  await guest.evaluate(() => document.querySelector('.sup-next').click());
  await guest.waitForSelector('.sup-thanks', { timeout: 20000 });
  await sleep(800);
  const after = (await (await fetch(new URL('api/support/wall', BASE))).json()).stickers;
  check(after.some((s) => s.nick === 'guestlis' && s.amount === 300), `the given sticker is on the wall with its amount (${JSON.stringify(after.map((s) => [s.nick, s.amount]))})`);
  await guest.screenshot({ path: `${OUT}/grant-put.png` });
  const again = await guest.evaluate(async () => (await fetch('/api/support/grant', { headers: { Authorization: `Bearer ${window.__antiVoid.backend.get().token}` } })).json());
  check(again.grant === null, 'used once only');
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
if (errors.length) {
  failures++;
  log('page errors:', errors.join(' | '));
}
await browser.close();
log(failures ? `FAILED (${failures})` : 'OK');
process.exit(failures ? 1 : 0);
