// The home garland's cost in frames, in a real (headed) Firefox: the home screen on 12.12 (no
// garland), 13.12 (hung, off), 31.12 (lit), each measured by the time between animation frames
// (mean, and the share of frames over 20 ms). Then, lit, with parts of it taken away one at a time,
// to see which costs. Pages edition on a local Vite:
//   BASE=http://127.0.0.1:5197/ node e2e/ny-garland-fps.mjs
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://127.0.0.1:5197/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: false, protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'], timeout: 400000, protocolTimeout: 400000 });
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900 });

/** Frame times over `ms`: mean, p95, and the share of frames longer than 20 ms. */
const frames = (ms = 6000) =>
  page.evaluate(
    (ms) =>
      new Promise((res) => {
        const d = [];
        let last = performance.now();
        const t0 = last;
        const tick = (now) => {
          d.push(now - last);
          last = now;
          if (now - t0 < ms) requestAnimationFrame(tick);
          else {
            d.sort((a, b) => a - b);
            const mean = d.reduce((a, b) => a + b, 0) / d.length;
            res({ fps: +(1000 / mean).toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1), slow: +((d.filter((x) => x > 20).length / d.length) * 100).toFixed(1) });
          }
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );

const at = async (iso) => {
  await page.goto(`${BASE}?e2e=1&seasonAt=${iso}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'home', { timeout: 120000 });
  await sleep(4000);
};
const css = (text) =>
  page.evaluate((text) => {
    let s = document.getElementById('fps-probe');
    if (!s) {
      s = document.createElement('style');
      s.id = 'fps-probe';
      document.head.append(s);
    }
    s.textContent = text;
  }, text);

const only = process.env.ONLY;
for (const [iso, name] of [
  ['2026-12-12T12:00', '12.12 no garland'],
  ['2026-12-13T12:00', '13.12 off'],
  ['2026-12-31T12:00', '31.12 lit'],
]) {
  if (only && !name.startsWith(only)) continue;
  await at(iso);
  log(name, JSON.stringify(await frames()));
  if (!name.includes('lit') && !name.includes('off')) continue;
  for (const [what, rule] of [
    ['no blend modes', '.ny-garland * { mix-blend-mode: normal !important; }'],
    ['no light canvases', '.ny-light-under, .ny-light-over { display: none !important; }'],
    ['no shades', '.ny-off { display: none !important; }'],
    ['no garland', '.ny-garland { display: none !important; }'],
    ...(name.includes('lit')
      ? [
          ['no snowfall', '.season-snow { display: none !important; }'],
          ['no home gifts', '.home-gifts { display: none !important; }'],
          ['no frost', '.season-frost { display: none !important; }'],
          ['no snow caps', '*::after { display: none !important; }'],
          ['no home Матия', '.home-matia, .home-matia canvas, canvas.home-matia-canvas { display: none !important; }'],
          ['no canvases at all', 'canvas { display: none !important; }'],
        ]
      : []),
  ]) {
    await css(rule);
    await sleep(800);
    log(`  ${name} / ${what}`, JSON.stringify(await frames()));
  }
  await css('');
}
await browser.close();
