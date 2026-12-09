// The drawing editor, the same in every place a player draws: the guestbook in a room, the
// guestbook page and a sticker. Mouse, finger and pen strokes, undo/redo/clear, the PNG it sends.
// Needs a server with a fresh DATA_DIR:
//   npm run build && PORT=8097 DATA_DIR=<empty dir> npm run server
//   BASE=http://localhost:8097/ node e2e/drawing.mjs          HEADED=1 to watch, ONLY=room|page|sticker, MOBILE=1 for a phone
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8097/';
const ONLY = process.env.ONLY ?? null;
/** MOBILE=1: a 360 px phone with the touch interface (`?touch`). */
const MOBILE = process.env.MOBILE === '1';
const VIEW = MOBILE ? { width: 360, height: 740 } : { width: 1280, height: 800 };
const OUT = (process.env.OUT ?? 'e2e/out/drawing') + (MOBILE ? '-mobile' : '');
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = Math.random().toString(36).slice(2, 6);

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});

let failures = 0;
const check = (cond, what) => {
  if (cond) log('  ✓', what);
  else {
    failures++;
    log('  ✗', what);
  }
};
const waitScreen = (page, name, timeout = 40000) => page.waitForFunction((n) => window.__antiVoid?.screen.get().name === n, { timeout }, name);

/** On a phone the colours, the tools' options and the picture are in sheets over the bottom bar. */
const SHEET_OF = (sel) =>
  /draw-picture|draw-frame/.test(sel) ? 'picture' : /draw-tool|draw-options|draw-value|draw-preview|draw-shape|segmented/.test(sel) ? 'tools' : /draw-colors|draw-any|draw-recent|swatch/.test(sel) ? 'color' : null;
/** Opens the sheet that holds `sel` if it isn't on screen (a phone only). */
async function phoneSheet(page, sel) {
  if (typeof sel !== 'string') return;
  // The PC form (26w49a): the picture's controls and the smoothing are behind ⚙, the colours behind the current colour's circle.
  if (!MOBILE) {
    const opener = /draw-picture|draw-bg|draw-canvas-size|segmented/.test(sel) ? '.draw-mini-more' : /draw-colors|draw-any|draw-recent/.test(sel) ? '.draw-mini-current' : null;
    if (!opener) return;
    const opened = await page.evaluate((sel, opener) => {
      if (document.querySelector(sel) || document.querySelector('.draw-full')) return false;
      const more = document.querySelector(`${opener}:not([aria-pressed="true"])`);
      more?.click();
      return !!more;
    }, sel, opener);
    if (opened) await sleep(300);
    return;
  }
  const which = SHEET_OF(sel);
  if (!which) return;
  const opened = await page.evaluate(
    (sel, which) => {
      const full = document.querySelector('.draw-full-phone');
      if (!full || document.querySelector(sel)) return false;
      full.querySelector(`[data-sheet="${which}"]:not(.draw-sheet)`)?.click();
      return true;
    },
    sel,
    which,
  );
  if (opened) await sleep(350);
}
/** «Оставить стикер»: on a phone it is behind the profile's «...». */
async function stickerButton(page) {
  // Wait for the profile first: before it shows, neither the button nor «...» is there.
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Оставить стикер') || document.querySelector('.pf-more button'), { timeout: 15000 });
  const inMore = await page.evaluate(() => ![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Оставить стикер') && !!document.querySelector('.pf-more button'));
  if (inMore) {
    await page.$eval('.pf-more button', (b) => b.click());
    await sleep(300);
  }
  await clickText(page, 'Оставить стикер');
}

/** Clicks the i-th ready colour (opening the colours' sheet on a phone). */
async function swatch(page, i) {
  await phoneSheet(page, '.draw-colors > .swatch');
  await page.evaluate((i) => [...document.querySelectorAll('.draw-colors > .swatch')][i].click(), i);
  await closeMini(page);
}
/** The PC form's floating cards (⚙, the colours) cover the canvas: put them away. */
async function closeMini(page) {
  if (MOBILE) return;
  const had = await page.evaluate(() => {
    const open = [...document.querySelectorAll('.draw-mini-more[aria-pressed="true"], .draw-mini-current[aria-pressed="true"]')];
    for (const b of open) b.click();
    return open.length > 0;
  });
  if (had) await sleep(250);
}
/** Puts the phone's sheet away (it covers the canvas's lower part). */
async function noSheet(page) {
  if (!MOBILE) return;
  const had = await page.evaluate(() => {
    const b = document.querySelector('.draw-sheet:not(.float-out) .draw-sheet-close');
    b?.click();
    return !!b;
  });
  if (had) await sleep(350);
}

/** «Края»: the PC form has no such switch (26w49a), it is over the whole screen: open it, switch, come back. */
async function edges(page, word) {
  const mini = !!(await page.$('.draw-mini-tools'));
  if (mini) {
    await page.$eval('.draw-expand', (b) => b.click());
    await page.waitForSelector('.draw-full');
    await sleep(300);
  }
  await clickText(page, word, '.draw .segmented button');
  if (mini) {
    await collapse(page);
    await sleep(400);
  }
}

/** The guestbook form (26w49a): «Нарисовать рисунок» by «Оставить запись» opens the drawing, ✕ in its place puts it away. */
async function drawToggle(page) {
  const close = await page.$('.gb-draw-close');
  if (close) await page.$eval('.gb-draw-close', (b) => b.click());
  else await page.$eval('.gb-draw-open', (b) => b.click());
  await sleep(300);
}

async function clickText(page, text, selector = 'button') {
  await phoneSheet(page, selector);
  await page.waitForFunction((t, s) => [...document.querySelectorAll(s)].some((e) => e.textContent.trim().includes(t) && !e.disabled), { timeout: 15000 }, text, selector).catch((e) => {
    throw new Error(`no «${text}» in ${selector}: ${e.message}`);
  });
  await page.evaluate(
    (t, s) => [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t) && !e.disabled).sort((a, b) => a.textContent.length - b.textContent.length)[0].click(),
    text,
    selector,
  );
  await sleep(300);
  // The PC form's ⚙ or colours card, if one was opened for this, would cover the canvas: put it away.
  await closeMini(page);
}

/** The zoom shown: the plate on a phone, the top bar's chip on a PC; null at 100 %. */
const zoomLabel = (page) =>
  page.evaluate(() => {
    const plate = document.querySelector('.draw-zoom');
    if (plate) return plate.textContent;
    const chip = document.querySelector('.draw-zoom-chip');
    return chip && !chip.disabled ? chip.textContent : null;
  });

/** Visible pixels on the editor's canvas. */
const inked = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.draw-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    return n;
  });
const box = (page) => page.$eval('.draw-canvas', (c) => { c.scrollIntoView({ block: 'nearest' }); const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cw: c.width, ch: c.height }; });
/** A button of the editor by its label or words; in the PC form what isn't on the row is behind ⚙ (26w49a), opened for it and closed after. */
const findIn = (l) =>
  document.querySelector(`:is(.draw, .draw-more-popover) [aria-label^="${l}"]`) ?? [...document.querySelectorAll('.draw button, .draw-more-popover button')].find((e) => e.textContent.trim() === l);
async function behindMore(page, label, fn) {
  const opened = await page.evaluate((l, src) => {
    const find = new Function('l', `return (${src})(l)`);
    if (find(l)) return false;
    const more = document.querySelector('.draw-mini-more');
    more?.click();
    return !!more;
  }, label, findIn.toString());
  if (opened) await sleep(250);
  const out = await page.evaluate((l, src, f) => new Function('b', `return (${f})(b)`)(new Function('l', `return (${src})(l)`)(l)), label, findIn.toString(), fn.toString());
  if (opened) {
    await sleep(150);
    await page.evaluate(() => document.querySelector('.draw-mini-more[aria-pressed="true"]')?.click());
    await sleep(250);
  }
  return out;
}
const button = (page, label) => behindMore(page, label, (b) => (b ? { disabled: b.disabled } : null));
const press = (page, label) => behindMore(page, label, (b) => void b.click());

async function mouseStroke(page, pts) {
  await noSheet(page);
  const b = await box(page);
  const at = ([u, v]) => [b.x + b.w * u, b.y + b.h * v];
  await page.mouse.move(...at(pts[0]));
  await page.mouse.down();
  for (const p of pts.slice(1)) await page.mouse.move(...at(p), { steps: 6 });
  await page.mouse.up();
  await sleep(120);
}

async function touchStroke(page, pts) {
  await noSheet(page);
  const b = await box(page);
  const at = ([u, v]) => [b.x + b.w * u, b.y + b.h * v];
  await page.touchscreen.touchStart(...at(pts[0]));
  for (const p of pts.slice(1)) await page.touchscreen.touchMove(...at(p));
  await page.touchscreen.touchEnd();
  await sleep(120);
}

/** A pen line across the canvas at one pressure (synthetic pointer events: WebDriver has no pen). Returns its thickness in canvas px. */
async function penLine(page, v, pressure, cols = [0.5], liftZeros = 0) {
  await noSheet(page);
  const n = await page.evaluate(
    async (v, pressure, cols, liftZeros) => {
      const c = document.querySelector('.draw-canvas');
      const r = c.getBoundingClientRect();
      const fire = (type, u, p = pressure) =>
        c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 77, pointerType: 'pen', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, pressure: type === 'pointerup' ? 0 : p, clientX: r.x + r.width * u, clientY: r.y + r.height * v }));
      fire('pointerdown', 0.2);
      // Some pens already report 0 on the last moves before the tip leaves the screen.
      for (let i = 1; i <= 20; i++) fire('pointermove', 0.2 + i * 0.03, i > 20 - liftZeros ? 0 : pressure);
      fire('pointerup', 0.8);
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      return cols.map((u) => {
        const x = Math.round(c.width * u);
        // Only near this line, not the others drawn across the same column.
        const y0 = Math.max(0, Math.round(c.height * v - c.height * 0.12));
        const y1 = Math.min(c.height, Math.round(c.height * v + c.height * 0.12));
        let n = 0;
        for (let y = y0; y < y1; y++) if (d[(y * c.width + x) * 4 + 3] > 128) n++;
        return n;
      });
    },
    v,
    pressure,
    cols,
    liftZeros,
  );
  return cols.length === 1 ? n[0] : n;
}

/** Over the whole screen and back: the drawing is the same one; Esc comes back without closing the dialog. `chat`: the room's chat button is there. */
async function fullscreen(page, where, chat) {
  if (!MOBILE) {
    check(!(await page.$('.draw-full')), 'on a PC the editor starts in the form');
    await mouseStroke(page, [[0.2, 0.5], [0.8, 0.5]]);
    const small = await inked(page);
    const formWidth = (await box(page)).w;
    await page.$eval('.draw-expand', (b) => b.click());
    await page.waitForSelector('.draw-full');
    await page.waitForFunction(() => !document.querySelector('.draw-full').getAnimations().length, { timeout: 5000 });
    const big = await box(page);
    check(big.w > formWidth * 2, `⤢ opens it over the whole screen (canvas ${Math.round(formWidth)} → ${Math.round(big.w)} px wide)`);
    check((await inked(page)) === small, 'the same drawing, not a new one');
    await mouseStroke(page, [[0.5, 0.2], [0.5, 0.8]]);
    const more = await inked(page);
    check(more > small, 'drawing goes on over the whole screen');
    check(!!(await page.$('.draw-full .draw-chat-btn')) === chat, chat ? 'the room chat button is there' : 'no chat button outside a room');
    await page.screenshot({ path: `${OUT}/${where}-full.png` });
    await page.keyboard.press('Escape');
    await sleep(300);
    check(!(await page.$('.draw-full')) && !!(await page.$('.draw-canvas')) && (await inked(page)) === more, 'Esc brings it back into the form, drawing kept, dialog still open');
    await press(page, 'Очистить');
  } else {
    check(!!(await page.$('.draw-full')), 'on a phone the editor opens over the whole screen at once');
    check(!!(await page.$('.draw-full .draw-chat-btn')) === chat, chat ? 'the room chat button is there' : 'no chat button outside a room');
  }
  if (chat) {
    if (!(await page.$('.draw-full'))) await page.$eval('.draw-expand', (b) => b.click());
    await page.waitForSelector('.draw-full .draw-chat-btn');
    await page.evaluate(() => {
      const g = window.__antiVoid.game;
      g.stores.chat.update((l) => [...l, { id: `t${Date.now()}`, kind: 'chat', name: 'Гость', username: 'guest', authorId: 'someone-else', text: 'Классный рисунок!', at: Date.now() }]);
    });
    await sleep(200);
    const count = await page.$eval('.draw-chat-btn', (b) => b.querySelector('.draw-chat-count')?.textContent ?? '');
    check(count === '1', `a message from someone else counts on the chat button (${count})`);
    await page.$eval('.draw-chat-btn', (b) => b.click());
    await page.waitForSelector('.draw-chat-panel input');
    check((await page.$eval('.draw-chat-panel', (e) => e.innerText)).includes('Классный рисунок!') && !(await page.$('.draw-chat-count')), 'opening it shows the message and clears the count');
    await page.type('.draw-chat-panel input', 'спасибо');
    await page.keyboard.press('Enter');
    const echoed = await page.waitForFunction(() => document.querySelector('.draw-chat-panel')?.innerText.includes('спасибо'), { timeout: 5000 }).then(() => true, () => false);
    check(echoed, 'an answer typed there goes to the room chat');
    await sleep(300);
    await page.screenshot({ path: `${OUT}/${where}-full-chat.png` });
    check(!!(await page.$('.draw-chat-panel')), 'the chat stays open after sending');
    await page.keyboard.press('Escape');
    await sleep(200);
    check(!(await page.$('.draw-chat-panel')) && !!(await page.$('.draw-full')), 'Esc in the chat closes the chat only');
    if (!MOBILE) {
      await page.keyboard.press('Escape');
      await sleep(300);
    }
  }
}

/** Everything the editor must do the same way wherever it is. `where` names the place in the log. */
async function exercise(page, where) {
  log(`-- the editor in ${where}`);
  const b = await box(page);
  check(b.w > 150, `canvas ${b.cw}×${b.ch} shown at ${Math.round(b.w)}×${Math.round(b.h)}`);
  check((await inked(page)) === 0, 'starts empty');
  check((await button(page, 'Отменить'))?.disabled && (await button(page, 'Вернуть'))?.disabled, '↶ ↷ are off on an empty sheet');

  await mouseStroke(page, [[0.15, 0.3], [0.4, 0.7], [0.6, 0.3], [0.85, 0.7]]);
  const one = await inked(page);
  check(one > 50, `a mouse stroke draws (${one} px)`);
  const scroll = await page.evaluate(() => [...document.querySelectorAll('.scroll')].map((e) => e.scrollTop).join(','));
  await touchStroke(page, [[0.2, 0.85], [0.5, 0.8], [0.8, 0.85]]);
  const two = await inked(page);
  check(two > one, `a finger stroke draws too (${two - one} px more)`);
  check((await page.evaluate(() => [...document.querySelectorAll('.scroll')].map((e) => e.scrollTop).join(','))) === scroll, 'drawing with a finger does not scroll the page');
  await page.$eval('.draw', (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${where}-drawn.png` });

  await press(page, 'Отменить');
  check((await inked(page)) === one, '↶ takes the finger stroke back');
  await press(page, 'Отменить');
  check((await inked(page)) === 0, '↶ again: empty');
  await press(page, 'Вернуть');
  await press(page, 'Вернуть');
  check((await inked(page)) === two, '↷ ↷ brings both back');
  await press(page, 'Очистить');
  check((await inked(page)) === 0, '«Очистить» wipes it');
  await press(page, 'Отменить');
  check((await inked(page)) === two, '…and ↶ brings it back');
  await press(page, 'Очистить');

  // «Ручка» (the PC form starts on «Карандаш» since 26w49a, which keeps one width).
  await tool(page, 'pen');
  const light = await penLine(page, 0.3, 0.15);
  const hard = await penLine(page, 0.7, 1);
  check(hard > light && light > 0, `pen pressure: a light touch draws thinner (${light} px vs ${hard} px)`);
  // The pen lifting reads pressure 0: the line's end must not swell into a blob (a player's report).
  const [mid, end] = await penLine(page, 0.5, 0.05, [0.5, 0.8], 2);
  check(end <= mid, `a light pen line ends as thin as it goes, no blob where the pen lifts (middle ${mid} px, end ${end} px)`);
  await press(page, 'Очистить');

  await tools(page, where);
  await fullscreen(page, where, where === 'room');
  if (!MOBILE) await keys(page, where);
  await picture(page, where);
  await gestures(page, where);
}

/** Fingers as pointer events (WebDriver has no multi-touch): `steps` of [x, y] shares of the canvas per finger. */
const fingersOn = async (page, id, events) => {
  await noSheet(page);
  return fingersNow(page, id, events);
};
const fingersNow = (page, id, events) =>
  page.evaluate(
    async (id, events) => {
      const c = document.querySelector('.draw-canvas');
      const r = c.getBoundingClientRect();
      for (const [type, pointerId, u, v, kind] of events) {
        c.dispatchEvent(
          new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: pointerId + id, pointerType: kind ?? 'touch', isPrimary: false, button: 0, buttons: type === 'pointerup' ? 0 : 1, pressure: type === 'pointerup' ? 0 : 0.5, clientX: r.x + r.width * u, clientY: r.y + r.height * v }),
        );
        await new Promise((res) => setTimeout(res, 16));
      }
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    },
    id,
    events,
  );

/** Over the whole screen: two fingers zoom and move (a stroke just begun drops); once a pen has drawn, a finger doesn't. */
async function gestures(page, where) {
  log('  fingers and pen');
  if (!(await page.$('.draw-full'))) await page.$eval('.draw-expand', (b) => b.click());
  await page.waitForSelector('.draw-full');
  await page.waitForFunction(() => !document.querySelector('.draw-full').getAnimations().length, { timeout: 5000 });
  await press(page, 'Очистить');
  const before = await box(page);
  // One finger down (a stroke begins), the second right after, then apart: a pinch.
  const pinch = [['pointerdown', 1, 0.4, 0.5], ['pointermove', 1, 0.39, 0.5], ['pointerdown', 2, 0.6, 0.5]];
  for (let i = 1; i <= 6; i++) pinch.push(['pointermove', 1, 0.39 - i * 0.04, 0.5], ['pointermove', 2, 0.6 + i * 0.04, 0.5]);
  pinch.push(['pointerup', 1, 0.15, 0.5], ['pointerup', 2, 0.84, 0.5]);
  await fingersOn(page, 100, pinch);
  await sleep(150);
  const after = await box(page);
  const label = await zoomLabel(page);
  check(after.w > before.w * 1.5 && !!label, `two fingers apart zoom in (${Math.round(before.w)} → ${Math.round(after.w)} px, «${label}»)`);
  check((await inked(page)) === 0, 'the stroke the first finger began is dropped');
  // Two fingers moved together: the canvas moves.
  const pan = [['pointerdown', 1, 0.45, 0.5], ['pointerdown', 2, 0.55, 0.5]];
  for (let i = 1; i <= 5; i++) pan.push(['pointermove', 1, 0.45 + i * 0.02, 0.5], ['pointermove', 2, 0.55 + i * 0.02, 0.5]);
  pan.push(['pointerup', 1, 0.55, 0.5], ['pointerup', 2, 0.65, 0.5]);
  const x0 = after.x;
  await fingersOn(page, 200, pan);
  await sleep(150);
  const moved = await box(page);
  check(moved.x > x0 + 10 && Math.abs(moved.w - after.w) < 3, `two fingers together move the canvas (${Math.round(moved.x - x0)} px right)`);
  check((await inked(page)) === 0, '…and draw nothing');
  await page.screenshot({ path: `${OUT}/${where}-pinch.png` });
  if (await page.$('.draw-zoom')) await clickText(page, 'Сбросить', '.draw-zoom button');
  else await page.$eval('.draw-zoom-chip', (b) => b.click());

  // The pen-pressure check above has drawn with a pen on this page (fingers drew before it): now a finger
  // (or a palm) draws nothing, the pen still does.
  await fingersOn(page, 400, [['pointerdown', 1, 0.2, 0.6, 'pen'], ['pointermove', 1, 0.5, 0.6, 'pen'], ['pointermove', 1, 0.8, 0.6, 'pen'], ['pointerup', 1, 0.8, 0.6, 'pen']]);
  const byPen = await inked(page);
  await fingersOn(page, 500, [['pointerdown', 1, 0.2, 0.8], ['pointermove', 1, 0.5, 0.8], ['pointermove', 1, 0.8, 0.8], ['pointerup', 1, 0.8, 0.8]]);
  check(byPen > 0 && (await inked(page)) === byPen, 'once a pen has drawn, a finger (or a palm) draws nothing, the pen still does');
  await press(page, 'Очистить');

  if (MOBILE) {
    // A phone, as in ibisPaint: round buttons on top, the canvas, the size and opacity sliders, the bottom bar;
    // tools, colours and layers come up as a sheet over the bar.
    await noSheet(page);
    const layout = await page.evaluate(() => {
      const canvas = document.querySelector('.draw-canvas').getBoundingClientRect();
      const bar = document.querySelector('.draw-phone-bar').getBoundingClientRect();
      const sliders = [...document.querySelectorAll('.draw-phone-slider')].map((e) => e.getBoundingClientRect());
      return {
        barLow: bar.bottom <= innerHeight + 1 && bar.top >= canvas.bottom - 1,
        sliders: sliders.length === 2 && sliders.every((r) => r.top >= canvas.bottom - 1 && r.bottom <= bar.top + 1),
        canvasW: canvas.width,
        page: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    check(layout.barLow && layout.sliders && layout.page, `a phone: the canvas (${Math.round(layout.canvasW)} px wide), two sliders under it, the bar at the bottom, no sideways scroll`);
    await page.screenshot({ path: `${OUT}/${where}-phone.png` });
    await page.$eval('.draw-colors > .swatch', () => undefined);
    const sw = await page.$eval('.draw-colors > .swatch', (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    check(sw[0] === sw[1] && sw[0] >= 20, `the colours come up as a sheet, round and big enough for a finger (${sw.join('×')} px)`);
    await page.screenshot({ path: `${OUT}/${where}-phone-colors.png` });
    await page.$eval('[data-sheet="layers"]:not(.draw-sheet)', (b) => b.click());
    await sleep(350);
    check(!!(await page.$('.draw-sheet[data-sheet="layers"] .draw-layer')), 'the layers button opens the layers as a sheet');
    await page.screenshot({ path: `${OUT}/${where}-phone-layers.png` });
    await noSheet(page);
  }
  if (!MOBILE) await page.keyboard.press('Escape');
  await sleep(300);
}

/** A picture made in the page (w × h, one colour), kept as window.__pic. */
const makePicture = (page, w, h, color) =>
  page.evaluate(
    async (w, h, color) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = color;
      g.fillRect(0, 0, w, h);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      window.__pic = new File([blob], 'pic.png', { type: 'image/png' });
    },
    w,
    h,
    color,
  );
/** Drops window.__pic on an element, as a file dragged from the desktop. */
const dropPicture = (page, selector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const dt = new DataTransfer();
    dt.items.add(window.__pic);
    for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, selector);
const frameBox = (page) => page.$eval('.draw-tf', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }).catch(() => null);
/** More than one layer: rows over the whole screen, the chip in the form. */
const manyLayers = (page) =>
  page.evaluate(() => document.querySelectorAll('.draw-layer').length > 1 || !!document.querySelector('.draw-layer-chip') || Number(document.querySelector('.draw-bar-layers > span')?.textContent) > 1);
const undoEnabled = (page) => page.evaluate(() => { const b = document.querySelector('.draw [aria-label^="Отменить"]'); return !!b && !b.disabled; });

/**
 * A picture brought in (a drop; Firefox hands a synthetic paste an empty clipboard): it comes on a
 * layer of its own in the transform frame; moved and resized there, strokes wait; «Применить» is
 * one step of Ctrl+Z, Esc calls it off; T takes a layer's paint into the frame again.
 */
async function picture(page, where) {
  log('  picture');
  await press(page, 'Очистить');
  await phoneSheet(page, ':is(.draw-picture, .draw-mini-bg) .draw-bg-pick');
  check(!!(await page.$(':is(.draw-picture, .draw-mini-bg) .draw-bg-pick')), '«Фон» is in the editor');
  // The PC form's ⚙ card would cover the canvas: put it away.
  await page.evaluate(() => document.querySelector('.draw-mini-more[aria-pressed="true"]')?.click());
  await sleep(250);
  await makePicture(page, 400, 100, '#e8594a');
  await dropPicture(page, '.draw-canvas');
  await page.waitForSelector('.draw-tf', { timeout: 5000 });
  await sleep(200);
  const mid = await pixelAt(page, 0.5, 0.5);
  const top = await pixelAt(page, 0.5, 0.1);
  check(mid[0] > 200 && mid[3] === 255 && top[3] === 0, 'a dropped picture lies in the middle, the transform frame round it');
  check(await manyLayers(page), '…on a layer of its own');
  check(!!(await page.$('.draw-tf-bar')), 'the transform\'s buttons stand in for the tool\'s');

  // Drag it down by a quarter of the canvas.
  const b = await box(page);
  const f0 = await frameBox(page);
  await page.mouse.move(f0.x + f0.w / 2, f0.y + f0.h / 2);
  await page.mouse.down();
  await page.mouse.move(f0.x + f0.w / 2, f0.y + f0.h / 2 + b.h * 0.25, { steps: 6 });
  await page.mouse.up();
  await sleep(150);
  check((await pixelAt(page, 0.5, 0.5))[3] === 0 && (await pixelAt(page, 0.5, 0.8))[3] === 255, 'dragging inside the frame moves the picture');
  // The bottom-right corner: half the size, the same shape.
  const f1 = await frameBox(page);
  const handle = await page.$$eval('.draw-tf-handle', (hs) => { const r = hs[4].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x - f1.w / 2, handle.y - f1.h / 2, { steps: 6 });
  await page.mouse.up();
  await sleep(150);
  const f2 = await frameBox(page);
  check(Math.abs(f2.w / f1.w - 0.5) < 0.06 && Math.abs(f2.w / f2.h - f1.w / f1.h) < 0.1, `a corner resizes it and keeps its shape (${Math.round(f1.w)}×${Math.round(f1.h)} → ${Math.round(f2.w)}×${Math.round(f2.h)})`);
  await mouseStroke(page, [[0.05, 0.1], [0.3, 0.1]]);
  check((await pixelAt(page, 0.15, 0.1))[3] === 0, 'while the picture is being placed, strokes don\'t draw');
  // (That drag moved the picture: a drag anywhere on the canvas does while it is being placed.)
  const f3 = await frameBox(page);
  // Where on the picture, measured before «Применить»: on a phone the tool's rows come back under it and the canvas moves.
  const pic = await page.evaluate(() => { const f = document.querySelector('.draw-canvas').getBoundingClientRect(); return { x: f.x, y: f.y, width: f.width, height: f.height }; });
  const onPic = [(f3.x + f3.w / 2 - pic.x) / pic.width, (f3.y + f3.h / 2 - pic.y) / pic.height];
  await clickText(page, 'Применить', '.draw-tf-bar button');
  await sleep(200);
  check(!(await page.$('.draw-tf')) && (await pixelAt(page, onPic[0], onPic[1]))[3] === 255, `«Применить» lands it where it is, the frame goes (${onPic.map((v) => v.toFixed(2))}: ${await pixelAt(page, onPic[0], onPic[1])})`);
  await press(page, 'Отменить');
  check((await pixelAt(page, onPic[0], onPic[1]))[3] === 0 && !(await manyLayers(page)), 'one ↶ takes the picture away with its layer');
  await press(page, 'Вернуть');
  check((await pixelAt(page, onPic[0], onPic[1]))[3] === 255, '…and ↷ brings it back');

  // T: the layer's paint in the frame again; «↔» mirrors it.
  await page.keyboard.press('KeyT');
  await page.waitForSelector('.draw-tf', { timeout: 3000 }).then(
    () => check(true, 'T puts the frame round the layer\'s paint'),
    () => check(false, 'T puts the frame round the layer\'s paint'),
  );
  if (await page.$('.draw-tf')) {
    await clickText(page, 'Заполнить', '.draw-tf-bar button');
    check((await pixelAt(page, 0.02, 0.5))[3] === 255, '«Заполнить» covers the canvas with it');
    await page.keyboard.press('Escape');
    await sleep(300);
    check((await pixelAt(page, onPic[0], onPic[1]))[3] === 255 && (await pixelAt(page, 0.02, 0.5))[3] === 0, 'Esc calls the transform off, the layer as it was');
  }
  await page.keyboard.press('KeyB');
  await sleep(300);
  check(!(await page.$('.draw-tf')), 'B leaves the transform tool, its frame goes');

  // Dropped anywhere on the editor, framed, for the screenshot; Esc takes it away again.
  await makePicture(page, 120, 160, '#5aa9e6');
  await dropPicture(page, (await page.$('.draw-full')) ? '.draw-full-top' : (await page.$('.draw-mini-colors')) ? '.draw-mini-colors' : '.draw-colors');
  await page.waitForSelector('.draw-tf', { timeout: 5000 });
  check((await pixelAt(page, 0.5, 0.5))[2] > 200, 'a picture dropped anywhere on the editor comes in');
  await page.$eval('.draw', (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(200);
  await page.screenshot({ path: `${OUT}/${where}-picture.png` });
  await page.keyboard.press('Escape');
  await sleep(200);
  check(!(await page.$('.draw-tf')) && (await pixelAt(page, 0.5, 0.5))[2] < 200, 'Esc: the picture brought in goes');
  // Undone only as far as the picture's own layer (further back are the earlier checks' strokes).
  for (let i = 0; i < 12 && (await manyLayers(page)) && (await undoEnabled(page)); i++) await press(page, 'Отменить');
  check(!(await manyLayers(page)), '↶ back to one layer');
  await press(page, 'Очистить');
}

const blur = () => (p) => p.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());

/** The keys (PC): tools, size, opacity, undo, clear, Alt pipette, Shift lines; the game hears none; zoom and pan over the whole screen. */
async function keys(page, where) {
  log('  keys');
  const unfocus = blur();
  await unfocus(page);
  // In the form the tools stand left of the canvas.
  const side = await page.evaluate(() => {
    const tools = document.querySelector('.draw-main .draw-tools').getBoundingClientRect();
    const c = document.querySelector('.draw-canvas').getBoundingClientRect();
    return { left: tools.right <= c.left, top: Math.abs(tools.top - c.top) < 2 };
  });
  check(side.left && side.top, 'in the form the tools stand in a column left of the canvas');

  if (where === 'room') {
    const at = () => page.evaluate(() => { const p = window.__antiVoid.game.player; return `${p.x.toFixed(2)},${p.z.toFixed(2)}`; });
    const before = await at();
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyA');
    await sleep(900);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyA');
    await sleep(200);
    check((await at()) === before, `W/A with the editor open don't walk the Matia (${before} → ${await at()})`);
  }

  const key = async (...codes) => {
    for (const c of codes) await page.keyboard.down(c);
    for (const c of [...codes].reverse()) await page.keyboard.up(c);
    await sleep(120);
  };
  await key('KeyE');
  check((await settings(page)).tool === 'eraser', 'E picks the eraser');
  await key('KeyB');
  const b1 = await settings(page);
  await key('KeyB');
  const b2 = await settings(page);
  check(b1.tool === 'brush' && b2.tool === 'brush' && b1.preset !== b2.preset, `B picks the brush, B again its next preset (${b1.preset} → ${b2.preset})`);
  await key('KeyB');
  await key('KeyB');
  await key('KeyU');
  const u1 = await settings(page);
  await key('KeyU');
  const u2 = await settings(page);
  check(u1.tool === 'shape' && u1.shape !== u2.shape, `U picks the shape, U again switches it (${u1.shape} → ${u2.shape})`);
  await key('KeyB');
  const size0 = (await settings(page)).tools.brush.size;
  await key('BracketRight');
  await key('BracketRight');
  const size1 = (await settings(page)).tools.brush.size;
  await key('BracketLeft');
  check(size1 === size0 + 2 && (await settings(page)).tools.brush.size === size0 + 1, `[ ] change the size (${size0} → ${size1} → ${size0 + 1})`);
  await key('Digit5');
  const half = (await settings(page)).tools.brush.opacity;
  // In the PC form the opacity is behind ⚙ (26w49a): open it to read the value, then put it away.
  const more = await page.evaluate(() => { const m = document.querySelector('.draw-mini-more:not([aria-pressed="true"])'); m?.click(); return !!m; });
  if (more) await sleep(250);
  const shown = await page.$$eval('.draw-slider', (ls) => [...ls].find((l) => l.textContent.includes('Непрозрачность'))?.querySelector('.draw-value')?.textContent);
  if (more) {
    await page.evaluate(() => document.querySelector('.draw-mini-more[aria-pressed="true"]')?.click());
    await sleep(250);
  }
  await key('Digit0');
  // (The PC form shows no opacity since 26w49a: only the value is checked there.)
  check(half === 0.5 && (shown === '50%' || !!(await page.$('.draw-mini-tools'))) && (await settings(page)).tools.brush.opacity === 1, `5 sets opacity to 50 % («Непрозрачность» shows ${shown}), 0 back to 100 %`);
  await key('BracketLeft');

  // Undo / redo / clear by keys.
  await mouseStroke(page, [[0.1, 0.5], [0.9, 0.5]]);
  const drawn = await inked(page);
  await key('ControlLeft', 'KeyZ');
  const undone = await inked(page);
  await key('ControlLeft', 'KeyY');
  const redone = await inked(page);
  await key('ControlLeft', 'KeyZ');
  await key('ControlLeft', 'ShiftLeft', 'KeyZ');
  check(undone === 0 && redone === drawn && (await inked(page)) === drawn, 'Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z undo and redo');
  await key('Delete');
  const wiped = await inked(page);
  await key('ControlLeft', 'KeyZ');
  check(wiped === 0 && (await inked(page)) === drawn, 'Delete clears, Ctrl+Z brings it back');

  // Keys typed into a text field stay the field's.
  const field = await page.$('textarea, .pf-sticker-composer input.input:not(.draw-px)');
  if (field) {
    await field.click();
    await page.keyboard.type('beb');
    const typed = await page.evaluate((el) => el.value, field);
    check(typed.endsWith('beb') && (await settings(page)).tool === 'brush', 'letters typed into a text field stay text, the tool stays');
    await page.keyboard.down('ControlLeft');
    await page.keyboard.press('KeyA');
    await page.keyboard.up('ControlLeft');
    await page.keyboard.press('Backspace');
    check((await page.evaluate((el) => el.value, field)) === '', 'Ctrl+A and Backspace in the field edit the text, not the drawing');
    await unfocus(page);
  }

  // Alt held: a colour from the drawing, the tool stays.
  await swatch(page, 3);
  await mouseStroke(page, [[0.1, 0.8], [0.4, 0.8]]);
  await swatch(page, 0);
  const b = await box(page);
  await page.keyboard.down('AltLeft');
  await sleep(100);
  await page.mouse.click(b.x + b.w * 0.25, b.y + b.h * 0.8);
  await page.keyboard.up('AltLeft');
  await sleep(150);
  const alt = await settings(page);
  const near = (a, b) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 3);
  check(near(alt.color, '#e8594a') && alt.tool === 'brush', `Alt + click takes the red from the drawing, the brush stays (${alt.color}, ${alt.tool})`);
  await key('Delete');

  // Shift: a straight stroke on from the last one; the line tool snaps to 45°.
  await mouseStroke(page, [[0.1, 0.3], [0.1, 0.3]]);
  await page.keyboard.down('ShiftLeft');
  await page.mouse.click(b.x + b.w * 0.9, b.y + b.h * 0.3);
  await page.keyboard.up('ShiftLeft');
  await sleep(150);
  check((await pixelAt(page, 0.5, 0.3))[3] > 0, 'Shift+click draws a straight stroke on from the last one');
  await key('KeyL');
  await page.keyboard.down('ShiftLeft');
  await mouseStroke(page, [[0.1, 0.7], [0.6, 0.76]]);
  await page.keyboard.up('ShiftLeft');
  check((await pixelAt(page, 0.55, 0.7))[3] > 0 && (await pixelAt(page, 0.55, 0.76))[3] === 0, 'Shift keeps a line level (45° steps)');
  await key('KeyB');
  await key('Delete');

  // F: the whole screen, in the very middle, pixels shown sharp; the wheel zooms around the pointer, Space pans, Ctrl+0 resets.
  await key('KeyF');
  await page.waitForSelector('.draw-full');
  await page.waitForFunction(() => !document.querySelector('.draw-full').getAnimations().length, { timeout: 5000 });
  const full = await box(page);
  const area = await page.$eval('.draw-full-stage', (e) => { const r = e.getBoundingClientRect(); return { mid: r.y + r.height / 2, h: r.height, w: r.width }; });
  const mid = full.y + full.h / 2;
  check(Math.abs(mid - area.mid) < 6 && (full.h > area.h * 0.9 || full.w > area.w * 0.9), `F opens the whole screen; the canvas fills its area, in the middle (centre ${Math.round(mid)} of ${Math.round(area.mid)})`);
  check((await page.$eval('.draw-canvas', (c) => getComputedStyle(c).imageRendering)) === 'pixelated', 'over the whole screen the canvas shows its pixels sharp');
  await mouseStroke(page, [[0.5, 0.5], [0.5, 0.5]]);
  const dotBefore = await pixelAt(page, 0.5, 0.5);
  await page.mouse.move(full.x + full.w * 0.75, full.y + full.h * 0.5);
  for (let i = 0; i < 5; i++) {
    await page.mouse.wheel({ deltaY: -200 });
    await sleep(40);
  }
  await sleep(200);
  const zoomed = await page.$eval('.draw-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  const label = await zoomLabel(page);
  check(zoomed.w > full.w * 2 && !!label, `the wheel zooms in (${Math.round(full.w)} → ${Math.round(zoomed.w)} px, «${label}»)`);
  const underPointer = (full.x + full.w * 0.75 - zoomed.x) / zoomed.w;
  check(Math.abs(underPointer - 0.75) < 0.02, `…around the pointer (the spot under it stays at ${underPointer.toFixed(3)})`);
  // Drawing while zoomed lands where the pointer is.
  const u = (full.x + full.w * 0.75 - 40 - zoomed.x) / zoomed.w;
  await page.mouse.click(full.x + full.w * 0.75 - 40, full.y + full.h * 0.5);
  await sleep(150);
  check((await pixelAt(page, u, 0.5))[3] > 0 && dotBefore[3] > 0, 'a dot drawn while zoomed lands under the pointer');
  await page.keyboard.down(' ');
  await page.mouse.move(full.x + full.w * 0.5, full.y + full.h * 0.5);
  await page.mouse.down();
  await page.mouse.move(full.x + full.w * 0.5 + 120, full.y + full.h * 0.5 + 60, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up(' ');
  await sleep(150);
  const panned = await page.$eval('.draw-canvas', (c) => { const r = c.getBoundingClientRect(); return { x: r.x, y: r.y }; });
  const inkAfterPan = await inked(page);
  check(Math.abs(panned.x - zoomed.x - 120) < 3 && Math.abs(panned.y - zoomed.y - 60) < 3, `Space + drag moves the zoomed canvas (${Math.round(panned.x - zoomed.x)}, ${Math.round(panned.y - zoomed.y)})`);
  await page.screenshot({ path: `${OUT}/${where}-zoom.png` });
  await key('ControlLeft', 'Digit0');
  const reset = await box(page);
  check(Math.abs(reset.w - full.w) < 2 && !(await zoomLabel(page)), 'Ctrl+0 fits it back');
  check(inkAfterPan === (await inked(page)), 'panning with Space draws nothing');
  await key('KeyF');
  check(!(await page.$('.draw-full')), 'F again goes back to the form');
  await key('Delete');
}

/** Picks a tool (on a phone its row opens first: picking one closes it). */
async function tool(page, id) {
  const preset = ['pen', 'pencil', 'soft'].includes(id) ? id : null;
  const button = preset ? 'brush' : id;
  await phoneSheet(page, `.draw-tool[data-tool="${button}"]`);
  // The PC form shows five tools (26w49a): the others by their keys.
  if (await page.$(`.draw-tool[data-tool="${button}"]`)) await page.$eval(`.draw-tool[data-tool="${button}"]`, (b) => b.click());
  else await page.keyboard.press({ brush: 'KeyB', pixel: 'KeyN', eraser: 'KeyE', line: 'KeyL', shape: 'KeyU', fill: 'KeyG', picker: 'KeyI', select: 'KeyW', transform: 'KeyT' }[button]);
  await sleep(100);
  // «Кисть»'s presets: B again goes round them.
  for (let i = 0; preset && i < 6 && ((await settings(page)).preset ?? 'pencil') !== preset; i++) {
    await page.keyboard.press('KeyB');
    await sleep(80);
  }
}
/** Alpha values on the canvas: how many are see-through, solid and in between. */
const alphas = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.draw-canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    const out = { clear: 0, solid: 0, part: 0, max: 0 };
    for (let i = 3; i < d.length; i += 4) {
      if (d[i] === 0) out.clear++;
      else if (d[i] === 255) out.solid++;
      else out.part++;
      out.max = Math.max(out.max, d[i]);
    }
    return out;
  });
const pixelAt = (page, u, v) =>
  page.evaluate((u, v) => {
    const c = document.querySelector('.draw-canvas');
    return [...c.getContext('2d').getImageData(Math.floor(c.width * u), Math.floor(c.height * v), 1, 1).data];
  }, u, v);
const settings = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('anti-void.drawing') ?? '{}'));

/** Every tool once: the brush at 50 %, pixel pencil, the brush's soft one, eraser, line, shape + fill, pipette, any colour. */
async function tools(page, where) {
  const toolCount = (await page.$$('.draw-tools .draw-tool[data-tool]')).length;
  check(toolCount === ((await page.$('.draw-mini-tools')) ? 5 : 9), `nine tools in the bar, five in the PC form (${toolCount})`);

  await tool(page, 'pencil');
  await page.keyboard.press('Digit5');
  await mouseStroke(page, [[0.1, 0.5], [0.9, 0.5], [0.5, 0.45], [0.5, 0.55]]);
  const m = await alphas(page);
  check(m.max > 100 && m.max < 160, `the brush at 50 % doesn't darken where it crosses itself (max alpha ${m.max})`);
  await page.keyboard.press('Digit0');
  await press(page, 'Очистить');

  await tool(page, 'pixel');
  await mouseStroke(page, [[0.1, 0.2], [0.6, 0.8], [0.9, 0.3]]);
  const px = await alphas(page);
  check(px.solid > 20 && px.part === 0, `the pixel pencil has no soft edges (${px.solid} solid, ${px.part} half)`);
  await press(page, 'Очистить');

  await tool(page, 'soft');
  await mouseStroke(page, [[0.1, 0.5], [0.9, 0.5]]);
  const soft = await alphas(page);
  check(soft.part > soft.solid && soft.part > 100, `the soft brush fades at the edges (${soft.part} half, ${soft.solid} solid)`);
  await press(page, 'Очистить');

  await tool(page, 'pencil');
  await mouseStroke(page, [[0.1, 0.5], [0.9, 0.5]]);
  const line0 = await inked(page);
  await tool(page, 'eraser');
  await mouseStroke(page, [[0.5, 0.1], [0.5, 0.9]]);
  const line1 = await inked(page);
  check(line1 < line0 && line1 > 0, `the eraser takes a gap out of the line (${line0} → ${line1} px)`);
  await press(page, 'Очистить');

  await tool(page, 'line');
  await mouseStroke(page, [[0.1, 0.1], [0.3, 0.4], [0.9, 0.9]]);
  const onLine = await pixelAt(page, 0.5, 0.5);
  check(onLine[3] > 0, 'the line tool draws a straight line from corner to corner, whatever the way between');
  await press(page, 'Очистить');

  // A red frame with the shape tool, then the bucket inside it.
  await swatch(page, 3);
  await tool(page, 'shape');
  await phoneSheet(page, '.draw-tools [aria-label="Прямоугольник"]');
  check(!!(await page.$('.draw-tools [aria-label="Прямоугольник"]')), 'the shape tool offers a rectangle and an oval');
  await mouseStroke(page, [[0.25, 0.25], [0.75, 0.75]]);
  const frame = await inked(page);
  check(frame > 50 && (await pixelAt(page, 0.5, 0.5))[3] === 0, `an outlined rectangle (${frame} px), empty inside`);
  await swatch(page, 9);
  await tool(page, 'fill');
  await mouseStroke(page, [[0.5, 0.5], [0.5, 0.5]]);
  const inside = await pixelAt(page, 0.5, 0.5);
  const outside = await pixelAt(page, 0.1, 0.1);
  check(inside[3] === 255 && inside[2] > inside[0] && outside[3] === 0, `the bucket fills the inside blue and stops at the frame (${inside} / ${outside})`);
  await press(page, 'Отменить');
  check((await pixelAt(page, 0.5, 0.5))[3] === 0, 'a fill is one ↶ step');
  await press(page, 'Вернуть');

  await tool(page, 'picker');
  await mouseStroke(page, [[0.25, 0.25], [0.25, 0.25]]);
  const picked = await settings(page);
  check(picked.color === '#e8594a' && picked.tool === 'fill', `the pipette takes the frame's red and hands back the bucket (${picked.color}, ${picked.tool})`);
  await press(page, 'Очистить');

  // Any colour, typed; it joins the recent ones. The menu floats: nothing under it moves.
  const optionsAt = () => page.$eval('.draw-mini-top, .draw-options', (e) => Math.round(e.getBoundingClientRect().top));
  // (On a phone the colours' sheet takes the tools' place: only the floating is checked there.)
  const before = MOBILE ? null : await optionsAt();
  await phoneSheet(page, '.draw-any');
  await page.$eval('.draw-any', (b) => b.click());
  await page.waitForSelector('.draw-picker-hex');
  const floating = await page.$eval('.draw-popover', (e) => getComputedStyle(e).position === 'fixed' && !e.closest('.draw-stage'));
  check(floating && (MOBILE || (await optionsAt()) === before), 'the colour menu floats over the editor and moves nothing');
  await page.$eval('.draw-picker-hex', (i) => i.select());
  await page.type('.draw-picker-hex', '#123456');
  await page.$eval('.draw-picker-hex', (i) => i.blur());
  await sleep(200);
  const typed = await settings(page);
  check(typed.color === '#123456' && typed.recent[0] === '#123456' && !!(await page.$('.draw-recent .swatch')), 'a typed #hex becomes the colour and the first recent one');
  await page.$eval('.draw-picker', (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(200);
  await page.screenshot({ path: `${OUT}/${where}-picker.png` });
  await clickText(page, 'Готово', '.draw-picker button');
  await phoneSheet(page, '.draw-any');
  await page.$eval('.draw-any', (b) => b.click());
  await page.waitForSelector('.draw-popover');
  const b0 = await box(page);
  // A spot of the canvas the menu doesn't cover.
  // Every floating card (in the PC form the colours' menu and the picker over it).
  const menu = await page.$$eval('.draw-popover', (es) => { const rs = [...es].map((e) => e.getBoundingClientRect()); const x = Math.min(...rs.map((r) => r.x)); const y = Math.min(...rs.map((r) => r.y)); return { x, y, w: Math.max(...rs.map((r) => r.right)) - x, h: Math.max(...rs.map((r) => r.bottom)) - y }; });
  const spots = [[0.05, 0.05], [0.95, 0.05], [0.05, 0.95], [0.95, 0.95]].map(([u, v]) => [b0.x + b0.w * u, b0.y + b0.h * v]);
  const free = spots.find(([x, y]) => x < menu.x || x > menu.x + menu.w || y < menu.y || y > menu.y + menu.h) ?? spots[0];
  await page.mouse.click(free[0], free[1]);
  await sleep(200);
  check(!(await page.$('.draw-popover')), 'a press outside closes the colour menu');
  if (await page.$('.draw-popover')) await page.keyboard.press('Escape');
  await press(page, 'Очистить');

  // Each tool keeps its own size.
  await tool(page, 'pencil');
  await page.$eval('.draw-slider input[type="range"]', (r) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '20');
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await tool(page, 'pixel');
  const sizes = (await settings(page)).tools;
  check(sizes.brush.size === 20 && sizes.pixel.size !== 20, `sizes are the tool's own (brush ${sizes.brush.size}, pixel ${sizes.pixel.size})`);
  await tool(page, 'pencil');
  await page.$eval('.draw-slider input[type="range"]', (r) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '4');
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await swatch(page, 0);
  await sleep(150);

  // Pixel edges: the eraser and the bucket keep a pixel drawing crisp.
  await tool(page, 'pixel');
  await page.$eval('.draw-slider input[type="range"]', (r) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '2');
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  // A closed pixel square…
  for (const [a, b] of [[[0.3, 0.3], [0.7, 0.3]], [[0.7, 0.3], [0.7, 0.7]], [[0.7, 0.7], [0.3, 0.7]], [[0.3, 0.7], [0.3, 0.3]]]) await mouseStroke(page, [a, b]);
  await tool(page, 'fill');
  await edges(page, 'пиксельные');
  await mouseStroke(page, [[0.5, 0.5], [0.5, 0.5]]);
  const filled = await alphas(page);
  check((await pixelAt(page, 0.5, 0.5))[3] === 255 && filled.part === 0 && (await pixelAt(page, 0.1, 0.1))[3] === 0, `the pixel fill fills the pixel square crisp (${filled.part} half-clear pixels)`);
  await tool(page, 'eraser');
  await edges(page, 'пиксельные');
  await mouseStroke(page, [[0.2, 0.5], [0.8, 0.52]]);
  const erased = await alphas(page);
  check(erased.part === 0 && (await pixelAt(page, 0.5, 0.5))[3] === 0, `the pixel eraser takes whole pixels away, no soft edge left (${erased.part} half-clear pixels)`);
  await edges(page, 'гладкие');
  await tool(page, 'fill');
  await edges(page, 'гладкие');
  await press(page, 'Очистить');
  await tool(page, 'pixel');
  await page.$eval('.draw-slider input[type="range"]', (r) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '1');
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await tool(page, 'pencil');

  // The ready colours and «any colour» stay on one line; the recent ones have their own.
  const oneLine = await page.$$eval('.draw-colors > .swatch', (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size === 1);
  // The PC form (26w49a): one column on the canvas's right instead, the current colour over the recent ones.
  const column = await page.evaluate(() => { const col = document.querySelector('.draw-mini-colors'); if (!col) return null; const xs = [...col.children].map((e) => Math.round(e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2)); return { n: xs.length, one: new Set(xs).size === 1 }; });
  if (column) check(column.one && column.n >= 2 && column.n <= 5, `the PC form's colours: one column, the current one and up to 4 recent (${column.n})`);
  else check(oneLine && !!(await page.$('.draw-recent .swatch')), 'the 12 colours and «any colour» fit on one line, the recent ones on a line of their own');

  // A showcase of every tool for the screenshot.
  const color = (i) => swatch(page, i);
  await color(5);
  await tool(page, 'shape');
  await phoneSheet(page, '.draw-tools [aria-label="Овал"]');
  await page.$eval('.draw-tools [aria-label="Овал"]', (b) => b.click());
  await clickText(page, 'заливка', '.draw .segmented button');
  await mouseStroke(page, [[0.62, 0.08], [0.95, 0.62]]);
  await clickText(page, 'контур', '.draw .segmented button');
  await phoneSheet(page, '.draw-tools [aria-label="Прямоугольник"]');
  await page.$eval('.draw-tools [aria-label="Прямоугольник"]', (b) => b.click());
  await color(0);
  await tool(page, 'pencil');
  await mouseStroke(page, [[0.05, 0.3], [0.2, 0.12], [0.35, 0.3], [0.5, 0.12]]);
  await color(3);
  await tool(page, 'pencil');
  await mouseStroke(page, [[0.05, 0.5], [0.55, 0.45]]);
  await color(9);
  await tool(page, 'soft');
  await mouseStroke(page, [[0.08, 0.72], [0.3, 0.65], [0.55, 0.75]]);
  await color(7);
  await tool(page, 'pixel');
  await mouseStroke(page, [[0.05, 0.9], [0.9, 0.9]]);
  await color(10);
  await tool(page, 'shape');
  await mouseStroke(page, [[0.65, 0.7], [0.95, 0.95]]);
  await tool(page, 'pencil');
  await color(0);
  await page.$eval('.draw', (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(300);
  await page.screenshot({ path: `${OUT}/${where}-tools.png` });
  await press(page, 'Очистить');
}

async function newPlayer(ctx) {
  const page = await ctx.newPage();
  await page.setViewport(VIEW);
  page.on('pageerror', (e) => log('PAGEERROR', e.message));
  await page.goto(`${BASE}?e2e=1${MOBILE ? '&touch' : ''}`);
  if (MOBILE) {
    // The phone keeps colours, options and the picture in sheets: open the one a selector needs first.
    for (const m of ['$', '$$', '$eval', '$$eval', 'waitForSelector']) {
      const orig = page[m].bind(page);
      page[m] = async (sel, ...rest) => {
        await phoneSheet(page, sel);
        return orig(sel, ...rest);
      };
    }
  }
  await waitScreen(page, 'auth');
  const r = await page.evaluate((u) => window.__antiVoid.authenticate('register', u, 'secret-pass'), `draw_${tag}_${Math.random().toString(36).slice(2, 5)}`);
  if (r) throw new Error(`register: ${JSON.stringify(r)}`);
  await waitScreen(page, 'home');
  await page.evaluate(async () => {
    const a = window.__antiVoid;
    a.createMatia({ kind: 'home' });
    await new Promise((res) => setTimeout(res, 400));
    await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  });
  return page;
}

/** The PNG sent for the newest entry: its size and whether a corner is see-through. */
const lastDrawing = (page) =>
  page.evaluate(async () => {
    const img = document.querySelector('.gb-drawing');
    if (!img) return null;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    return { w: img.naturalWidth, h: img.naturalHeight, cornerAlpha: g.getImageData(0, 0, 1, 1).data[3] };
  });

/** The "throw it away?" card: its title, or null when it isn't up. */
const discardTitle = (page) => page.$eval('.draw-discard h2', (e) => e.textContent).catch(() => null);
const unloadAsks = (page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });

/**
 * Leaving with something unsent asks first. `close` tries to leave (Esc, a click beside, «Назад»…),
 * `closed` says whether it did. `textField`: where the entry's text or the caption is typed;
 * `entryTitle`: the question when only that text is there.
 */
async function guard(page, where, close, closed, textField, entryTitle) {
  log('  leaving with something unsent');
  await collapse(page);
  await blur()(page);
  check(!(await unloadAsks(page)), 'nothing unsent: reloading the page asks nothing');
  // Text only.
  await page.click(textField);
  await page.keyboard.type('Привет!');
  await blur()(page);
  await close();
  check((await discardTitle(page)) === entryTitle, `with a text only: «${entryTitle}» (${await discardTitle(page)})`);
  await page.keyboard.press('Escape');
  await sleep(250);
  check(!(await discardTitle(page)) && !(await closed()), 'Esc on the card keeps everything open');
  // A drawing (a beat after the field lets go of the focus).
  await sleep(300);
  await fullOnPhone(page);
  await mouseStroke(page, [[0.2, 0.5], [0.8, 0.5]]);
  await collapse(page);
  const drawn = await inked(page);
  check(await unloadAsks(page), 'with a drawing, reloading or closing the tab asks (the browser\'s own question)');
  await close();
  check((await discardTitle(page)) === (where === 'sticker' ? 'Выбросить стикер?' : 'Выбросить рисунок?'), `with a drawing the card asks (${await discardTitle(page)})`);
  await page.waitForFunction(() => document.activeElement?.textContent === 'Вернуться', { timeout: 1500 }).catch(() => null);
  const focused = await page.evaluate(() => (document.activeElement?.textContent === 'Вернуться' ? 'Вернуться' : `${document.activeElement?.tagName}.${document.activeElement?.className}`));
  check(focused === 'Вернуться', `«Вернуться» has the focus (${focused})`);
  await page.keyboard.press('Delete');
  await sleep(150);
  check((await inked(page)) === drawn, 'keys pressed while the card asks don\'t reach the drawing');
  await page.keyboard.press('Enter');
  await sleep(250);
  check(!(await discardTitle(page)) && !(await closed()) && (await inked(page)) === drawn, 'Enter on «Вернуться» goes back to the drawing, all of it');
  await page.screenshot({ path: `${OUT}/${where}-before-discard.png` });
  await close();
  await page.waitForSelector('.draw-discard');
  await sleep(250);
  await page.screenshot({ path: `${OUT}/${where}-discard.png` });
  await clickText(page, 'Выбросить', '.draw-discard button');
  await sleep(500);
  check(await closed(), '«Выбросить» leaves');
}

async function collapse(page) {
  if (await page.$('.draw-full')) await page.$eval('.draw-collapse', (b) => b.click());
}

/** A phone's small form is only a preview: what is drawn or cleared is done over the whole screen. */
async function fullOnPhone(page) {
  if (!MOBILE || (await page.$('.draw-full'))) return;
  await page.$eval('.draw-expand', (b) => b.click());
  await page.waitForSelector('.draw-full');
  await sleep(300);
}

async function signWithDrawing(page, where) {
  await collapse(page);
  await makePicture(page, 60, 60, '#3f9b6b');
  await dropPicture(page, '.gb-form textarea');
  const fromForm = await page.waitForSelector('.draw-tf', { timeout: 5000 }).then(() => true, () => false);
  check(fromForm && (await inked(page)) > 0, 'a picture dropped on the guestbook form comes into the drawing too');
  await page.keyboard.press('Escape');
  await sleep(200);
  await fullOnPhone(page);
  await press(page, 'Очистить');
  // Nothing drawn and no text: refused, as before.
  await clickText(page, 'Оставить запись');
  const refusedEmpty = await page.waitForFunction(() => document.body.innerText.includes('Напишите что-нибудь или нарисуйте'), { timeout: 3000 }).then(() => true, () => false);
  if (!refusedEmpty) log('DEBUG', await page.evaluate(() => ({ note: [...document.querySelectorAll('.note')].map((n) => n.textContent), picture: !!document.querySelector('.draw-picture .draw-slider'), text: document.querySelector('.gb-form textarea')?.value, entries: document.querySelectorAll('.gb-entry').length })));
  check(refusedEmpty, 'an empty drawing and no text is refused');
  await mouseStroke(page, [[0.3, 0.4], [0.5, 0.6], [0.7, 0.4]]);
  await clickText(page, 'Оставить запись');
  await page.waitForFunction(() => document.body.innerText.includes('Спасибо! Запись в книге.'), { timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('.gb-drawing'), { timeout: 15000 });
  const png = await lastDrawing(page);
  check(!!png && png.w === 480 && png.h === 288 && png.cornerAlpha === 0, `${where}: the entry's PNG is 480×288 (twice the 240×144 shown) and clear where nothing is drawn (${JSON.stringify(png)})`);
}

async function room() {
  log('== the guestbook in a room');
  const ctx = await browser.createBrowserContext();
  const page = await newPlayer(ctx);
  await page.evaluate(() => window.__antiVoid.createSubspace('Рисунки', `draw_${Math.random().toString(36).slice(2, 6)}`, null));
  await waitScreen(page, 'game');
  await sleep(1500);
  await page.evaluate(() => {
    window.__antiVoid.screen.get().session.client.updateSettings({ guestbookEnabled: true });
    window.__antiVoid.game.placeGuestbook('Книга');
  });
  await sleep(1000);
  await page.evaluate(() => {
    const app = window.__antiVoid;
    const book = app.screen.get().session.client.state.subspace.objects.find((o) => o.rules.some((r) => r.actions.some((a) => a.type === 'openGuestbook')));
    app.game.teleport(book.position.x + 0.7, book.position.z + 0.7);
  });
  await sleep(500);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => document.body.innerText.includes('Оставить запись'), { timeout: 20000 });
  await drawToggle(page);
  await page.waitForFunction(() => document.querySelector('.draw-canvas'), { timeout: 5000 });
  await sleep(500);
  await exercise(page, 'room');
  await signWithDrawing(page, 'room');

  // ✕ only puts the drawing away.
  await drawToggle(page);
  await page.waitForSelector('.draw-canvas');
  await collapse(page);
  await fullOnPhone(page);
  await mouseStroke(page, [[0.3, 0.3], [0.7, 0.7]]);
  const kept = await inked(page);
  await drawToggle(page);
  check(!(await page.$('.draw-canvas')), '✕ puts the editor away');
  await drawToggle(page);
  await page.waitForSelector('.draw-canvas');
  await collapse(page);
  check(kept > 0 && (await inked(page)) === kept, '…and «Нарисовать рисунок» again brings the same drawing back');
  await fullOnPhone(page);
  await press(page, 'Очистить');

  const bookOpen = () => page.evaluate(() => document.body.innerText.includes('Оставить запись'));
  let tries = 0;
  await guard(
    page,
    'room',
    // Esc the first times, a click beside the book after.
    async () => {
      if (tries++ % 2) await page.mouse.click(8, 400);
      else await page.keyboard.press('Escape');
      await sleep(300);
    },
    async () => !(await bookOpen()),
    '.gb-form textarea',
    'Выбросить запись?',
  );
  await ctx.close();
}

async function guestbookPage() {
  log('== the guestbook page');
  const ctx = await browser.createBrowserContext();
  const page = await newPlayer(ctx);
  await page.evaluate(() => window.__antiVoid.openGuestbook());
  await waitScreen(page, 'guestbook');
  await drawToggle(page);
  await page.waitForFunction(() => document.querySelector('.draw-canvas'), { timeout: 5000 });
  await sleep(500);
  await exercise(page, 'page');
  await signWithDrawing(page, 'page');
  await drawToggle(page);
  await page.waitForSelector('.draw-canvas');
  await guard(
    page,
    'page',
    async () => {
      await clickText(page, 'Назад');
      await sleep(300);
    },
    async () => (await page.evaluate(() => window.__antiVoid.screen.get().name)) !== 'guestbook',
    '.gb-form textarea',
    'Выбросить запись?',
  );
  await ctx.close();
}

async function sticker() {
  log('== a sticker');
  const ctx = await browser.createBrowserContext();
  const page = await newPlayer(ctx);
  const me = await page.evaluate(() => window.__antiVoid.backend.get().account.username);
  await page.evaluate((u) => window.__antiVoid.openProfile(u), me);
  await stickerButton(page);
  await page.waitForFunction(() => document.querySelector('.pf-sticker-composer') && document.querySelector('.draw-canvas'), { timeout: 5000 });
  await sleep(700);
  await exercise(page, 'sticker');
  await collapse(page);
  await clickText(page, 'Выбрать место');
  const refused = await page.waitForFunction(() => document.body.innerText.includes('Сначала нарисуйте что-нибудь'), { timeout: 3000 }).then(() => true, () => false);
  if (!refused) await page.screenshot({ path: `${OUT}/sticker-not-refused.png` });
  check(refused, 'an empty sticker is refused');
  await fullOnPhone(page);
  await mouseStroke(page, [[0.2, 0.2], [0.8, 0.8]]);
  await collapse(page);
  // The PNG handed on: as big as the canvas, clear in a corner.
  const png = await page.evaluate(async () => {
    const c = document.querySelector('.draw-canvas');
    return { w: c.width, h: c.height };
  });
  check(png.w === 400 && png.h === 400, `sticker canvas is 400×400, twice the 200×200 shown (${png.w}×${png.h})`);
  await clickText(page, 'Выбрать место');
  const placed = await page.waitForFunction(() => document.querySelector('.pf-sticker-placing .pf-sticker-pic img'), { timeout: 5000 }).then(() => true, () => false);
  check(placed, 'a drawn sticker goes on to be placed');
  const out = placed
    ? await page.evaluate(async () => {
        const img = document.querySelector('.pf-sticker-placing .pf-sticker-pic img');
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        return { w: img.naturalWidth, h: img.naturalHeight, cornerAlpha: c.getContext('2d').getImageData(399, 0, 1, 1).data[3] };
      })
    : null;
  check(out?.w === 400 && out?.h === 400 && out.cornerAlpha === 0, `the sticker's PNG is 400×400 and clear where nothing is drawn (${JSON.stringify(out)})`);

  // A new sticker, then leaving it: «Отмена» and Esc ask first.
  await page.keyboard.press('Escape');
  await sleep(500);
  await stickerButton(page);
  await page.waitForFunction(() => document.querySelector('.pf-sticker-composer') && document.querySelector('.draw-canvas'), { timeout: 5000 });
  await sleep(500);
  let tries = 0;
  await guard(
    page,
    'sticker',
    async () => {
      if (tries++ % 2) await clickText(page, 'Отмена', '.pf-sticker-composer button');
      else await page.keyboard.press('Escape');
      await sleep(300);
    },
    async () => !(await page.$('.pf-sticker-composer')),
    '.pf-sticker-composer input.input:not(.draw-px)',
    'Выбросить стикер?',
  );
  await ctx.close();
}

try {
  if (!ONLY || ONLY === 'room') await room();
  if (!ONLY || ONLY === 'page') await guestbookPage();
  if (!ONLY || ONLY === 'sticker') await sticker();
} catch (e) {
  failures++;
  log('ERROR', e.message);
}
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);
