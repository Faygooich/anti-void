// The profile on a phone: a rich profile as a guest and as its owner, every popover of the editor,
// on four screens. Shots go to e2e/out/pfp/<pass>-<screen>-<state>.png, what is wrong to the log.
//   (dev site on 5173)  node e2e/profile-phone.mjs [pass]       HEADED=1 to watch
// With WATCH=<dir> the browser stays open: creating <dir>/go-<name> runs one more pass named <name>
// (the launch is slow on this machine and vite updates the page), <dir>/quit ends it.
import { existsSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const OUT = 'e2e/out/pfp';
mkdirSync(OUT, { recursive: true });
const WATCH = process.env.WATCH;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (c, w) => (c ? log('  ✓', w) : (failures++, log('  ✗', w)));

const SCREENS = [
  ['360', 360, 740],
  ['320', 320, 568],
  ['412', 412, 915],
  ['land', 740, 360],
];
const PASSWORD = 'secret-pass-123';
const tag = Math.random().toString(36).slice(2, 7);
const OWNER = `pfp_o_${tag}`;
const GUEST = `pfp_g_${tag}`;

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  // A finger, as far as CSS can tell: (hover: none) and (pointer: coarse).
  extraPrefsFirefox: { 'ui.primaryPointerCapabilities': 1, 'ui.allPointerCapabilities': 1 },
  timeout: 400000,
  protocolTimeout: 400000,
});
const page = await browser.newPage();
await page.setViewport({ width: 360, height: 740 });
page.on('pageerror', (e) => e.message.includes('setPointerCapture') || log('  PAGE ERROR', e.message)); // our taps are synthetic: no real pointer to capture

const register = async (username) => {
  const r = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username, password: PASSWORD }) });
  check(r.ok, `registered @${username}`);
  return r.json();
};
const signIn = async (username) => {
  await page.goto(`${BASE}?e2e=1&touch=1`);
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 60000 });
  if ((await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'auth') await page.evaluate(() => window.__antiVoid.logout());
  await sleep(500);
  const err = await page.evaluate((u, p) => window.__antiVoid.authenticate('login', u, p), username, PASSWORD);
  if (err) throw new Error(`login @${username}: ${err}`);
  await page.waitForFunction(() => window.__antiVoid.backend.get() && window.__antiVoid.screen.get().name !== 'auth', { timeout: 20000 });
  await sleep(800);
};
await register(OWNER);
await register(GUEST);

// ── a profile with everything in it ──
await signIn(OWNER);
log('screen:', await page.evaluate(() => window.__antiVoid.screen.get().name));
await page.evaluate(async (owner) => {
  const a = window.__antiVoid;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const name of ['Фейга', 'Очень Длинное Имя Матии', 'Соня', 'Дива']) {
    a.createMatia({ kind: 'home' });
    await wait(400);
    await a.finishMatia({ ...a.screen.get().character, name }, { kind: 'home' });
    await wait(300);
  }
  const b = a.backend.get();
  const short = owner.slice(-5);
  for (const [name, handle] of [['Сад', `g_${short}`], ['Башня с очень длинным названием для проверки', `t_${short}`], ['Подвал', `c_${short}`]]) await b.createSubspace(name, handle, null).catch(() => null);
  await a.refreshSubspaces();
  const pic = async (w, h, hue, text) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = `hsl(${hue} 60% 70%)`;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#222';
    g.font = `bold ${Math.round(h / 4)}px sans-serif`;
    g.fillText(text, 20, h / 2);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await a.persistence.assets.importFile(blob, `${text}.png`, 'image')).id;
  };
  const images = [];
  for (const [i, [w, h]] of [[800, 400], [400, 800], [500, 500], [900, 300]].entries()) images.push({ asset: await pic(w, h, i * 70, `pic${i}`), pixelated: false });
  const avatar = await pic(400, 400, 200, 'ava');
  const bg = await pic(1600, 900, 40, 'bg');
  const v = await a.loadProfile(owner);
  const rooms = a.subspaces.get().mine.slice(0, 3).map((s, i) => ({ id: s.id, note: i ? 'Заходите, тут длинная подпись к комнате на две строки' : '' }));
  const matias = a.matias.get().slice(0, 4).map((m, i) => ({ id: m.id, note: i === 1 ? 'длинная-подпись-без-пробелов-к-матии-которая-не-влезает' : 'самая драматичная' }));
  const saved = await a.saveProfile({
    ...v.profile,
    displayName: 'Очень Длинное Отображаемое Имя Игрока',
    status: 'Статус из восьмидесяти символов, чтобы проверить, как он переносится на экране',
    about: 'Немного о себе. '.repeat(14) + '\nhttps://example.com/очень/длинная/ссылка/которая/не/переносится/сама/по/себе/никак',
    avatar: { ...v.profile.avatar, asset: avatar },
    background: { ...v.profile.background, kind: 'image', asset: bg },
    blocks: [
      { id: 'about', type: 'about' },
      { id: 'mat1', type: 'matias', title: '', matias },
      { id: 'rms1', type: 'rooms', title: '', rooms },
      { id: 'sts1', type: 'stats', title: '' },
      { id: 'tx1', type: 'text', title: 'Заголовок текстового блока, довольно длинный', text: 'Просто текст блока. '.repeat(20), align: 'left' },
      { id: 'img1', type: 'images', title: 'Сетка', layout: 'grid', height: 240, fit: 'cover', images },
      { id: 'img2', type: 'images', title: 'Лента', layout: 'strip', height: 300, fit: 'contain', images },
      { id: 'ach1', type: 'achievements', title: '', hidden: [] },
    ],
  });
  if (!saved) throw new Error('the profile was not saved');
}, OWNER);

// A guest's stickers, placed the way they were placed on a wide screen.
await signIn(GUEST);
await page.evaluate(async (owner) => {
  const a = window.__antiVoid;
  for (let i = 0; i < 6; i++) {
    const c = document.createElement('canvas');
    c.width = c.height = 200;
    const g = c.getContext('2d');
    g.fillStyle = `hsl(${i * 50} 70% 55%)`;
    g.beginPath();
    g.arc(100, 100, 70, 0, Math.PI * 2);
    g.fill();
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const meta = await a.persistence.assets.importFile(blob, `s${i}.png`, 'image');
    await a.postSticker(owner, { drawing: meta.id, caption: `Стикер ${i}`, style: i % 2 ? 'paper' : 'cut', place: { anchor: ['about', 'tx1', 'head'][i % 3], x: i % 2 ? 0.95 : 0.15 + i * 0.1, y: 0.5, rot: i * 6 - 12, scale: i === 0 ? 1.4 : 0.7 } }).catch((e) => console.log(e));
  }
}, OWNER);

/** What sticks out of the screen, what scrolls sideways, and what is too small for a finger. */
const audit = (minTap) =>
  page.evaluate((minTap) => {
    const vw = innerWidth;
    const vh = innerHeight;
    const win = document.querySelector('.dialog-body');
    const shown = (el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.02 && r.width > 0 && r.height > 0;
    };
    const name = (el) => `${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(/\s+/).slice(0, 2).join('.')}${el.title ? `[${el.title}]` : ''}`;
    const cut = new Set();
    const small = new Map();
    for (const el of document.querySelectorAll('.dialog-backdrop *')) {
      if (!shown(el) || el.closest('.pf-bg, .pf-sticker-layer, canvas, svg') || el.matches('.pf-bg, .pf-dim')) continue;
      const r = el.getBoundingClientRect();
      if ((r.right > vw + 1 || r.left < -1) && !el.closest('[data-layout="strip"]')) cut.add(name(el));
      if (el.matches('button, a, input:not([type=range]):not([type=color]), select, [role=button]') && !el.matches('[tabindex="-1"], .pf-inline') && (r.width < minTap || r.height < minTap)) {
        const k = name(el);
        small.set(k, `${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    // Text squeezed by its neighbours: a line that holds a word or less.
    const narrow = [...document.querySelectorAll('.pf-card p, .pf-card h2, .pf-card h3, .pf-card strong, .pf-card span')]
      .filter((el) => shown(el) && el.textContent.trim().length > 6 && el.children.length === 0 && el.getBoundingClientRect().width < 44)
      .map(name);
    const pop = document.querySelector('.pf-pop');
    const pr = pop?.getBoundingClientRect();
    return {
      sideways: win ? win.scrollWidth - win.clientWidth : null,
      page: document.documentElement.scrollWidth - vw,
      cut: [...cut].slice(0, 14),
      small: [...small].slice(0, 30).map(([k, v]) => `${k} ${v}`),
      narrow: [...new Set(narrow)].slice(0, 8),
      pop: pr ? { x: Math.round(pr.left), r: Math.round(pr.right), y: Math.round(pr.top), b: Math.round(pr.bottom), vw, vh } : null,
      height: win?.scrollHeight ?? 0,
    };
  }, minTap);

const report = async (pass, screen, state) => {
  const a = await audit(36);
  // The page's outline: inside the screen on every side, and round.
  const frame = await page.evaluate(() => {
    const r = document.querySelector('.dialog:has(.profile-close)').getBoundingClientRect();
    const body = getComputedStyle(document.querySelector('.dialog:has(.profile-close) > .dialog-body'));
    return { l: r.left, t: r.top, r: innerWidth - r.right, b: innerHeight - r.bottom, radius: parseFloat(body.borderTopLeftRadius) };
  });
  if (['guest', 'own'].includes(state)) {
    const row = await page.evaluate(() => {
      const b = [...document.querySelectorAll('.profile-actions .btn')];
      return { tops: new Set(b.map((x) => Math.round(x.getBoundingClientRect().top))).size, cut: b.some((x) => x.scrollWidth > x.clientWidth + 1) };
    });
    check(!row.cut, `${screen}/${state}: no button's words are cut`);
    if (screen !== '320') check(row.tops === 1, `${screen}/${state}: the head's buttons stand in one row`);
  }
  check(Math.min(frame.l, frame.t, frame.r, frame.b) >= 4 && frame.radius >= 20, `${screen}/${state}: the outline is whole and round (${Math.round(frame.l)} ${Math.round(frame.t)} ${Math.round(frame.r)} ${Math.round(frame.b)}, r ${frame.radius})`);
  const bad = a.sideways > 0 || a.page > 0 || a.cut.length > 0;
  log(`  ${bad ? '✗' : '·'} ${screen}/${state}: sideways ${a.sideways}, page ${a.page}${a.pop ? `, pop ${JSON.stringify(a.pop)}` : ''}`);
  if (a.cut.length) log('      cut:', a.cut.join(', '));
  if (a.small.length) log('      small:', a.small.join(', '));
  if (a.narrow.length) log('      narrow:', a.narrow.join(', '));
  if (a.pop && (a.pop.x < 0 || a.pop.r > a.pop.vw || a.pop.y < 0 || a.pop.b > a.pop.vh)) log('      ✗ the popover leaves the screen');
  if (bad) failures++;
  await page.screenshot({ path: `${OUT}/${pass}-${screen}-${state}.png` });
  return a;
};
const open = async (who) => {
  await page.evaluate(() => window.__antiVoid.closeProfile());
  await sleep(200);
  await page.evaluate((u) => window.__antiVoid.openProfile(u), who);
  await page.waitForFunction(() => document.querySelector('.pf-card'), { timeout: 15000 });
  await sleep(1500);
  // A badge earned while seeding is awarded over the page: tapped away.
  for (let i = 0; i < 6 && (await page.$('.baward')); i++) {
    await page.evaluate(() => document.querySelector('.baward')?.click());
    await sleep(1800);
  }
};
const click = (sel, text) =>
  page.evaluate(
    (sel, text) => {
      const el = [...document.querySelectorAll(sel)].find((b) => !text || b.textContent.includes(text));
      if (!el) return false;
      el.scrollIntoView({ block: 'center' });
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9 }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 9 }));
      el.click();
      return true;
    },
    sel,
    text,
  );
/** The whole scrolling page in one picture: a window as tall as the page. */
const full = async (pass, screen, w, h, state) => {
  const height = await page.evaluate(() => document.querySelector('.pf-theme').offsetHeight + 80);
  await page.setViewport({ width: w, height: Math.min(height + 4, 9000) });
  await sleep(700);
  await page.screenshot({ path: `${OUT}/${pass}-${screen}-${state}-full.png` });
  await page.setViewport({ width: w, height: h });
  await sleep(400);
};

/** Each sticker's width as a share of the page, and its place as a share of its block. */
const stickerShares = () =>
  page.evaluate(() => {
    const card = document.querySelector('.pf-card').getBoundingClientRect();
    return [...document.querySelectorAll('.pf-sticker')].map((s) => {
      const r = s.getBoundingClientRect();
      const pic = s.querySelector('.pf-sticker-pic').offsetWidth;
      return { size: pic / card.width, x: (r.left - card.left) / card.width };
    });
  });
async function calibration() {
  await page.setViewport({ width: 1366, height: 800 });
  await open(OWNER);
  const wide = await stickerShares();
  log('  page width on a computer:', await page.evaluate(() => document.querySelector('.pf-card').getBoundingClientRect().width));
  for (const [screen, w, h] of SCREENS) {
    await page.setViewport({ width: w, height: h });
    await sleep(900);
    const here = await stickerShares();
    check(here.length === wide.length && here.every((s, i) => Math.abs(s.size - wide[i].size) < 0.012), `${screen}: stickers cover the same share of the page as on a computer (${here[0]?.size.toFixed(3)} / ${wide[0]?.size.toFixed(3)})`);
  }
}

async function run(pass) {
  log(`== pass ${pass}`);
  await signIn(GUEST);
  await calibration();
  for (const [screen, w, h] of SCREENS) {
    await page.setViewport({ width: w, height: h });
    await open(OWNER);
    await report(pass, screen, 'guest');
    if (screen === '360' || screen === 'land') await full(pass, screen, w, h, 'guest');
    if (screen === '360') {
      // A sticker's card, tapped.
      if (await click('.pf-more button')) {
        await sleep(400);
        const a = await report(pass, screen, 'guest-more');
        check(!!a.pop && a.pop.x >= 0 && a.pop.r <= a.pop.vw && a.pop.b <= a.pop.vh, 'the «...» menu is a sheet on the screen');
        await click('.pf-more button');
        await sleep(200);
      }
      if (await click('.pf-sticker-btn')) {
        await sleep(400);
        await report(pass, screen, 'guest-sticker-card');
        await click('.pf-card');
      }
    }
  }
  await signIn(OWNER);
  for (const [screen, w, h] of SCREENS) {
    await page.setViewport({ width: w, height: h });
    await open(OWNER);
    await report(pass, screen, 'own');
    await click('.profile-actions button', 'Редактировать');
    await sleep(600);
    await report(pass, screen, 'edit');
    if (screen === '360' || screen === 'land') await full(pass, screen, w, h, 'edit');
    if (screen === '320' || screen === '412') continue;
    for (const [state, sel, text] of [
      ['pop-avatar', '.pf-avatar'],
      ['pop-font', '.pf-font-row[data-field="name"] .pf-font-chip'],
      ['pop-add', '.pf-add-block-btn', 'Блок'],
      ['pop-settings', '.pf-block[data-block="images"] .pf-block-tool[title*="астрой"]'],
      ['bar-background', '.pf-bar-tab', 'Фон'],
      ['bar-colors', '.pf-bar-tab', 'Цвет'],
      ['bar-panels', '.pf-bar-tab', 'Плашк'],
      ['bar-stickers', '.pf-bar-tab', 'Стикер'],
    ]) {
      if (state === 'pop-avatar') {
        // A real press: the avatar captures the pointer, a made-up event has none to capture.
        await page.evaluate(() => document.querySelector('.dialog-body').scrollTo(0, 0));
        await sleep(200);
        await (await page.$('.pf-avatar')).click();
      } else if (!(await click(sel, text))) {
        log(`      (no ${sel})`);
        continue;
      }
      await sleep(500);
      const seen = await report(pass, screen, state);
      check(!!seen.pop, `${screen}: ${state} opens a sheet`);
      await click(sel, text);
      await sleep(250);
      if (await page.$('.pf-pop')) {
        await page.evaluate(() => document.querySelector('.pf-card').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
        await sleep(200);
      }
    }
  }
  log(`== pass ${pass} done, ${failures} problems so far`);
}

await run(process.argv[2] ?? 'a');
if (WATCH) {
  mkdirSync(WATCH, { recursive: true });
  log('watching', WATCH);
  for (;;) {
    if (existsSync(`${WATCH}/quit`)) break;
    const go = readdirSync(WATCH).find((f) => f.startsWith('go-'));
    if (go) {
      rmSync(`${WATCH}/${go}`);
      failures = 0;
      await run(go.slice(3)).catch((e) => log('PASS FAILED', e.message));
      log('READY');
    }
    await sleep(500);
  }
}
await browser.close();
process.exit(failures ? 1 : 0);
