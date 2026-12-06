// «Сесть или лечь здесь» seats every Матия the same, whatever its drawing: the underside of the
// thighs rests on the seat. A stool 1 m tall whose seat board's top is at 0.5 m; each Матия sits
// at a point (Y 0.5), then on the object itself (no point: halfway up its picture = 0.5 too).
// "old" shots replay the old drop (half a leg) for comparison.
//   npx vite --mode pages --host 127.0.0.1 --port 5231
//   BASE=http://127.0.0.1:5231/ MATIAS="a.subspace;b.subspace" node e2e/seat-matias.mjs   HEADED=1 to watch
import { mkdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5231/';
const OUT = 'e2e/out/seat-matias';
const FILES = (process.env.MATIAS ?? '').split(';').filter(Boolean);
mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error('FAIL', msg);
  process.exitCode = 1;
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
const page = await browser.newPage();
await page.setViewport({ width: 900, height: 820 });
page.setDefaultNavigationTimeout(240000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 240000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Табурет', `seat${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 60000 });
await sleep(1500);
log('in the room');

// The stool: 1 x 1 m, its seat board's top exactly halfway up (a red line along it).
await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8a5a2b';
  g.fillRect(20, 128, 216, 22);
  g.fillRect(40, 150, 26, 106);
  g.fillRect(190, 150, 26, 106);
  g.fillStyle = '#e02020';
  g.fillRect(0, 127, 256, 2);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const asset = (await window.__antiVoid.persistence.assets.importFile(new File([blob], 'stool.png', { type: 'image/png' }), 'stool.png', 'image')).id;
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const stool = m.createSpatialObject('Табурет', 0, 1);
  stool.id = 'o_stool';
  stool.sprite = { ...stool.sprite, assetId: asset, frameWidth: 256, frameHeight: 256, frameCount: 1 };
  stool.size = { w: 1, h: 1 };
  stool.anchor = { x: 0.5, y: 0 };
  stool.position = { x: 0, y: 0, z: 1 };
  stool.collision = { ...stool.collision, enabled: false };
  client.createObject(stool);
  await new Promise((r) => setTimeout(r, 900));
});

const setRule = (atPoint) =>
  page.evaluate(async (atPoint) => {
    const client = window.__antiVoid.screen.get().session.client;
    const stool = client.state.subspace.objects.find((o) => o.id === 'o_stool');
    const sit = { type: 'sitOn', pose: 'sit', facing: 1, atPoint, relative: true, x: 0, y: 0.5, z: 0, layer: 'over' };
    client.updateObject({ ...stool, rules: [{ id: 'sit', name: 'Сесть', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [sit], cooldown: 1 }] });
    await new Promise((r) => setTimeout(r, 500));
  }, atPoint);

// The old sit: the figure dropped by half a leg, whatever the drawing.
const setOld = (old) =>
  page.evaluate(async (old) => {
    const { GAME_EMOTES } = await import('/src/game/character/emoteTable.ts');
    const avatar = window.__antiVoid.game.avatar;
    if (!old) return avatar.setEmoteTable(GAME_EMOTES);
    const now = GAME_EMOTES.sitDown;
    const sitDown = {
      ...now,
      apply(p, e) {
        now.apply(p, e);
        const r = e.rig;
        const s = r.scale ?? 1;
        const thighs = Math.min(...[r.legL, r.legR].map((l) => l.y - (l.width ?? 0.3 * (l.end ?? l.length)) / 2));
        const hips = ((r.hipY ?? r.legL.length) + thighs) * s;
        const drop = Math.max(0, hips - (e.seat !== undefined ? 0 : 0.45 * r.legL.length * s));
        const down = Math.min(1, Math.max(0, (e.t - 0.12) / 0.48));
        p.figureY += (drop - 0.48 * r.legL.length * s) * down * e.k;
      },
    };
    avatar.setEmoteTable({ ...GAME_EMOTES, sitDown });
  }, old);

const sitAndShoot = async (name) => {
  await page.evaluate(() => {
    const g = window.__antiVoid.game;
    g.player.teleportFree(0, 1.8);
    document.activeElement instanceof HTMLElement && document.activeElement.blur();
  });
  await sleep(600);
  await page.keyboard.down('KeyE');
  await sleep(100);
  await page.keyboard.up('KeyE');
  await sleep(2200);
  const seat = await page.evaluate(() => window.__antiVoid.game.player.seat);
  if (Math.abs((seat?.y ?? -1) - 0.5) > 0.01) fail(`${name}: seat ${JSON.stringify(seat)}`);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  log('shot', name, JSON.stringify(seat));
  await page.keyboard.down('KeyS');
  await sleep(500);
  await page.keyboard.up('KeyS');
  await sleep(600);
};

const matias = [{ name: 'test', file: null }, ...FILES.map((f) => ({ name: basename(f).replace(/\.subspace$/, '').replace(/[^\p{L}\d]+/gu, ''), file: f }))];
for (const m of matias) {
  if (m.file) {
    const b64 = readFileSync(m.file).toString('base64');
    await page.evaluate(async (b64) => {
      const { readSubspace } = await import('/src/fileformat/readSubspace.ts');
      const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const r = await readSubspace(new Blob([bytes]), window.__antiVoid.persistence.assets);
      window.__antiVoid.game.avatar.setCharacter(r.character);
      await new Promise((res) => setTimeout(res, 1500));
    }, b64);
  }
  await setRule(true);
  await setOld(true);
  await sitAndShoot(`${m.name}-old`);
  await setOld(false);
  await sitAndShoot(`${m.name}-point`);
  await setRule(false);
  await sitAndShoot(`${m.name}-object`);
}

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
log(process.exitCode ? 'FAILED' : 'OK');
await browser.close();
