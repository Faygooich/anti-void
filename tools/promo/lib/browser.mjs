/* global process, console, window */
// Firefox through puppeteer-core, as the project's e2e tests use it. Headed: headless Firefox is
// broken here, and a launch can take up to two minutes. Only our own Firefox is ever closed.
import puppeteer from 'puppeteer-core';

export async function launch({ width = 700, height = 1100 } = {}) {
  const browser = await puppeteer.launch({
    browser: 'firefox',
    executablePath: process.env.BROWSER_PATH ?? 'C:/Program Files/Mozilla Firefox/firefox.exe',
    headless: false,
    protocol: 'webDriverBiDi',
    timeout: 180000,
    protocolTimeout: 0,
    args: [`--width=${width}`, `--height=${height}`],
  });
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
  return { browser, page };
}

/** Runs `expr` (an async expression over window.promo) on the renderer page and closes Firefox. */
export async function onRenderer(base, expr) {
  const { browser, page } = await launch();
  try {
    await page.goto(base, { timeout: 180000 });
    await page.waitForFunction(() => !!window.promo, { timeout: 120000 });
    return await page.evaluate(`(async () => ${expr})()`);
  } finally {
    await browser.close().catch(() => {});
  }
}
