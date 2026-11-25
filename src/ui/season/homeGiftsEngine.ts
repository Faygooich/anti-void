import { GiftActor } from '../../game/gift/giftActor';
import { drawGift, giftArt, type GiftArt } from '../../game/gift/giftDraw';
import type { ColorwayId } from '../../game/gift/giftPencil';
import { BOX_H, BOX_W, GiftRig, LIFT } from '../../game/gift/giftRig';
import { chaseStep, keepInside, newChaseGift, scare, tapScares, type Bounds, type ChaseGift, type ChasePointer } from './homeChase';
import { touchUI } from '../../game/input/touch';
import { rng } from './pencil';

/**
 * The home screen's live gifts (New Year 2027): a canvas over the page that never takes a click
 * from it, three gifts walking about on it (the chase: homeChase.ts), and the catch: a click (a tap)
 * on a gift jumps it into the «Сёрфинг Сабспейсов» button, where it dives in.
 */

export type HomeGiftId = 1 | 2 | 3;

interface Live {
  id: HomeGiftId;
  rig: GiftRig;
  actor: GiftActor;
  chase: ChaseGift;
  art: GiftArt;
  caught: boolean;
  gone: boolean;
}

export interface HomeGiftsOpts {
  /** The button the gifts jump into. */
  target(): HTMLElement | null;
  /** A gift was clicked (tell the server). */
  onCatch(id: HomeGiftId): void;
  /** It has landed on the button and dives in (the button gives under it). */
  onDip(id: HomeGiftId): void;
  /** It is in: its sticker may show. */
  onIn(id: HomeGiftId): void;
}

/**
 * px per rig unit: the size of the pile on the home screen before the event (PileGifts: 1, a phone
 * 0.78), so the gifts that come alive are as big as they were lying there (the author, 2026-11-25).
 */
function scaleFor(): number {
  return touchUI.get() ? 0.78 : 1;
}

export class HomeGiftsEngine {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly gifts: Live[] = [];
  private readonly pointer: ChasePointer = { x: -9999, y: -9999, vx: 0, vy: 0, present: false, touch: false };
  private s: number;
  private bounds!: Bounds;
  private raf = 0;
  private last = 0;
  private held = false;
  private readonly rand = rng(Date.now() % 9973);
  private readonly reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private swallowClickUntil = 0;
  private lastMove = { x: 0, y: 0, t: 0 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    ids: readonly HomeGiftId[],
    private readonly opts: HomeGiftsOpts,
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.s = scaleFor();
    this.resize();
    // They are there already: standing about the lower part of the page, apart from each other.
    ids.forEach((id, i) => {
      const rig = new GiftRig(rng(31 + id * 7));
      const actor = new GiftActor(rig, rng(57 + id * 5));
      actor.reduced = this.reduced;
      const b = this.bounds;
      const x = b.x0 + ((i + 0.5) / ids.length) * (b.x1 - b.x0) + (this.rand() - 0.5) * 80;
      const y = b.y0 + (0.45 + this.rand() * 0.5) * (b.y1 - b.y0);
      rig.pose.x = x / this.s;
      rig.pose.y = y / this.s;
      rig.pose.facing = this.rand() < 0.5 ? -1 : 1;
      rig.pose.turn = rig.pose.facing;
      rig.plantAll();
      this.gifts.push({ id, rig, actor, chase: newChaseGift(x, y, this.rand), art: giftArt(`gift${id}` as ColorwayId), caught: false, gone: false });
    });
    addEventListener('resize', this.resize);
    addEventListener('pointermove', this.move, { passive: true });
    addEventListener('pointerdown', this.down, { capture: true });
    addEventListener('click', this.click, { capture: true });
    document.documentElement.addEventListener('pointerleave', this.leave);
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this.resize);
    removeEventListener('pointermove', this.move);
    removeEventListener('pointerdown', this.down, { capture: true });
    removeEventListener('click', this.click, { capture: true });
    document.documentElement.removeEventListener('pointerleave', this.leave);
  }

  /** While the tutorial, a dialog or the phone's «Что нового» is up, the gifts wait (and don't show). */
  setHeld(held: boolean): void {
    this.held = held;
  }

  /** Held by the page, or any modal window is open (the tutorial's question too): they wait unseen. */
  private waiting(): boolean {
    const w = this.held || !!document.querySelector('[aria-modal="true"]');
    const v = w ? 'hidden' : '';
    if (this.canvas.style.visibility !== v) this.canvas.style.visibility = v;
    return w;
  }

  /** Test hook: where each gift is on the screen (feet, px) and what it does. */
  debug(): { id: HomeGiftId; x: number; y: number; top: number; mode: string; state: string; caught: boolean; gone: boolean }[] {
    return this.gifts.map((g) => ({ id: g.id, ...this.feet(g), top: this.box(g).top, mode: g.chase.mode, state: g.actor.state, caught: g.caught, gone: g.gone }));
  }

  private readonly resize = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = innerWidth;
    const h = innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const side = (BOX_W / 2 + 14) * this.s;
    // the floor: the lower three quarters of the page (the feet), clear of the edges
    this.bounds = { x0: side + 8, x1: w - side - 8, y0: Math.max(h * 0.3, (LIFT + BOX_H + 30) * this.s), y1: h - 14 };
    for (const g of this.gifts) {
      keepInside(g.chase, this.bounds);
      g.rig.pose.x = g.chase.x / this.s;
      g.rig.pose.y = g.chase.y / this.s;
    }
  };

  private readonly move = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const now = performance.now();
    const dt = Math.max(0.008, (now - this.lastMove.t) / 1000);
    if (dt < 0.5) {
      // smoothed, so one jerk of the hand isn't a sprint
      const k = 0.35;
      this.pointer.vx += ((e.clientX - this.lastMove.x) / dt - this.pointer.vx) * k;
      this.pointer.vy += ((e.clientY - this.lastMove.y) / dt - this.pointer.vy) * k;
    } else {
      this.pointer.vx = this.pointer.vy = 0;
    }
    this.lastMove = { x: e.clientX, y: e.clientY, t: now };
    Object.assign(this.pointer, { x: e.clientX, y: e.clientY, present: true, touch: false });
  };

  private readonly leave = () => {
    this.pointer.present = false;
    this.pointer.vx = this.pointer.vy = 0;
  };

  private feet(g: Live): { x: number; y: number } {
    return { x: g.rig.pose.x * this.s, y: (g.rig.pose.y - g.rig.pose.hop) * this.s };
  }

  /** The gift's clickable box on the screen: the whole gift, legs and bow too. */
  private box(g: Live): { left: number; right: number; top: number; bottom: number } {
    const f = this.feet(g);
    const half = (BOX_W / 2 + 6) * this.s;
    return { left: f.x - half, right: f.x + half, top: f.y - (g.rig.pose.lift + BOX_H + 26) * this.s, bottom: f.y + 4 };
  }

  private readonly down = (e: PointerEvent) => {
    if (this.waiting() || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const touch = e.pointerType !== 'mouse';
    const pad = touch ? 26 : 10;
    const x = e.clientX;
    const y = e.clientY;
    // the nearest gift under the pointer (they may overlap: the one in front first)
    const hit = this.gifts
      .filter((g) => !g.caught && !g.gone)
      .sort((a, b) => b.rig.pose.y - a.rig.pose.y)
      .find((g) => {
        const r = this.box(g);
        return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
      });
    if (hit) {
      // the click is the gift's: the button or link under it doesn't get it
      e.preventDefault();
      e.stopPropagation();
      this.swallowClickUntil = performance.now() + 800;
      this.catch(hit);
      return;
    }
    if (touch) {
      Object.assign(this.pointer, { x, y, vx: 0, vy: 0, touch: true, present: false });
      for (const g of this.gifts) if (!g.caught && !g.gone && tapScares(this.feet(g), x, y) && scare(g.chase)) g.actor.play('notice');
    }
  };

  private readonly click = (e: MouseEvent) => {
    if (performance.now() < this.swallowClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      this.swallowClickUntil = 0;
    }
  };

  private catch(g: Live): void {
    g.caught = true;
    this.opts.onCatch(g.id);
    const btn = this.opts.target()?.getBoundingClientRect();
    const f = this.feet(g);
    // into the middle of the button, a little to the side for each gift so they don't all land alike
    const tx = btn ? btn.left + btn.width * (0.5 + (g.id - 2) * 0.12) : f.x;
    const ty = btn ? btn.top + btn.height * 0.62 : f.y;
    const dist = Math.hypot(tx - f.x, ty - f.y);
    g.actor.play('jump', {
      to: { x: tx / this.s, y: ty / this.s },
      height: Math.min(150, 40 + 0.14 * (dist / this.s)),
      dur: Math.min(1.9, Math.max(1.15, 0.95 + dist / 900)),
      onDone: () => {
        this.opts.onDip(g.id);
        g.actor.play('dive', {
          onDone: () => {
            g.gone = true;
            this.opts.onIn(g.id);
          },
        });
      },
    });
  }

  private readonly frame = (now: number) => {
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    if (!this.waiting()) this.step(dt);
    this.draw();
    if (this.gifts.some((g) => !g.gone)) this.raf = requestAnimationFrame(this.frame);
    else this.ctx.clearRect(0, 0, innerWidth, innerHeight);
  };

  private step(dt: number): void {
    const chases = this.gifts.filter((g) => !g.caught).map((g) => g.chase);
    for (const g of this.gifts) {
      if (g.gone) continue;
      if (g.caught) {
        g.actor.update(dt);
        continue;
      }
      const f = this.feet(g);
      g.chase.x = f.x;
      g.chase.y = f.y;
      const w = chaseStep(g.chase, dt, this.pointer, this.bounds, chases, this.rand, g.actor.busy);
      if (w.noticed) g.actor.play('notice');
      if (!g.actor.busy) g.actor.state = g.chase.mode === 'tired' ? 'tired' : 'move';
      g.actor.update(dt, { vx: w.vx / this.s, vy: w.vy / this.s });
      // a finger's fright lasts one dash: then it is gone from the page
      if (this.pointer.touch && g.chase.mode !== 'dash' && g.chase.mode !== 'notice') this.pointer.touch = this.gifts.some((o) => o.chase.mode === 'dash' || o.chase.mode === 'notice');
    }
  }

  private draw(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    // the ones nearer the bottom of the page are in front
    const order = this.gifts.filter((g) => !g.gone).sort((a, b) => a.rig.pose.y - b.rig.pose.y);
    for (const g of order) drawGift(ctx, g.rig, g.art, g.rig.pose.x * this.s, g.rig.pose.y * this.s, this.s);
  }
}
