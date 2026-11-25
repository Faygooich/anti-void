/*
 * The gift's test stand (local Vite only, not part of the game): its parts as drawn now (the
 * author's PNG or the pencil placeholder), the gift beside a plate with snow so the two pencils
 * can be compared, the three colourways, and a stage that plays the states for a GIF.
 *
 *   npx vite --mode pages --port 5197 --strictPort --host 127.0.0.1
 *   http://127.0.0.1:5197/tools/gift-lab/index.html            (?scale=2, #stage for the stage only)
 *
 * window.__gift drives the stage frame by frame for e2e/ny-gift.mjs.
 */
import { GiftActor, type GiftState } from '../../src/game/gift/giftActor';
import { drawGift, giftArt, giftArtReady, giftPartUrl, isOwnArt } from '../../src/game/gift/giftDraw';
import { GIFT_PART_NAMES, GIFT_PARTS, PX_PER_UNIT } from '../../src/game/gift/giftParts';
import { COLORWAYS, RES, type ColorwayId } from '../../src/game/gift/giftPencil';
import { GiftRig } from '../../src/game/gift/giftRig';
import { rng, svgUrl } from '../../src/ui/season/pencil';
import { capSvg } from '../../src/ui/season/snowCaps';

const q = new URLSearchParams(location.search);
const SCALE = Number(q.get('scale') ?? 1.5);
const stageOnly = location.hash === '#stage';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, parent: HTMLElement = document.body): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent.appendChild(e);
  return e;
}

function canvas(w: number, h: number, parent: HTMLElement): CanvasRenderingContext2D {
  const c = el('canvas', {}, parent);
  const dpr = window.devicePixelRatio || 1;
  c.width = w * dpr;
  c.height = h * dpr;
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const ctx = c.getContext('2d')!;
  ctx.scale(dpr, dpr);
  return ctx;
}

/** A plate like the site's with its snow cap (the same pencil the gift should match). */
function plate(parent: HTMLElement, w: number, h: number, seed: number): void {
  const p = el('div', { class: 'plate' }, parent);
  p.style.width = `${w}px`;
  p.style.height = `${h}px`;
  const { svg, cap } = capSvg(w, h, 14, 'big', seed);
  const img = el('img', { class: 'cap', src: svgUrl(svg) }, p);
  img.style.top = `${-cap - 2}px`;
  img.style.height = `${h + cap}px`;
}

function still(colorway: ColorwayId, parent: HTMLElement, setup: (a: GiftActor) => void, w = 115 * SCALE, h = 125 * SCALE): void {
  const ctx = canvas(w, h, parent);
  const rig = new GiftRig(rng(3));
  const actor = new GiftActor(rig, rng(4));
  setup(actor);
  const art = giftArt(colorway);
  void giftArtReady(art).then(() => drawGift(ctx, rig, art, w / 2, h - 10 * SCALE, SCALE));
}

async function main(): Promise<void> {
  if (!stageOnly) {
    el('h2').textContent = 'Подарок рядом со снегом (карандаш «Длинный штрих»)';
    const row = el('div', { class: 'row' });
    plate(row, 300, 90, 11);
    still('gift1', row, (a) => {
      for (let i = 0; i < 60; i++) a.update(1 / 60, { vx: 0, vy: 0 });
      a.rig.pose.lid = 0.45;
      a.rig.pose.eyes = 1;
      a.rig.pose.blink = 0;
    });
    plate(row, 220, 60, 12);

    el('h2').textContent = 'Три подарка';
    const cw = el('div', { class: 'row' });
    for (const id of Object.keys(COLORWAYS) as ColorwayId[]) {
      const box = el('div', { class: 'part' }, cw);
      still(id, box, (a) => {
        for (let i = 0; i < 60; i++) a.update(1 / 60, { vx: 0, vy: 0 });
        a.rig.pose.lid = 0.45;
        a.rig.pose.eyes = 1;
        a.rig.pose.blink = 0;
      });
      el('div', {}, box).textContent = id;
    }

    el('h2').textContent = `Части (${GIFT_PART_NAMES.length}): рисунок автора или заготовка карандашом, в масштабе ${SCALE}`;
    const parts = el('div', { class: 'row' });
    for (const name of GIFT_PART_NAMES) {
      const p = GIFT_PARTS[name];
      const box = el('div', { class: 'part' }, parts);
      const wrap = el('div', name.startsWith('eyes') ? { class: 'dark' } : {}, box);
      const img = el('img', { src: giftPartUrl(name) }, wrap);
      img.style.width = `${(p.w / PX_PER_UNIT) * SCALE}px`;
      img.style.height = `${(p.h / PX_PER_UNIT) * SCALE}px`;
      const label = el('div', isOwnArt(name) ? { class: 'own' } : {}, box);
      label.textContent = `${name}${isOwnArt(name) ? ' (рисунок)' : ''}`;
    }
    void RES;
  }

  // The stage: plays a scenario frame by frame.
  el('h2').textContent = 'Сцена';
  const W = 640;
  const H = 260;
  const ctx = canvas(W, H, el('div', { class: 'row' }));
  const rig = new GiftRig(rng(5));
  const actor = new GiftActor(rig, rng(6));
  const pick = (q.get('gift') ?? 'gift1') as ColorwayId;
  const art = giftArt(pick);
  await giftArtReady(art);
  let wish = { vx: 0, vy: 0 };
  let t = 0;
  let cam = 0;
  const floorY = H - 40;
  const draw = () => {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    // The camera follows the gift; ticks on the floor show it moving.
    cam += (rig.pose.x - cam) * 0.08;
    ctx.strokeStyle = '#d9d6cf';
    ctx.beginPath();
    ctx.moveTo(0, floorY + 0.5);
    ctx.lineTo(W, floorY + 0.5);
    const step = 40;
    for (let x = Math.floor((cam - W / 2 / SCALE) / step) * step; x < cam + W / 2 / SCALE; x += step) {
      const sx = W / 2 + (x - cam) * SCALE;
      ctx.moveTo(sx, floorY + 0.5);
      ctx.lineTo(sx - 6, floorY + 8);
    }
    ctx.stroke();
    drawGift(ctx, rig, art, W / 2 + (rig.pose.x - cam) * SCALE, floorY + rig.pose.y * SCALE, SCALE);
    ctx.fillStyle = '#8a8680';
    ctx.font = '12px system-ui';
    ctx.fillText(`${t.toFixed(2)}s ${actor.state}`, 8, 16);
  };
  const api = {
    play(state: GiftState, opts: { to?: { x: number; y: number } } = {}) {
      actor.play(state, opts);
    },
    move(vx: number, vy = 0) {
      wish = { vx, vy };
    },
    tired(on: boolean) {
      actor.state = on ? 'tired' : 'move';
    },
    step(dt: number) {
      actor.update(dt, wish);
      t += dt;
      draw();
    },
    reset() {
      cam = 0;
      actor.state = 'move';
      Object.assign(rig.pose, { alpha: 1, legSpread: 1, hop: 0, flat: 0, lidFly: 0, badge: 0, badgeFly: 0 });
      rig.pose.x = 0;
      rig.pose.y = 0;
      rig.plantAll();
    },
    get state() {
      return actor.state;
    },
    get x() {
      return rig.pose.x;
    },
  };
  (window as unknown as { __gift: typeof api }).__gift = api;
  draw();
  if (!q.has('manual')) {
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // a little show: wander left and right, now and then a one-shot
      const k = (t % 8) / 8;
      if (!actor.busy) wish = { vx: k < 0.3 ? 80 : k < 0.45 ? 0 : k < 0.75 ? -340 : 0, vy: 0 };
      api.step(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

void main();
