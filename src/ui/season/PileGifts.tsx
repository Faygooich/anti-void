import { useEffect, useRef } from 'react';
import { drawGift, giftArt, giftArtReady } from '../../game/gift/giftDraw';
import type { ColorwayId } from '../../game/gift/giftPencil';
import { BOX_W, GiftRig } from '../../game/gift/giftRig';
import { prefersReducedMotion } from '../motion/spring';
import { rng } from './pencil';
import { seasonArt } from './seasonArt';

/**
 * The gifts waiting at the bottom right of the home screen from 24.12 until the event (the author,
 * 2026-11-25; no tree, no drift): two still boxes and between them a live one sitting on its folded
 * legs. Every 4-8 s the live one lifts its lid a little and peeks out, its eyes looking left and right
 * (the author, 2026-11-25: no legs poking out), then shuts it: a hint of what comes on 31.12.
 *
 * The still boxes are the author's `gift/pile-box-pine.png` (520×440) and `gift/pile-box-paper.png`
 * (520×380), bottom middle on the floor; until he draws them, two of the event's gifts sitting still,
 * by the same pencil. Lies under the page (never over a button) and never takes a click.
 */

interface Seat {
  colorway: ColorwayId;
  /** Where it sits, px from the canvas's left and its floor. */
  x: number;
  y: number;
  facing: 1 | -1;
  /** The author's drawing for a still box. */
  own: string | null;
  live: boolean;
}

/** The kit's still-box canvases: the box's width on them, px (the box fills 440 of the 520). */
const OWN_BOX_W = 440;

export function PileGifts(props: { phone: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const s = props.phone ? 0.78 : 1;
  const W = Math.round(300 * s);
  const H = Math.round(120 * s);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const seats: Seat[] = [
      { colorway: 'gift1', x: 62 * s, y: H - 16 * s, facing: 1, own: seasonArt('gift/pile-box-pine'), live: false },
      { colorway: 'gift2', x: 228 * s, y: H - 14 * s, facing: -1, own: seasonArt('gift/pile-box-paper'), live: false },
      { colorway: 'gift3', x: 146 * s, y: H - 6 * s, facing: 1, own: null, live: true },
    ];
    const rand = rng(2412);
    const rigs = seats.map((seat, i) => {
      const rig = new GiftRig(rng(77 + i));
      const p = rig.pose;
      p.lift = 0;
      p.legSpread = 0;
      p.eyes = seat.live ? 1 : 0;
      p.eyeKind = 'open';
      p.turn = seat.facing;
      p.facing = seat.facing;
      return rig;
    });
    const arts = seats.map((seat) => giftArt(seat.colorway));
    const imgs = seats.map((seat) => {
      if (!seat.own) return null;
      const im = new Image();
      im.src = seat.own;
      return im;
    });
    const still = prefersReducedMotion();
    let next = 2 + rand() * 3;
    let t = 0;
    let since = -1;
    let raf = 0;
    let last = performance.now();
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      seats.forEach((seat, i) => {
        const im = imgs[i];
        if (im && im.complete && im.naturalWidth) {
          const k = (BOX_W * s) / OWN_BOX_W;
          const w = im.naturalWidth * k;
          const h = im.naturalHeight * k;
          ctx.drawImage(im, seat.x - w / 2, seat.y - h, w, h);
        } else drawGift(ctx, rigs[i]!, arts[i]!, seat.x, seat.y, s);
      });
    };
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      const live = rigs[2]!;
      const p = live.pose;
      if (!still) {
        if (since < 0 && t >= next) since = 0;
        if (since >= 0) {
          since += dt;
          // The lid lifts a little (0.6 s), the eyes look left, right and back with one blink, the lid
          // shuts again (0.5 s): 3.4 s in all.
          const sm = (a: number, b: number) => {
            const x = Math.max(0, Math.min(1, (since - a) / (b - a)));
            return x * x * (3 - 2 * x);
          };
          p.lid = 0.7 * (sm(0, 0.6) - sm(2.9, 3.4));
          p.look = -0.8 * (sm(0.8, 1.2) - sm(1.6, 2.1)) + 0.8 * (sm(1.6, 2.1) - sm(2.4, 2.8));
          p.blink = since > 1.35 && since < 1.48 ? 1 : 0;
          if (since >= 3.4) {
            since = -1;
            t = 0;
            next = 4 + rand() * 4;
            p.lid = 0;
            p.look = 0;
          }
        }
      }
      live.update(dt);
      draw();
      raf = requestAnimationFrame(frame);
    };
    let alive = true;
    void Promise.all(arts.map(giftArtReady)).then(() => {
      if (!alive) return;
      draw();
      raf = requestAnimationFrame(frame);
    });
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [W, H, s]);
  return <canvas ref={ref} className="ny-pile-gifts" style={{ width: W, height: H }} aria-hidden />;
}
