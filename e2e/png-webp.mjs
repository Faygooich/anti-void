// A new PNG is stored as a WebP: a flat picture with the very same pixels, any picture with the very same transparency.
//   node e2e/png-webp.mjs some.png [more.png]     BASE=http://localhost:5173/   HEADED=1 to watch
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const files = process.argv.slice(2);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
let failures = 0;
const check = (c, w) => (c ? log('  ✓', w) : (failures++, log('  ✗', w)));

const browser = await puppeteer.launch({
  browser: 'firefox',
  executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
  headless: process.env.HEADED !== '1',
  protocol: 'webDriverBiDi',
  args: ['-remote-allow-system-access'],
  timeout: 400000,
  protocolTimeout: 400000,
});
try {
  const page = await browser.newPage();
  const user = `pw_${Math.random().toString(36).slice(2, 7)}`;
  const reg = await fetch(`${BASE}api/auth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consent: 1, username: user, password: 'secret-pass-123' }) });
  const session = await reg.json();
  check(reg.ok, `registered @${user}`);
  await page.goto(`${BASE}?e2e=1`);
  await page.evaluate((s) => localStorage.setItem('anti-void.session', JSON.stringify(s)), session);
  await page.goto(`${BASE}?e2e=1`);
  await page.waitForFunction(() => window.__antiVoid?.serverUrl.get() && !['boot', 'connecting'].includes(window.__antiVoid.screen.get().name), { timeout: 120000 });

  for (const f of files) {
    const bytes = [...readFileSync(f)];
    const r = await page.evaluate(async (bytes) => {
      const png = new Blob([new Uint8Array(bytes)], { type: 'image/png' });
      const started = performance.now();
      const meta = await window.__antiVoid.persistence.assets.importFile(png, 'test.png', 'image');
      const ms = Math.round(performance.now() - started);
      const blob = await window.__antiVoid.persistence.assets.getBlob(meta.id);
      const read = async (b) => {
        const bmp = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        return { w: bmp.width, h: bmp.height, d: g.getImageData(0, 0, bmp.width, bmp.height).data };
      };
      const [a, b] = await Promise.all([read(png), read(blob)]);
      const colours = new Set();
      for (let i = 0; i < a.d.length && colours.size <= 256; i += 4) colours.add((a.d[i] << 24) | (a.d[i + 1] << 16) | (a.d[i + 2] << 8) | a.d[i + 3]);
      const flat = colours.size <= 256;
      let diff = a.w !== b.w || a.h !== b.h ? -1 : 0;
      if (!diff) for (let i = flat ? 0 : 3; i < a.d.length; i += flat ? 1 : 4) if (a.d[i] !== b.d[i]) diff++;
      return { mime: meta.mime, type: blob.type, before: png.size, after: blob.size, w: a.w, h: a.h, flat, diff, ms };
    }, bytes);
    log(JSON.stringify(r));
    check(r.diff === 0, `${f.slice(-16)}: ${r.flat ? 'every pixel' : 'the transparency'} is the same`);
    check(r.after <= r.before, `${f.slice(-16)}: not bigger`);
  }
} finally {
  await browser.close();
}
log(failures ? `FAILED: ${failures}` : 'all passed');
process.exit(failures ? 1 : 0);
