/* global console, window, fetch, setTimeout, document */
// Live scenes: the real game (Pages edition on the virtual clock: vite.live.config.ts + live-prelude.js)
// stepped frame by frame and screenshotted with its real interface, into
// .local/films/<film>/frames/<scene id>/. Scripts: editor, guestbook.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch } from './browser.mjs';
import { filmDir, LIVE_BASE, LOCAL } from './paths.mjs';

const FPS = 30;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
/** How wide the game's window is, CSS px: a narrower one shows the interface bigger in the 1080 frame. */
const VIEW = { guestbook: 600, editor: 720, transform: 900, profile: 800, drawing: 600, placePicture: 800, matia: 600, home: 600 };

export async function renderLive(plan, scene, scale = 1) {
  const out = join(filmDir(plan.name), 'frames', scene.id);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const view = VIEW[scene.script] ?? 720;
  const { browser, page } = await launch({ width: view + 100, height: Math.round((view * 16) / 9) + 140 });
  try {
    await page.setViewport({ width: view, height: Math.round((view * 16) / 9), deviceScaleFactor: (1080 / view) * scale });
    await enter(page, scene);
    const fr = (t) => Math.round((t - scene.from) * FPS);
    let n = 0;
    const frame = async () => {
      await page.evaluate((ms) => window.__live.step(ms), 1000 / FPS);
      writeFileSync(join(out, `${String(n).padStart(5, '0')}.png`), await page.screenshot({ type: 'png' }));
      n += 1;
    };
    await SCRIPTS[scene.script](page, scene.params, fr, scene.frames, frame);
    log(`${scene.id}: ${n} frames`);
  } finally {
    // Firefox sometimes never answers the close: give it 15 s, then end its process.
    await Promise.race([browser.close().catch(() => {}), new Promise((r) => setTimeout(r, 15000))]);
    try {
      browser.process()?.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

/** Into the room as a fresh player with the given Матия, the room's pictures in place, then the clock stops. */
async function enter(page, scene) {
  await page.goto(`${LIVE_BASE}?e2e=1`, { waitUntil: 'domcontentloaded', timeout: 180000 });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
  const as = scene.as && scene.as !== 'room' ? JSON.parse(readFileSync(join(LOCAL, 'players', `${scene.as}.json`), 'utf8')).matia : null;
  await page.evaluate(
    async (key, file, info, as) => {
      const a = window.__antiVoid;
      const m = await import('/tools/promo/live-mount.tsx');
      let data;
      let character = as;
      if (file) {
        const { readSubspace } = await import('/src/fileformat/readSubspace.ts');
        const r = await readSubspace(await (await fetch(`/tools/promo/.local/rooms/${key}.subspace`)).blob(), a.persistence.assets);
        data = r.subspace;
        character ??= r.character;
      } else {
        data = await (await fetch(`/tools/promo/.local/rooms/${key}.json`)).json();
        await m.preload(a.persistence.assets, [...JSON.stringify(data).matchAll(/[0-9a-f]{64}/g)].map((x) => x[0]));
      }
      if (as) await m.preload(a.persistence.assets, [...JSON.stringify(as).matchAll(/[0-9a-f]{64}/g)].map((x) => x[0]));
      a.createMatia({ kind: 'home' });
      await new Promise((res) => setTimeout(res, 400));
      await a.finishMatia(character ?? { ...a.screen.get().character, name: 'Матия' }, { kind: 'home' });
      await a.createSubspace(info.name, info.id, data);
    },
    scene.room,
    !!scene.roomInfo.file,
    scene.roomInfo,
    as,
  );
  await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
  // The room loads its pictures in real time, then time stops.
  await new Promise((r) => setTimeout(r, 4000));
  await page.evaluate(() => window.__live.freeze());
  await page.evaluate(installCursor);
}

/**
 * A drawn mouse arrow in the page (the screenshots have no system cursor): it follows every
 * pointer move the script makes and presses in on a click. Hidden until the mouse first moves.
 */
function installCursor() {
  const el = document.createElement('div');
  el.innerHTML =
    '<svg width="26" height="34" viewBox="0 0 26 34"><path d="M2 2 L2 27 L8.5 21 L13 31.5 L17.5 29.5 L13 19.5 L22 19.5 Z" fill="#2c2a27" stroke="#f4f3f0" stroke-width="2.2" stroke-linejoin="round"/></svg>';
  Object.assign(el.style, { position: 'fixed', left: '0', top: '0', zIndex: '2147483647', pointerEvents: 'none', display: 'none', transformOrigin: '2px 2px', filter: 'drop-shadow(0 1px 1.5px rgba(40,36,32,.35))' });
  document.body.append(el);
  let x = 0;
  let y = 0;
  let pressed = false;
  const place = () => {
    el.style.transform = `translate(${x - 2}px, ${y - 2}px) scale(${pressed ? 0.86 : 1})`;
  };
  window.addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; el.style.display = 'block'; place(); }, true);
  window.addEventListener('pointerdown', () => { pressed = true; place(); }, true);
  window.addEventListener('pointerup', () => { pressed = false; place(); }, true);
}

const byId = (prefix) => `window.__antiVoid.screen.get().session.client.state.subspace.objects.find((x) => x.id.startsWith('${prefix}'))`;
const clickText = (page, text, selector = 'button') =>
  page.evaluate(
    (t, s) => {
      const els = [...document.querySelectorAll(s)].filter((e) => e.textContent.trim().includes(t));
      els.sort((a, b) => a.textContent.length - b.textContent.length);
      els[0]?.click();
      return !!els[0];
    },
    text,
    selector,
  );
const easeInOut = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
/** A hand's moves: 'out' flicks and slows down, 'back' overshoots a little and settles. */
const EASES = {
  inOut: easeInOut,
  out: (k) => 1 - (1 - k) ** 4,
  back: (k) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2,
};

const SCRIPTS = {
  /** The editor opens on an object (its «Вид» card), its «Размер» grows by the slider, «Дублировать». */
  async editor(page, p, fr, total, frame) {
    const [s0, s1] = p.scale ?? [null, null];
    for (let f = 0; f < total; f++) {
      if (p.wave !== undefined && f === fr(p.wave)) await page.evaluate(() => window.__antiVoid.game.emote('wave'));
      if (f === fr(p.open)) {
        await page.evaluate(() => window.__antiVoid.game.enterEditor());
        await page.evaluate(`window.__antiVoid.game.select(${byId(p.object)}.id)`);
      }
      if (s0 !== null && p.growFrom !== undefined && f > fr(p.growFrom) && f <= fr(p.growTo)) {
        const k = easeInOut((f - fr(p.growFrom)) / (fr(p.growTo) - fr(p.growFrom)));
        await page.evaluate(
          (src, scale) => window.__antiVoid.screen.get().session.client.updateObject({ ...eval(src), scale }),
          byId(p.object),
          Math.round((s0 + (s1 - s0) * k) * 100) / 100,
        );
      }
      if (p.duplicate !== undefined && f === fr(p.duplicate)) await clickText(page, 'Дублировать');
      await frame();
    }
  },

  /**
   * The editor's «Трансформация» driven by the real keys and mouse, as a player would: the tool on
   * and `object` picked before the first frame; then G (move), R (turn), T (size) drags, each
   * [from, to, dx, dy] (seconds, CSS px the mouse travels), confirmed by Enter; «Полный» at
   * `full`; `pick` objects added with Ctrl one by one from `pickAt` and grouped (Ctrl+G) at
   * `group`; `groupMove` drags the group with G; Ctrl+Z at `undo`.
   */
  async transform(page, p, fr, total, frame) {
    const step = (n) => page.evaluate((k) => { for (let i = 0; i < k; i++) window.__live.step(1000 / 30); }, n);
    await page.evaluate(() => window.__antiVoid.game.enterEditor());
    await step(10);
    // The tool's button is an icon: pressed by its label, as a screen reader would.
    const toolOn = () => page.evaluate(() => document.querySelector('button[aria-label="Трансформация"]')?.click());
    if (p.toolAt === undefined) await toolOn();
    await page.evaluate(`window.__antiVoid.game.select(${byId(p.object)}.id)`);
    // The editor camera glides to the object: let it settle before the first frame.
    await step(60);
    await page.evaluate((z) => window.__antiVoid.game.cameraCtl.zoom(z), p.zoom ?? -2);
    await step(30);
    // A wider page (VIEW.transform) keeps the editor's panel to the right third: the middle, where the
    // editor camera turns to whatever is picked, stays in the open.
    /** The mouse never leaves the page (the browser refuses a move out of it). */
    const inside = (x, y) => {
      const vp = page.viewport();
      return [Math.min(vp.width - 2, Math.max(2, x)), Math.min(vp.height - 2, Math.max(2, y))];
    };
    /** Where an object (or the middle of the picked ones) is on the page. */
    const screenOf = (ids) =>
      page.evaluate((ids) => {
        const g = window.__antiVoid.game;
        const v = g.engine.camera.position.clone();
        const sum = v.clone().set(0, 0, 0);
        let n = 0;
        for (const id of ids) if (g.objects.centerOf(id, v)) { sum.add(v); n++; }
        sum.multiplyScalar(1 / Math.max(1, n)).project(g.engine.camera);
        const r = g.engine.canvas.getBoundingClientRect();
        return { x: r.left + ((sum.x + 1) / 2) * r.width, y: r.top + ((1 - sum.y) / 2) * r.height };
      }, ids);
    const objectId = await page.evaluate(`${byId(p.object)}.id`);
    log('object at', JSON.stringify(await screenOf([objectId])));
    const pickIds = [];
    for (const pre of p.pick ?? []) pickIds.push(await page.evaluate(`${byId(pre)}.id`));
    const drags = [
      ['KeyG', p.move, [objectId]],
      ['KeyR', p.rotate, [objectId]],
      ['KeyT', p.size, [objectId]],
      ['KeyG', p.groupMove, [objectId, ...pickIds]],
    ].filter(([, d]) => d);
    let live = null;
    for (let f = 0; f < total; f++) {
      for (const [key, d, ids] of drags) {
        const [t0, t1, dx, dy] = d;
        if (f === fr(t0)) {
          const at = await screenOf(ids);
          await page.mouse.move(...inside(at.x, at.y));
          await page.keyboard.press(key);
          live = { at, dx, dy, f0: fr(t0), f1: fr(t1) };
        }
      }
      if (live && f > live.f0 && f <= live.f1) {
        const k = easeInOut((f - live.f0) / (live.f1 - live.f0));
        await page.mouse.move(...inside(live.at.x + live.dx * k, live.at.y + live.dy * k));
        if (f === live.f1) {
          // Enter ends a G/R/T drag (a click would also land on whatever is under the mouse).
          await page.keyboard.press('Enter');
          live = null;
        }
      }
      if (p.toolAt !== undefined && f === Math.max(0, fr(p.toolAt))) await toolOn();
      if (p.full !== undefined && f === fr(p.full)) await clickText(page, 'Полный');
      if (p.pickAt !== undefined) {
        pickIds.forEach((id, i) => {
          if (f === fr(p.pickAt + i * 0.15)) page.evaluate((id) => window.__antiVoid.game.togglePicked(id), id);
        });
      }
      if (p.group !== undefined && f === fr(p.group)) {
        await page.keyboard.down('Control');
        await page.keyboard.press('KeyG');
        await page.keyboard.up('Control');
      }
      if (p.undo !== undefined && f === fr(p.undo)) {
        await page.keyboard.down('Control');
        await page.keyboard.press('KeyZ');
        await page.keyboard.up('Control');
      }
      await frame();
    }
  },

  /**
   * A player's profile window (the game's own ProfileOverlay) with the profile saved from the site
   * (.local/players/<user>.json): opened before the first frame or at `open`, then scrolled by the
   * mouse wheel by `scroll: [from, to, px]`.
   */
  async profile(page, p, fr, total, frame) {
    await page.evaluate(async (user) => {
      const a = window.__antiVoid;
      const m = await import('/tools/promo/live-mount.tsx');
      const view = await (await fetch(`http://127.0.0.1:5195/local/players/${user}.json`)).json();
      await m.preload(a.persistence.assets, [...JSON.stringify(view).matchAll(/[0-9a-f]{64}/g)].map((x) => x[0]));
      a.loadProfile = async () => view;
    }, p.user);
    const open = () => page.evaluate((user) => window.__antiVoid.openProfile(user), p.user);
    if (p.open === undefined || fr(p.open) <= 0) {
      await open();
      // The avatar, frame and pictures decode in real time: let them land, then time stops again.
      await page.evaluate(() => new Promise((r) => setTimeout(r, 3000)));
      await page.evaluate(() => { for (let i = 0; i < 20; i++) window.__live.step(1000 / 30); });
    }
    // No mouse here: the page scrolls by itself (a cursor would only sit in the middle of the shot).
    /** The profile window's scrolling box: the first one above the profile with more to show than it is tall. */
    const scrollBox = (fn, arg) =>
      page.evaluate(
        (fn, arg) => {
          let box = document.querySelector('.profile-close');
          while (box && !(box.scrollHeight > box.clientHeight + 4 && getComputedStyle(box).overflowY !== 'visible')) box = box.parentElement;
          if (!box) return 0;
          if (fn === 'max') return box.scrollHeight - box.clientHeight;
          box.scrollTo({ top: arg, behavior: 'instant' });
          return arg;
        },
        fn,
        arg,
      );
    // How far it can go: a target past the end would leave the page standing still at the bottom.
    const end = await scrollBox('max');
    log(`profile: ${end} px to scroll`);
    for (let f = 0; f < total; f++) {
      if (p.open !== undefined && fr(p.open) > 0 && f === fr(p.open)) await open();
      for (const [a, b, px, from = 0] of p.flicks ?? (p.scroll ? [p.scroll] : [])) {
        if (f >= fr(a) && f <= fr(b)) {
          const k = Math.min(1, Math.max(0, (f - fr(a)) / (fr(b) - fr(a))));
          const to = Math.min(px, end);
          // A flick slows down to rest; a plain scroll is a sine from rest to rest, arriving at the
          // very end of its span (instant: a smooth scroll would wait on the stopped clock).
          const want = p.flicks ? from + (to - from) * EASES.out(k) : to * (0.5 - 0.5 * Math.cos(Math.PI * k));
          await scrollBox('to', want);
        }
      }
      await frame();
    }
  },

  /**
   * The drawing editor over the whole screen, used with the mouse: `steps` are
   * [from, to, what] - { tool } presses a tool button (its label), { swatch } a colour of the
   * palette by index, { bigger: n } presses «]» n times, { picture: path in .local } lays a picture under the drawing, { more } opens «⚙», { button: text } presses a button, { corner: [id, dx, dy] } drags the picture frame's corner, { path: [x, y][] } draws through these points (0..1 of the canvas) between
   * from and to, { click: [x, y] } clicks the canvas once.
   */
  async drawing(page, p, fr, total, frame) {
    await page.evaluate(async () => {
      window.__pad = (await import('/tools/promo/live-mount.tsx')).mountDrawing();
    });
    await page.evaluate(() => { for (let i = 0; i < 10; i++) window.__live.step(1000 / 30); });
    await page.evaluate(() => document.querySelector('.draw-expand')?.click());
    await page.evaluate(() => { for (let i = 0; i < 30; i++) window.__live.step(1000 / 30); });
    const box = await page.evaluate(() => {
      const els = [...document.querySelectorAll('.draw-canvas')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
      els.sort((a, b) => b.width - a.width);
      const r = els[0];
      return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    });
    if (!box) throw new Error('drawing: no canvas on screen');
    const at = ([x, y]) => [box.x + x * box.w, box.y + y * box.h];
    const vp = page.viewport();
    const inside = (x, y) => [Math.min(vp.width - 2, Math.max(2, x)), Math.min(vp.height - 2, Math.max(2, y))];
    const press = (sel) => page.evaluate((s) => document.querySelector(s)?.click(), sel);
    let down = null;
    for (let f = 0; f < total; f++) {
      for (const [from, to, what] of p.steps) {
        if (what.tool && f === fr(from)) await press(`.draw-tool[aria-label="${what.tool}"]`);
        if (what.swatch !== undefined && f === fr(from)) await page.evaluate((i) => document.querySelectorAll('.swatch')[i]?.click(), what.swatch);
        // A thicker brush: «]» as many times (the editor's own key).
        if (what.bigger && f === fr(from)) for (let i = 0; i < what.bigger; i++) await page.keyboard.press('BracketRight');
        if (what.click && f === fr(from)) await page.mouse.click(...at(what.click));
        // A picture under the drawing (as if dropped), from the promo's .local: it decodes in real time.
        if (what.picture && f === fr(from)) {
          await page.evaluate((u) => window.__pad.put(`http://127.0.0.1:5195/local/${u}`), what.picture);
          await page.evaluate(() => new Promise((r) => setTimeout(r, 800)));
        }
        if (what.button && f === fr(from)) await clickText(page, what.button);
        if (what.more && f === fr(from)) await press('.draw-more-btn');
        // A corner of the picture's frame (or, with `drag`, the picture itself) dragged by (dx, dy) of
        // the canvas between from and to, eased as `ease` says.
        if (what.corner || what.drag) {
          const [id, dx, dy] = what.corner ?? ['body', ...what.drag];
          if (f === fr(from)) {
            const c = await page.evaluate((id) => {
              const el = id === 'body' ? document.querySelector('.draw-frame') : document.querySelector(`.draw-frame-corner[data-corner="${id}"]`);
              const r = el?.getBoundingClientRect();
              return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
            }, id);
            if (c) {
              await page.mouse.move(c.x, c.y);
              await page.mouse.down();
              down = c;
            }
          } else if (down && f <= fr(to)) {
            const k = (EASES[what.ease ?? 'inOut'] ?? easeInOut)((f - fr(from)) / Math.max(1, fr(to) - fr(from)));
            await page.mouse.move(...inside(down.x + dx * box.w * k, down.y + dy * box.h * k));
            if (f === fr(to)) {
              await page.mouse.up();
              down = null;
            }
          }
        }
        if (what.path && f >= fr(from) && f <= fr(to)) {
          const n = what.path.length - 1;
          const k = (f - fr(from)) / Math.max(1, fr(to) - fr(from));
          // Every point the stroke passes this frame, so corners stay sharp.
          const upto = Math.floor(k * n);
          if (f === fr(from)) {
            await page.mouse.move(...at(what.path[0]));
            await page.mouse.down();
            down = 0;
          }
          for (let i = down + 1; i <= upto; i++) await page.mouse.move(...at(what.path[i]));
          down = Math.max(down, upto);
          if (f === fr(to)) {
            await page.mouse.up();
            down = null;
          }
        }
      }
      await frame();
    }
  },

  /**
   * The Матия editor with a player's active Матия (.local/players/<user>.json) or the one in a
   * room file of the film (`fromRoom`), headwear off at
   * first: its part `part` opened (by the part's name) before the first frame, then the switch
   * labelled `toggle` pressed at `at`.
   */
  async matia(page, p, fr, total, frame) {
    await page.evaluate(async (user, roomKey) => {
      const a = window.__antiVoid;
      const m = await import('/tools/promo/live-mount.tsx');
      let matia;
      if (roomKey) {
        // The Матия saved in a .subspace file (a room's, or a Матия alone).
        matia = await m.readMatiaFile(`/tools/promo/.local/rooms/${roomKey}.subspace`, a.persistence.assets);
      } else {
        matia = (await (await fetch(`http://127.0.0.1:5195/local/players/${user}.json`)).json()).matia;
        await m.preload(a.persistence.assets, [...JSON.stringify(matia).matchAll(/[0-9a-f]{64}/g)].map((x) => x[0]));
      }
      const character = structuredClone(matia);
      if (character.parts.hat) character.parts.hat.enabled = false;
      a.screen.set({ name: 'editor', intent: { kind: 'home' }, character, editor: null });
    }, p.user, p.fromRoom ?? null);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 2500)));
    if (p.part) await clickText(page, p.part, 'button, [role=tab]');
    await page.evaluate(() => new Promise((r) => setTimeout(r, 1000)));
    await page.evaluate(() => { for (let i = 0; i < 20; i++) window.__live.step(1000 / 30); });
    for (let f = 0; f < total; f++) {
      if (p.toggle && f === fr(p.at)) await clickText(page, p.toggle, 'label, button, [role=switch]');
      await frame();
    }
  },

  /**
   * A picture placed by hand in the drawing editor (over the whole screen), with the drawn cursor:
   * laid under the drawing before the first frame and left small at `start` [x, y, height] (0..1 of
   * the canvas), «Двигать картинку» on; then the cursor glides to it and carries it to the spot
   * (`move: [from, to]`), glides to its lower right corner and grows it to the canvas' full height,
   * centred (`size`), and presses «Готово» at `done`. Glides take `glide` seconds, on an arc.
   */
  async placePicture(page, p, fr, total, frame) {
    const step = (n) => page.evaluate((k) => { for (let i = 0; i < k; i++) window.__live.step(1000 / 30); }, n);
    await page.evaluate(async () => {
      window.__pad = (await import('/tools/promo/live-mount.tsx')).mountDrawing();
    });
    await step(10);
    await page.evaluate(() => document.querySelector('.draw-expand')?.click());
    await step(20);
    await page.evaluate((u) => window.__pad.put(`http://127.0.0.1:5195/local/${u}`), p.picture);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 1200)));
    await step(5);
    await clickText(page, 'Двигать картинку');
    await step(5);
    const rect = (sel) =>
      page.evaluate((sel) => {
        const els = [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
        els.sort((a, b) => b.width - a.width);
        const r = els[0];
        return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
      }, sel);
    const canvas = await rect('.draw-canvas');
    if (!canvas) throw new Error('placePicture: no canvas');
    /** A quick drag (before the first frame): a few steps, no frames. */
    const quick = async (from, to) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 6, from.y + ((to.y - from.y) * i) / 6);
      await page.mouse.up();
      await step(2);
    };
    // Small first (the lower right corner pulled in, the upper left one stays), then off to the side.
    let f0 = await rect('.draw-frame');
    const aspect = f0.w / f0.h;
    const h0 = p.start[2] * canvas.h;
    await quick({ x: f0.x + f0.w - 1, y: f0.y + f0.h - 1 }, { x: f0.x + h0 * aspect - 1, y: f0.y + h0 - 1 });
    f0 = await rect('.draw-frame');
    await quick({ x: f0.x + f0.w / 2, y: f0.y + f0.h / 2 }, { x: canvas.x + p.start[0] * canvas.w + f0.w / 2, y: canvas.y + p.start[1] * canvas.h + f0.h / 2 });
    // The cursor waits off the picture, lower right.
    const vp = page.viewport();
    let mouse = { x: vp.width * 0.78, y: vp.height * 0.62 };
    await page.mouse.move(mouse.x, mouse.y);
    await step(20);
    // The spot: the canvas' full height, centred.
    const goal = { h: canvas.h, w: canvas.h * aspect };
    goal.x = canvas.x + (canvas.w - goal.w) / 2;
    goal.y = canvas.y;
    log('placePicture: canvas', JSON.stringify(canvas), 'goal', JSON.stringify(goal));

    // A quadratic curve bowed to the side: a hand never travels in a straight line.
    const arc = (a, b, k) => {
      const e = easeInOut(k);
      const mx = (a.x + b.x) / 2 - (b.y - a.y) * 0.18;
      const my = (a.y + b.y) / 2 + (b.x - a.x) * 0.18;
      return { x: (1 - e) ** 2 * a.x + 2 * (1 - e) * e * mx + e ** 2 * b.x, y: (1 - e) ** 2 * a.y + 2 * (1 - e) * e * my + e ** 2 * b.y };
    };
    const glide = p.glide ?? 0.45;
    let plan = null;
    for (let f = 0; f < total; f++) {
      // Glide to the picture's middle, then carry it so its upper left corner lands on the goal's.
      if (f === fr(p.move[0] - glide)) {
        const r = await rect('.draw-frame');
        plan = { kind: 'glide', a: mouse, b: { x: r.x + r.w / 2, y: r.y + r.h / 2 }, f0: f, f1: fr(p.move[0]) };
      }
      if (f === fr(p.move[0])) {
        const r = await rect('.draw-frame');
        await page.mouse.down();
        plan = { kind: 'drag', a: mouse, b: { x: mouse.x + goal.x - r.x, y: mouse.y + goal.y - r.y }, f0: f, f1: fr(p.move[1]), up: true };
      }
      if (f === fr(p.size[0] - glide)) {
        const r = await rect('.draw-frame');
        plan = { kind: 'glide', a: mouse, b: { x: r.x + r.w - 1, y: r.y + r.h - 1 }, f0: f, f1: fr(p.size[0]) };
      }
      if (f === fr(p.size[0])) {
        const r = await rect('.draw-frame');
        await page.mouse.down();
        plan = { kind: 'drag', a: mouse, b: { x: mouse.x + goal.x + goal.w - (r.x + r.w), y: mouse.y + goal.y + goal.h - (r.y + r.h) }, f0: f, f1: fr(p.size[1]), up: true };
      }
      if (f === fr(p.done - glide)) {
        const r = await page.evaluate(() => {
          const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === 'Готово' && e.getBoundingClientRect().width > 0);
          const q = b?.getBoundingClientRect();
          return q ? { x: q.x + q.width / 2, y: q.y + q.height / 2 } : null;
        });
        if (r) plan = { kind: 'glide', a: mouse, b: r, f0: f, f1: fr(p.done), click: true };
      }
      if (plan && f > plan.f0 && f <= plan.f1) {
        const k = (f - plan.f0) / Math.max(1, plan.f1 - plan.f0);
        const e = easeInOut(k);
        mouse = plan.kind === 'drag' ? { x: plan.a.x + (plan.b.x - plan.a.x) * e, y: plan.a.y + (plan.b.y - plan.a.y) * e } : arc(plan.a, plan.b, k);
        await page.mouse.move(mouse.x, mouse.y);
        if (f === plan.f1) {
          if (plan.up) await page.mouse.up();
          if (plan.click) {
            await page.mouse.down();
            await page.mouse.up();
          }
          plan = null;
        }
      }
      await frame();
    }
  },

  /**
   * The home screen with the player's live Матия (HomeMatia), driven by the drawn cursor: it comes
   * in near her (`look: [from, to]`, she follows it with her eyes); `pull: [from, to, dx, dy, part]`
   * takes a part ('head' | 'arm') and draws it out by (dx, dy) CSS px, then lets go (it springs
   * back); `lift: [from, to, dx, dy]` takes her by the body and carries her up into the air, held
   * till the scene ends; at `guest` another Матия drops by - the player's (`others`, by name, from
   * the profile) or the one in a room file of the film (`guestFrom`).
   */
  async home(page, p, fr, total, frame) {
    const step = (n) => page.evaluate((k) => { for (let i = 0; i < k; i++) window.__live.step(1000 / 30); }, n);
    // «Что нового» as already read (a returning player's home), the guests known, then home.
    await page.evaluate(async (user, others, guestFrom) => {
      const a = window.__antiVoid;
      const m = await import('/tools/promo/live-mount.tsx');
      const { CHANGELOG, markChangelogSeen } = await import('/src/config/changelog.ts');
      markChangelogSeen(CHANGELOG[0].id);
      let all = [];
      if (others.length) {
        const profile = await (await fetch(`http://127.0.0.1:5195/local/players/${user}.json`)).json();
        all = Object.values(profile.matias ?? {}).filter((x) => x && others.includes(x.name));
        await m.preload(a.persistence.assets, [...JSON.stringify(all).matchAll(/[0-9a-f]{64}/g)].map((x) => x[0]));
      }
      if (guestFrom) all.push(await m.readMatiaFile(`/tools/promo/.local/rooms/${guestFrom}.subspace`, a.persistence.assets));
      window.__others = all;
      a.leaveGame();
      a.screen.set({ name: 'home' });
    }, p.user ?? 'faygooich', p.others ?? [], p.guestFrom ?? null);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 3500)));
    await step(60);
    // The Матия's controller, from the HomeMatia component's refs (React's own bookkeeping).
    const found = await page.evaluate(() => {
      const el = document.querySelector('.home-matia');
      const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
      for (let f = key ? el[key] : null; f; f = f.return) {
        for (let h = f.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next) {
          const v = h.memoizedState?.current;
          if (v && typeof v.spawnGuest === 'function') {
            window.__home = v;
            // The home screen reloads the list of Матии as it opens: hand the guests over as the component would.
            v.setOthers(window.__others ?? []);
            return true;
          }
        }
      }
      return false;
    });
    if (!found) throw new Error('home: no Матия controller');
    const vp = page.viewport();
    /** A point of a part of her (the game's own hit test over her stage): the top of the head, the outermost arm, the middle of the body. */
    const partPoint = (kind) =>
      page.evaluate((kind) => {
        const r = document.querySelector('.home-matia').getBoundingClientRect();
        const cx = r.x + r.width / 2;
        const want = kind === 'head' ? ['head', 'hat'] : kind === 'arm' ? ['leftArm', 'rightArm'] : ['torso'];
        const hits = [];
        for (let y = r.y - 60; y < r.y + r.height; y += 3)
          for (let x = r.x - 40; x < r.x + r.width + 40; x += 3) if (want.includes(window.__home.partAt(x, y))) hits.push({ x, y });
        if (!hits.length) return null;
        if (kind === 'arm') return hits.reduce((b, q) => (Math.abs(q.x - cx) > Math.abs(b.x - cx) ? q : b));
        const mid = { x: hits.reduce((s, q) => s + q.x, 0) / hits.length, y: hits.reduce((s, q) => s + q.y, 0) / hits.length };
        if (kind === 'head') {
          // A little above the head's middle: a pull far from it stretches the head (near it, it is a stroke).
          const top = Math.min(...hits.map((q) => q.y));
          return hits.reduce((b, q) => (Math.hypot(q.x - mid.x, q.y - (mid.y + top) / 2) < Math.hypot(b.x - mid.x, b.y - (mid.y + top) / 2) ? q : b));
        }
        return hits.reduce((b, q) => (Math.hypot(q.x - mid.x, q.y - mid.y) < Math.hypot(b.x - mid.x, b.y - mid.y) ? q : b));
      }, kind);
    let mouse = { x: vp.width * 0.98, y: vp.height * 0.72 };
    const arc = (a, b, k) => {
      const e = easeInOut(k);
      const mx = (a.x + b.x) / 2 - (b.y - a.y) * 0.2;
      const my = (a.y + b.y) / 2 + (b.x - a.x) * 0.2;
      return { x: (1 - e) ** 2 * a.x + 2 * (1 - e) * e * mx + e ** 2 * b.x, y: (1 - e) ** 2 * a.y + 2 * (1 - e) * e * my + e ** 2 * b.y };
    };
    const inside = (q) => ({ x: Math.min(vp.width - 2, Math.max(2, q.x)), y: Math.min(vp.height - 2, Math.max(2, q.y)) });
    const glide = p.glide ?? 0.45;
    const holds = [
      p.pull && { from: p.pull[0], to: p.pull[1], dx: p.pull[2], dy: p.pull[3], part: p.pull[4] ?? 'arm', release: true },
      p.lift && { from: p.lift[0], to: p.lift[1], dx: p.lift[2], dy: p.lift[3], part: 'torso', release: false },
    ].filter(Boolean);
    let plan = null;
    for (let f = 0; f < total; f++) {
      if (p.look && f === fr(p.look[0])) {
        const at = await partPoint('head');
        if (at) plan = { kind: 'arc', a: mouse, b: { x: at.x + 80, y: at.y - 40 }, f0: f, f1: fr(p.look[1]) };
      }
      for (const h of holds) {
        if (f === fr(h.from - glide)) {
          const at = await partPoint(h.part);
          if (at) plan = { kind: 'arc', a: mouse, b: at, f0: f, f1: fr(h.from) };
        }
        if (f === fr(h.from)) {
          // She sways: take hold where the part is now, not where it was when the hand set off.
          const at = await partPoint(h.part);
          log(`home: ${h.part}`, JSON.stringify(at));
          if (at) {
            mouse = at;
            await page.mouse.move(at.x, at.y);
          }
          await page.mouse.down();
          plan = { kind: 'hold', a: mouse, b: { x: mouse.x + h.dx, y: mouse.y + h.dy }, f0: f, f1: fr(h.to), up: h.release };
        }
      }
      if (p.guest !== undefined && f === fr(p.guest)) await page.evaluate(() => window.__home.spawnGuest());
      if (plan && f > plan.f0 && f <= plan.f1) {
        const k = (f - plan.f0) / Math.max(1, plan.f1 - plan.f0);
        const e = easeInOut(k);
        mouse = inside(plan.kind === 'hold' ? { x: plan.a.x + (plan.b.x - plan.a.x) * e, y: plan.a.y + (plan.b.y - plan.a.y) * e } : arc(plan.a, plan.b, k));
        await page.mouse.move(mouse.x, mouse.y);
        if (f === plan.f1) {
          if (plan.up) await page.mouse.up();
          plan = null;
        }
      } else if (!plan && holds.some((h) => !h.release && f > fr(h.to))) {
        // Held up in the air: the hand sways a little, as a hand does.
        const k = (f - fr(p.lift[1])) / 30;
        await page.mouse.move(mouse.x + Math.sin(k * 2.4) * 4, mouse.y + Math.sin(k * 3.1) * 3);
      }
      await frame();
    }
  },

  /** Keys held over spans of the scene, `hold: [code, from, to][]` (e.g. Tab for the player list), and `chat: [at, text][]` said. */
  async keys(page, p, fr, total, frame) {
    // Chat lines said before the scene are already there on its first frame.
    for (const [t, text] of p.chat ?? []) {
      if (fr(t) > 0) continue;
      await page.evaluate((x) => window.__antiVoid.game.sendChat(x), text);
      await page.evaluate(() => { for (let i = 0; i < 20; i++) window.__live.step(1000 / 30); });
    }
    for (let f = 0; f < total; f++) {
      for (const [t, text] of p.chat ?? []) if (fr(t) > 0 && f === fr(t)) await page.evaluate((x) => window.__antiVoid.game.sendChat(x), text);
      for (const [code, from, to] of p.hold) {
        if (f === Math.max(0, fr(from))) await page.keyboard.down(code);
        if (f === fr(to)) await page.keyboard.up(code);
      }
      await frame();
    }
  },

  /** The room guestbook window with entries of the site's home guestbook, one more at each moment of `show`. */
  async guestbook(page, p, fr, total, frame) {
    const gb = JSON.parse(readFileSync(join(LOCAL, 'guestbook.json'), 'utf8'));
    const entries = p.entries.map(([u, t]) => {
      const e = gb.find((x) => x.username === u && x.text.startsWith(t));
      if (!e) throw new Error(`no guestbook entry of @${u} starting «${t}»`);
      return e;
    });
    await page.evaluate(
      async (entries, title) => {
        const m = await import('/tools/promo/live-mount.tsx');
        window.__book = await m.mountGuestbook(window.__antiVoid.persistence.assets, title, entries);
      },
      entries,
      p.title,
    );
    // Avatars and frames come in through the looks request: let them land before the clock moves on.
    await page.evaluate((n) => window.__book.show(n), entries.length);
    await page.evaluate(() => new Promise((r) => setTimeout(r, 3000)));
    await page.evaluate(() => window.__book.show(0));
    await page.evaluate(() => new Promise((r) => setTimeout(r, 500)));
    for (let f = 0; f < total; f++) {
      for (let k = 0; k < p.show.length; k++) if (f === fr(p.show[k]) + 2) await page.evaluate((n) => window.__book.show(n), k + 1);
      await frame();
    }
  },
};
