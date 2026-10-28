// "Сменить спрайт" never blinks to the blank placeholder: an object switches between two pictures
// by its rules (click → B, E → A) a few times, and every frame of the switch is checked for the
// placeholder texture.
// Uses the Pages edition (no account): npx vite --mode pages --port 5190
//   BASE=http://localhost:5190/ node e2e/sprite-swap.mjs          HEADED=1 to watch
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5190/';
const OUT = process.env.OUT ?? 'e2e/out/sprite-swap';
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
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

await page.goto(`${BASE}?e2e=1`).catch(() => page.goto(`${BASE}?e2e=1`));
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 60000 });
await page.evaluate(async () => {
  const a = window.__antiVoid;
  a.createMatia({ kind: 'home' });
  await new Promise((res) => setTimeout(res, 400));
  await a.finishMatia({ ...a.screen.get().character, name: 'Тест' }, { kind: 'home' });
  await a.createSubspace('Спрайты', `swap${Math.random().toString(36).slice(2, 8)}`, null);
});
await page.waitForFunction(() => window.__antiVoid.screen.get().name === 'game' && window.__antiVoid.game, { timeout: 30000 });
await sleep(1500);
log('in the room');

const id = await page.evaluate(async () => {
  const store = window.__antiVoid.persistence.assets;
  const make = async (color, text, name) => {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 1024;
    const g = c.getContext('2d');
    g.fillStyle = color;
    g.fillRect(0, 0, 1024, 1024);
    g.fillStyle = '#fff';
    g.font = 'bold 400px sans-serif';
    g.fillText(text, 280, 660);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    return (await store.importFile(new File([blob], name, { type: 'image/png' }), name, 'image')).id;
  };
  const a = await make('#2d6cdf', 'A', 'a.png');
  const b = await make('#c0392b', 'B', 'b.png');
  const m = await import('/src/model/subspace.ts');
  const client = window.__antiVoid.screen.get().session.client;
  const obj = m.createSpatialObject('меняла', 1, -1);
  obj.sprite = { ...obj.sprite, assetId: a, frameWidth: 1024, frameHeight: 1024, frameCount: 1 };
  obj.size = { w: 1.6, h: 1.6 };
  const toB = { ...m.createRule(), trigger: { type: 'click' }, conditions: [], actions: [{ type: 'setSprite', assetId: b, frameCount: 1 }], cooldown: 0 };
  const toA = { ...m.createRule(), trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'setSprite', assetId: a, frameCount: 1 }], cooldown: 0 };
  obj.rules = [toB, toA];
  client.createObject(obj);
  window.__swapIds = { a, b };
  return obj.id;
});
await sleep(2500);

// Every frame: is the object showing the placeholder (a canvas texture) or a real picture?
await page.evaluate((id) => {
  window.__frames = [];
  const tick = () => {
    const view = window.__antiVoid.game?.objects.views.get(id);
    const map = view?.mesh.material.map;
    if (map) window.__frames.push(map.isCanvasTexture ? 'P' : 'I');
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}, id);

let failures = 0;
const client = (fn, ...args) => page.evaluate(fn, ...args);
for (let i = 0; i < 4; i++) {
  for (const trigger of ['click', 'interact']) {
    await client((id, t) => window.__antiVoid.screen.get().session.client.interact(id, t), id, trigger);
    await page.screenshot({ path: `${OUT}/${i}-${trigger}.png` });
    await sleep(1200);
    const frames = await client(() => window.__frames.splice(0).join(''));
    const shown = await client((id) => window.__antiVoid.screen.get().session.client.state.subspace.objects.find((o) => o.id === id).sprite.assetId, id);
    const want = await client((t) => (t === 'click' ? window.__swapIds.b : window.__swapIds.a), trigger);
    const onScreen = await client((id) => window.__antiVoid.game.objects.views.get(id).textureKey.split('|')[0], id);
    const blinks = (frames.match(/P/g) ?? []).length;
    const ok = blinks === 0 && shown === want && onScreen === want;
    if (!ok) failures++;
    log(ok ? '  ✓' : '  ✗', `${i} ${trigger}: placeholder frames ${blinks}/${frames.length}, sprite ${shown === want ? 'switched' : 'NOT switched'}, ${onScreen === want ? 'new picture on screen' : 'OLD picture on screen'}`);
  }
}
if (errors.length) log('page errors:', errors);
await browser.close();
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);
