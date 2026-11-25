// Who eats the frame on the event home screen: every requestAnimationFrame callback timed, grouped
// by where it was scheduled from (the first app frame of its stack). Headed Firefox, Pages Vite:
//   BASE=http://127.0.0.1:5197/ ISO=2026-12-31T12:00 node e2e/ny-raf-probe.mjs
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const ISO = process.env.ISO ?? '2026-12-31T12:00';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: false, protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });
await page.evaluateOnNewDocument(() => {
  const raw = window.requestAnimationFrame.bind(window);
  const stats = (window.__rafStats = new Map());
  window.__rafOn = false;
  window.requestAnimationFrame = (cb) => {
    const where = (new Error().stack ?? '').split('\n').slice(1).find((l) => l.includes('/src/') && !l.includes('node_modules')) ?? 'other';
    const key = where.replace(/^.*\/src\//, '').replace(/\?[^:]*/, '').slice(0, 90);
    return raw((t) => {
      const t0 = performance.now();
      try {
        cb(t);
      } finally {
        if (window.__rafOn) {
          const s = stats.get(key) ?? { n: 0, ms: 0 };
          s.n++;
          s.ms += performance.now() - t0;
          stats.set(key, s);
        }
      }
    });
  };
});
await page.goto(`${BASE}?e2e=1&seasonAt=${ISO}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
await sleep(4000);
const out = await page.evaluate(async () => {
  window.__rafStats.clear();
  let frames = 0;
  const t0 = performance.now();
  window.__rafOn = true;
  await new Promise((res) => {
    const tick = () => (++frames, performance.now() - t0 < 6000 ? requestAnimationFrame(tick) : res());
    requestAnimationFrame(tick);
  });
  window.__rafOn = false;
  const secs = (performance.now() - t0) / 1000;
  return { fps: frames / secs, rows: [...window.__rafStats].map(([k, s]) => [k, +(s.ms / frames).toFixed(2), s.n]).sort((a, b) => b[1] - a[1]).slice(0, 15) };
});
console.log(ISO, 'fps', out.fps.toFixed(1));
for (const [k, ms, n] of out.rows) console.log(String(ms).padStart(7), 'ms/frame', String(n).padStart(5), k);
await browser.close();
