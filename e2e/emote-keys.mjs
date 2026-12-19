// Characters update, step 3: emotes on keys 1..0. Settings lists «Эмоция 6..10»; a held digit plays
// its emote again each time it ends and stops when let go; a character with six emotes plays the
// sixth on key 6, at its own tempo.
// Uses the Pages edition: npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/emote-keys.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = 'e2e/out/emote-keys';
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
};
const check = (ok, what) => (ok ? log('ok', what) : fail(what));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
});
const errors = [];
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const clickText = async (text, selector = 'button') => {
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t)), { timeout: 15000 }, text, selector);
  await page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0].click();
    },
    text,
    selector,
  );
  await sleep(400);
};

/** Holds `key` for `ms`, sampling the Матия's emote; returns how many times `id` started. */
async function hold(key, id, ms) {
  await page.evaluate(() => {
    window.__seen = [];
    const g = window.__antiVoid.game;
    window.__probe = setInterval(() => window.__seen.push(g.avatar.emote), 30);
  });
  await page.keyboard.down(key);
  await sleep(ms);
  await page.keyboard.up(key);
  await sleep(4500);
  const seen = await page.evaluate(() => {
    clearInterval(window.__probe);
    return window.__seen;
  });
  let starts = 0;
  for (let i = 0; i < seen.length; i++) if (seen[i] === id && (i === 0 || seen[i - 1] !== id)) starts++;
  // A replay follows the end in the same frame: count the gaps the sampling may miss too.
  return { starts, last: seen.at(-1), seen };
}

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 90000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Эмоции', `emk${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);

// Settings → Клавиши: ten emote rows, key 5 «or earned», 6..10 on the digits 6..0.
await clickText('Меню');
await clickText('Настройки', '.menu-pop button');
await clickText('Клавиши', '.dialog button');
const rows = await page.evaluate(() =>
  [...document.querySelectorAll('.keys-row')].map((r) => [r.firstElementChild?.textContent, [...r.querySelectorAll('.key-slot')].map((b) => b.textContent).join(' | ')]).filter(([l]) => l?.startsWith('Эмоция')),
);
log(JSON.stringify(rows));
check(rows.length === 10, 'ten emote rows in Клавиши');
check(rows[4]?.[0] === 'Эмоция 5 (или полученная)', 'key 5 reads «или полученная»');
check(rows[9]?.[0] === 'Эмоция 10' && rows[9]?.[1].startsWith('0'), '«Эмоция 10» is on 0');
await page.screenshot({ path: `${OUT}/keys.png` });
await page.keyboard.press('Escape');
await sleep(300);
await page.keyboard.press('Escape');
await sleep(500);

// Calm's wave, held for 7 s: it plays again and again, then stops once let go.
// Calm's third emote is the wave (key 3).
const first = await page.evaluate(() => window.__antiVoid.game.character.profileId === 'calm' && window.__antiVoid.game.avatar.animator.profile.emotes[2]);
check(first === 'wave', 'the Матия is calm, key 3 = wave');
const held = await hold('Digit3', 'wave', 7000);
log('held: starts', held.starts, 'last', held.last);
check(held.starts >= 1 && held.last === null, 'let go, the emote ends');
const nulls = held.seen.filter((x) => x === null).length;
// Played back to back, the emote never leaves «wave» while held: one long run, at least 7 s of it.
const waved = held.seen.filter((x) => x === 'wave').length * 30;
check(waved >= 6500, `held, the emote went on for the whole hold (${waved} ms of wave, ${nulls} samples without)`);
const tapped = await hold('Digit3', 'wave', 60);
const tapMs = tapped.seen.filter((x) => x === 'wave').length * 30;
check(tapMs > 500 && tapMs < 4000, `a tap plays it once (${tapMs} ms)`);

// A character with six emotes, the sixth twice as fast: key 6 plays it.
await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const base = g.character;
  // The Матия's own (calm) numbers, with six emotes of its own: what step 4's editor will make.
  const own = { ...g.avatar.animator.profile, id: 'own_e2e', emotes: ['wave', 'hop', 'nod', 'shiver', 'wiggle', 'spin'], emoteSpeed: { spin: 2 } };
  const next = { ...base, profileId: 'own_e2e', customProfile: own };
  g.wearLook(next);
  window.__antiVoid.character.set(next);
});
await sleep(600);
const six = await hold('Digit6', 'spin', 60);
const sixMs = six.seen.filter((x) => x === 'spin').length * 30;
log('key 6: spin for', sixMs, 'ms');
check(six.starts === 1, 'key 6 plays the sixth emote');
// The emote wheel: the «Эмоции» button opens it with all six, each with its key.
const wheelOpen = () => page.evaluate(() => !!document.querySelector('.emote-wheel:not(.float-out)'));
await page.evaluate(() => document.querySelector('[data-emotes-button]').click());
await sleep(700);
const sectors = await page.evaluate(() => [...document.querySelectorAll('.emote-wheel .ew-sector')].map((g) => g.textContent.trim()));
log('wheel', JSON.stringify(sectors));
check(sectors.length === 6 && sectors[5].startsWith('6'), 'the wheel has six emotes, the last on 6');
// The pointer over the second sector (key 2, to the right of the top one): filled, its name in the centre.
const at = await page.evaluate(() => {
  const r = document.querySelector('.emote-wheel-ring').getBoundingClientRect();
  const k = r.width / 460, a = -Math.PI / 2 + (Math.PI * 2) / 6;
  return { x: r.left + (230 + 152 * Math.cos(a)) * k, y: r.top + (230 + 152 * Math.sin(a)) * k };
});
await page.mouse.move(at.x - 30, at.y - 30);
await page.mouse.move(at.x, at.y, { steps: 4 });
await sleep(500);
const pointed = await page.evaluate(() => ({ on: document.querySelectorAll('.emote-wheel .ew-on').length, title: document.querySelector('.emote-wheel .ew-title')?.textContent, loop: !!document.querySelector('.emote-wheel .ew-under') }));
log('pointed', JSON.stringify(pointed));
check(pointed.on === 1 && pointed.loop && pointed.title === sectors[1].replace(/^\d\s*/, ''), 'the pointed name is underlined in pencil, and large in the centre');
await page.screenshot({ path: `${OUT}/wheel.png` });
// A click plays it (key 2 = 'hop') and the wheel goes.
const before = await page.evaluate(() => window.__antiVoid.game.avatar.emote ?? null);
await page.mouse.click(at.x, at.y);
await sleep(150);
const played = await page.evaluate(() => window.__antiVoid.game.avatar.emote ?? null);
log('played', before, '->', played);
check(played === 'hop', 'a click on the sector plays its emote');
await sleep(600);
check(!(await wheelOpen()), 'the wheel closes after the pick');
// V opens it, Esc closes it.
await page.keyboard.press('KeyV');
await sleep(600);
const byV = await wheelOpen();
await page.keyboard.press('Escape');
await sleep(600);
check(byV && !(await wheelOpen()), 'V opens the wheel, Esc closes it');

// Ten emotes with the longest names: each name stays inside its own sector (the ring grows for 8+).
await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const own = { ...g.avatar.animator.profile, id: 'own_e2e', emotes: ['greetWardrobe', 'disapprove', 'lateWave', 'openFridge', 'slowGasp', 'forgotWhy', 'straightenPicture', 'fridayDance', 'goodNight', 'sitDown'], emoteSpeed: {} };
  const next = { ...g.character, profileId: 'own_e2e', customProfile: own };
  g.wearLook(next);
  window.__antiVoid.character.set(next);
});
await sleep(600);
await page.evaluate(() => document.querySelector('[data-emotes-button]').click());
await sleep(800);
const outside = await page.evaluate(() => {
  const svg = document.querySelector('.emote-wheel-ring');
  const size = svg.viewBox.baseVal.width, c = size / 2, r1 = c - 15, r0 = 92;
  const names = [...svg.querySelectorAll('.ew-sector')];
  const n = names.length, bad = [];
  names.forEach((g, i) => {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
    for (const el of g.querySelectorAll('.ew-name, .ew-kbd, .ew-tag')) {
      const b = el.getBBox();
      for (const [x, y] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
        const d = Math.hypot(x - c, y - c);
        let da = Math.atan2(y - c, x - c) - a;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        if (d < r0 || d > r1 || Math.abs(da) > Math.PI / n - 0.035) bad.push(g.getAttribute('aria-label'));
      }
    }
  });
  return { n, bad: [...new Set(bad)], tags: svg.querySelectorAll('.ew-tag').length };
});
log('ten', JSON.stringify(outside));
check(outside.n === 10 && outside.bad.length === 0, 'ten long names, each inside its sector');
check(outside.tags === 3, 'the three looping ones carry «цикл»');
// The pointer over the first one: the longest name in the centre plate.
const top = await page.evaluate(() => {
  const r = document.querySelector('.emote-wheel-ring').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height * 0.14 };
});
await page.mouse.move(top.x, top.y + 20);
await page.mouse.move(top.x, top.y, { steps: 3 });
await sleep(500);
await page.screenshot({ path: `${OUT}/wheel-ten.png` });
await page.keyboard.press('Escape');
await sleep(500);

// Six with three loops, for a look.
await page.evaluate(() => {
  const g = window.__antiVoid.game;
  const own = { ...g.avatar.animator.profile, id: 'own_e2e', emotes: ['nod', 'sitDown', 'wave', 'fridayDance', 'lieDown', 'hop'], emoteSpeed: {} };
  const next = { ...g.character, profileId: 'own_e2e', customProfile: own };
  g.wearLook(next);
  window.__antiVoid.character.set(next);
});
await sleep(600);
await page.keyboard.press('KeyV');
await sleep(700);
await page.screenshot({ path: `${OUT}/wheel-loops.png` });
await page.keyboard.press('Escape');
await sleep(400);

// The fonts come through the node_modules junction of a worktree, outside vite's allowed folder: not the game's.
const real = errors.filter((e) => !e.includes('downloadable font'));
if (real.length) fail(`page errors: ${real.join(' | ')}`);
await browser.close();
log(process.exitCode ? 'FAILED' : 'PASSED');
