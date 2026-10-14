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
const VIEW = { guestbook: 600, editor: 720 };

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
    await browser.close().catch(() => {});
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
