import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ browser: 'firefox', executablePath: 'C:/Program Files/Mozilla Firefox/firefox.exe', headless: true, protocol: 'webDriverBiDi', args: ['-remote-allow-system-access'] });
const page = await browser.newPage();
page.on('console', (m) => console.log('console', m.type(), m.text()));
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:8090/', { waitUntil: 'load' });
const r = await page.evaluate(async () => {
  const t0 = performance.now();
  const ok = await new Promise((res) => { const q = indexedDB.open('probe', 1); q.onsuccess = () => res('ok'); q.onerror = () => res('err ' + q.error); q.onblocked = () => res('blocked'); setTimeout(() => res('timeout'), 5000); });
  return { ok, ms: performance.now() - t0, secure: isSecureContext, subtle: !!crypto.subtle };
});
console.log(r);
await new Promise((r) => setTimeout(r, 6000));
console.log(await page.evaluate(() => document.body.innerText.slice(0, 200)));
await browser.close();
