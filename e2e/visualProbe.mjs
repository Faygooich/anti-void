// Visual probe for things a DOM check can't see: posters fading with their wall, the low
// camera, GIF frames advancing. Logs in as an existing account (USER) and enters ROOM.
//   USER=... ROOM=@... node e2e/visualProbe.mjs
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:8090/';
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
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`${BASE}?e2e=1&join=${encodeURIComponent(process.env.ROOM)}`);
await page.waitForFunction(() => window.__antiVoid?.screen.get().name === 'auth', { timeout: 30000 });
await page.evaluate((u) => window.__antiVoid.authenticate('login', u, 'secret-pass'), process.env.USER);
await page.waitForFunction(() => window.__antiVoid?.game, { timeout: 30000 });
await sleep(2500);

const probe = await page.evaluate(async () => {
  const game = window.__antiVoid.game;
  const poster = game.session.client.state.subspace.objects.find((o) => o.kind === 'wall');
  const normals = { north: [0, 1], south: [0, -1], east: [-1, 0], west: [1, 0] };
  const [nx, nz] = normals[poster.wallId];
  // Put the camera behind the poster's wall (the wall is then between camera and Матия).
  const cam = game.cameraCtl;
  cam.yaw.snap(Math.atan2(-nx, -nz));
  cam.yaw.target = Math.atan2(-nx, -nz);
  cam.yawVelocity = 0;
  cam.pitch.snap(0.25);
  cam.pitch.target = 0.25;
  await new Promise((r) => setTimeout(r, 1500));
  const wallOpacity = game.roomView.surfaces.get(poster.wallId).mesh.material.opacity;
  const view = [...game.objects.views.values()].find((v) => v.id === poster.id);
  const posterOpacity = view.mesh.material.opacity;
  const uv1 = [...view.mesh.geometry.attributes.uv.array].join(',');
  await new Promise((r) => setTimeout(r, 230));
  const uv2 = [...view.mesh.geometry.attributes.uv.array].join(',');
  return { wall: poster.wallId, wallOpacity, posterOpacity, gifFramesChange: uv1 !== uv2, anim: !!view.texture?.anim };
});
console.log('probe', JSON.stringify(probe));
await page.screenshot({ path: 'e2e/out/probe-wall-fade.png' });

// Lowest camera: nearly level.
await page.evaluate(() => {
  const cam = window.__antiVoid.game.cameraCtl;
  for (let i = 0; i < 200; i++) cam.drag(0, -40, 0.016);
});
await sleep(1500);
const pitch = await page.evaluate(() => window.__antiVoid.game.cameraCtl.pitch.value);
console.log('lowest pitch', pitch.toFixed(3), 'camera y', await page.evaluate(() => window.__antiVoid.game.engine.camera.position.y.toFixed(2)));
await page.screenshot({ path: 'e2e/out/probe-low-camera.png' });
await browser.close();
