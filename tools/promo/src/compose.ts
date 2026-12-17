import { asset, blot, burst, clamp, cut, easeInOut, easeOut, FPS, H, INK, INK_SOFT, HEADING, BODY, lerp, loadFonts, outline, PAPER, pill, pixelate, pop, written, W, type Ctx } from './draw';
import type { Film, Overlay, Scene } from './film';
import { INK_COVER, INK_REVEAL, PIXEL_COVER, PIXEL_REVEAL, stickerTimes, type Plan, type PlannedScene } from './plan';

/**
 * The edit: every frame of the video drawn on one 1080×1920 canvas from the rendered 3D and live
 * frames (.local/films/<film>/frames/<scene id>/) and the hand-drawn layer, as a pure function of
 * the frame number.
 */

const frameCache = new Map<string, ImageBitmap>();
async function sceneFrame(film: string, id: string, n: number): Promise<ImageBitmap | null> {
  const url = `/local/films/${film}/frames/${id}/${String(n).padStart(5, '0')}.png`;
  const hit = frameCache.get(url);
  if (hit) return hit;
  const res = await fetch(url);
  if (!res.ok) return null;
  const bmp = await createImageBitmap(await res.blob());
  frameCache.set(url, bmp);
  if (frameCache.size > 24) {
    const first = frameCache.keys().next().value!;
    frameCache.get(first)?.close();
    frameCache.delete(first);
  }
  return bmp;
}

async function drawFrame(c: Ctx, film: string, p: PlannedScene, f: number, scale = 1, focus?: { x: number; y: number; k: number }): Promise<void> {
  const n = Math.min(p.f1 - p.f0 - 1, Math.max(0, f - p.f0));
  const img = await sceneFrame(film, p.id, n);
  if (!img) {
    // A missing frame shows up loudly instead of passing unnoticed.
    c.fillStyle = '#ff00ff';
    c.fillRect(0, 0, W, H);
    return;
  }
  c.save();
  if (focus) {
    // The point (x, y) of the frame drawn at lerp(it, the middle, k), the picture scaled around it.
    c.translate(lerp(focus.x, W / 2, focus.k), lerp(focus.y, H / 2, focus.k));
    c.scale(scale, scale);
    c.drawImage(img, -focus.x, -focus.y, W, H);
  } else {
    c.translate(W / 2, H / 2);
    c.scale(scale, scale);
    c.drawImage(img, -W / 2, -H / 2, W, H);
  }
  c.restore();
}

const pictures = new Map<string, ImageBitmap[]>();
async function pics(ids: readonly string[]): Promise<ImageBitmap[]> {
  const key = ids.join();
  const hit = pictures.get(key);
  if (hit) return hit;
  const got = await Promise.all(ids.map(asset));
  pictures.set(key, got);
  return got;
}

const sec = (f: number) => f / FPS;

/** A sine in and out: the softest start and stop, for camera moves over a picture. */
const easeSine = (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(k));

/**
 * The 2D camera over a scene's frames at t: keyframes [seconds, x, y, scale] - the point (x, y) of
 * the 1080×1920 frame shown in the middle at that scale - eased from one to the next. The point is
 * held where the picture still covers the whole frame (no edges ever show).
 */
function viewAt(keys: readonly (readonly [number, number, number, number])[], t: number): { x: number; y: number; s: number } {
  let i = 0;
  while (i < keys.length - 1 && t >= keys[i + 1]![0]) i++;
  const a = keys[i]!;
  const b = keys[Math.min(i + 1, keys.length - 1)]!;
  const k = b === a ? 0 : easeSine((t - a[0]) / Math.max(1e-3, b[0] - a[0]));
  const s = Math.max(1, t <= a[0] && i === 0 ? a[3] : lerp(a[3], b[3], k));
  const raw = t <= a[0] && i === 0 ? a : [0, lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
  const hx = W / (2 * s);
  const hy = H / (2 * s);
  return { x: clamp(raw[1]!, hx, W - hx), y: clamp(raw[2]!, hy, H - hy), s };
}

/** The room's «Название @id» in a small paper pill at the bottom, slid in and out. */
function roomTag(c: Ctx, name: string, f: number, start: number, end: number): void {
  const s = Math.min(easeOut((f - start - 8) / 10), easeOut((end - f - 4) / 6));
  if (s <= 0) return;
  pill(c, name, W / 2, H - 170 + (1 - s) * 60, 34, f, { scale: lerp(0.8, 1, s) });
}

function overlay(c: Ctx, o: Overlay, f: number, s: Scene): void {
  const t = sec(f);
  switch (o.type) {
    case 'write':
      written(c, o.text, o.x ?? W / 2, o.y, o.size ?? 110, ((t - o.at) * FPS) / 16, { font: o.body ? BODY : HEADING, color: o.color });
      break;
    case 'pill':
      if (o.until !== undefined && t >= o.until) return;
      pill(c, o.text, W / 2, o.y, o.size ?? 44, f, { ink: o.ink, scale: pop(((t - o.at) * FPS) / 10), seed: `${o.text}${o.at}` });
      break;
    case 'card':
      outline(c, o.x, o.y, o.w, o.h, o.radius ?? 44, `card${o.x}${o.y}`, f, { draw: o.at < s.from ? 1 : easeInOut(((t - o.at) * FPS) / 20) });
      break;
    case 'crosshair': {
      if (t < o.at || (o.until !== undefined && t >= o.until)) return;
      // As .crosshair in layout.css (a white dot with a thin dark ring), at the video's scale; a click presses it in.
      const press = Math.max(0, ...(o.clicks ?? []).map((k) => 1 - Math.abs(t - k) / 0.12));
      const r = 9 * (1 - 0.35 * press);
      c.beginPath();
      c.arc(W / 2, H / 2, r + 3, 0, Math.PI * 2);
      c.fillStyle = 'rgba(40, 36, 32, 0.45)';
      c.fill();
      c.beginPath();
      c.arc(W / 2, H / 2, r, 0, Math.PI * 2);
      c.fillStyle = 'rgba(255, 255, 255, 0.9)';
      c.fill();
      break;
    }
  }
}

/** Where the parts of an assembling Матия land, for the pen bursts (the stage camera's framing). */
const PART_Y = [1400, 1200, 1160, 900, 700];

async function content(c: Ctx, f: number, film: Film, plan: Plan, p: PlannedScene): Promise<void> {
  const s = film.scenes[p.index]!;
  const t = sec(f);
  if (p.render !== '2d') {
    if (s.view?.length) {
      const v = viewAt(s.view, t);
      await drawFrame(c, film.name, p, f, v.s, { x: v.x, y: v.y, k: 1 });
    } else await drawFrame(c, film.name, p, f, s.punch ? 1 + 0.07 * Math.exp(-(f - p.f0) / 2.5) : 1);
  }
  if (s.kind === 'assemble') s.parts.forEach((pt, i) => burst(c, W / 2, PART_Y[i] ?? 800, ((t - pt) * FPS) / 9, `b${i}`));
  if (s.kind === 'temper') {
    const k = s.tempers.reduce((best, [, , from], i) => (t >= from - 0.02 ? i : best), 0);
    const [, name, from] = s.tempers[k]!;
    pill(c, `Темперамент: ${name}`, W / 2, 1720, 44, f, { ink: true, scale: pop(((t - from) * FPS) / 9), seed: `t${k}` });
  }
  if (s.kind === 'drawing') {
    const [img] = await pics([s.image]);
    drawing(c, img!, f, p);
    if (s.title) written(c, s.title, W / 2, 380, 110, (f - p.f0 - 2) / 12);
    if (s.credit) pill(c, s.credit, W / 2, 1720, 36, f, { scale: pop((f - p.f0 - 30) / 10) });
  }
  if (s.kind === 'stickers') await stickers(c, f, s);
  for (const o of s.overlay ?? []) overlay(c, o, f, s);
  if (s.tag) roomTag(c, s.tag, f, p.f0, Math.round((s.tagUntil ?? s.to) * FPS));
  void plan;
}

/** A drawing comes out from under the brush, in sweeps like a hand colouring in. */
function drawing(c: Ctx, img: ImageBitmap, f: number, p: PlannedScene): void {
  const x = 140;
  const y = 560;
  const w = W - 280;
  const h = w;
  outline(c, x, y, w, h, 36, 'canvas', f, { fill: '#ffffff' });
  const t = clamp((f - p.f0 - 4) / (p.f1 - p.f0 - 14));
  const rows = 7;
  const shown = t * rows;
  c.save();
  c.beginPath();
  for (let r = 0; r < rows; r++) {
    const k = clamp(shown - r);
    if (k <= 0) break;
    const ry = y + (r / rows) * h;
    const rw = w * k;
    c.rect(r % 2 === 0 ? x : x + w - rw, ry - 8, rw, h / rows + 16);
  }
  c.clip();
  const kk = Math.min((w - 60) / img.width, (h - 60) / img.height);
  c.drawImage(img, x + (w - img.width * kk) / 2, y + (h - img.height * kk) / 2, img.width * kk, img.height * kk);
  c.restore();
  if (t > 0 && t < 1) {
    const r = Math.floor(shown);
    const k = shown - r;
    blot(c, r % 2 === 0 ? x + w * k : x + w * (1 - k), y + ((r + 0.5) / rows) * h, 16, 2);
  }
}

/** A profile card, stickers slapping onto it quicker and quicker. */
async function stickers(c: Ctx, f: number, s: Extract<Scene, { kind: 'stickers' }>): Promise<void> {
  outline(c, 110, 300, W - 220, 1400, 40, 'profile', f);
  if (s.avatar) {
    const [av] = await pics([s.avatar]);
    const ah = 300;
    c.drawImage(av!, W / 2 - ((av!.width / av!.height) * ah) / 2, 360, (av!.width / av!.height) * ah, ah);
  }
  c.fillStyle = INK;
  c.font = `92px ${HEADING}`;
  c.textAlign = 'center';
  c.fillText(s.name, W / 2, 760);
  c.fillStyle = INK_SOFT;
  c.font = `34px ${BODY}`;
  c.fillText(`@${s.player}`, W / 2, 815);
  if (s.title) written(c, s.title, W / 2, 230, 92, ((sec(f) - s.from) * FPS) / 10);
  const imgs = await pics(s.stickers);
  stickerTimes(s).forEach((at, i) => {
    const k = ((sec(f) - at) * FPS) / 7;
    if (k <= 0) return;
    const img = cut(imgs[i]!);
    const seed = (i * 2654435761) >>> 0;
    const cx = 220 + ((seed % 1000) / 1000) * (W - 440);
    const cy = 960 + (((seed >>> 10) % 1000) / 1000) * 620;
    const rot = (((seed >>> 20) % 100) / 100 - 0.5) * 0.5;
    const kk = (230 / Math.max(img.width, img.height)) * lerp(1.6, 1, pop(k));
    c.save();
    c.translate(cx, cy);
    c.rotate(rot);
    c.globalAlpha = clamp(k * 3);
    c.drawImage(img, (-img.width * kk) / 2, (-img.height * kk) / 2, img.width * kk, img.height * kk);
    c.restore();
  });
}

let fontsReady = false;

export async function frame(c: Ctx, f: number, film: Film, plan: Plan): Promise<void> {
  if (!fontsReady) {
    await loadFonts();
    fontsReady = true;
  }
  const p = plan.scenes.find((x) => f >= x.f0 && f < x.f1) ?? plan.scenes.at(-1)!;
  c.save();
  c.fillStyle = PAPER;
  c.fillRect(0, 0, W, H);
  await content(c, f, film, plan, p);
  c.restore();
  // The game's pixel transition: the picture breaks up before the cut and comes back after it.
  let level = 0;
  plan.scenes.forEach((q, i) => {
    if (i === 0 || q.in !== 'pixel') return;
    if (f >= q.f0 - PIXEL_COVER && f < q.f0) level = Math.max(level, (f - (q.f0 - PIXEL_COVER) + 1) / PIXEL_COVER);
    else if (f >= q.f0 && f < q.f0 + PIXEL_REVEAL) level = Math.max(level, 1 - (f - q.f0 + 1) / (PIXEL_REVEAL + 1));
  });
  pixelate(c, level);
  // Ink blots between paper and the rooms.
  c.save();
  plan.scenes.forEach((q, i) => {
    if (i === 0 || q.in !== 'ink' || f < q.f0 - INK_COVER || f >= q.f0 + INK_REVEAL) return;
    const r = f < q.f0 ? easeInOut((f - (q.f0 - INK_COVER) + 1) / INK_COVER) : 1 - easeInOut((f - q.f0 + 1) / (INK_REVEAL + 1));
    blot(c, W / 2, H / 2, r * 1250, 3 + i * 2, INK);
  });
  c.restore();
}
