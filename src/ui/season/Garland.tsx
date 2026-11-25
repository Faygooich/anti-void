import { useEffect, useMemo, useState } from 'react';
import { prefersReducedMotion } from '../motion/spring';
import { BULB_COLOURS, BULB_NAMES, BULB_TALL, garlandArt, type GarlandArt } from './garlandArt';
import { seasonArt } from './seasonArt';

/**
 * The New Year garland on the page (garlandArt.ts draws it): across the top of the home screen only
 * (the author, 2026-11-25: none on the menus' windows).
 * It hangs from 13.12 switched off (each glass under a dull shade) and lights up only in the event
 * (the author, 2026-11-20): then every bulb really glows (a halo and a spot of its colour on the
 * paper) and the lights shimmer out of step, and very seldom one of a few bulbs goes out for a
 * moment, light and all. Never takes a click.
 *
 * The author's bulbs (`decor/bulb-pink|white|violet.png`, 60×100, hung by the top middle) replace the
 * pencil's one colour at a time; the cord and the paper circles stay drawn, the cord bends to every
 * window's size.
 */

/** The bulbs the author has drawn, by colour index. */
function ownBulbs(): { set: Set<number>; urls: (string | null)[] } {
  const urls = BULB_NAMES.map((n) => seasonArt(`decor/bulb-${n}`));
  return { set: new Set(urls.flatMap((u, i) => (u ? [i] : []))), urls };
}

/** One in three bulbs now and then goes out (a moment, sometimes twice), once in 40-110 s. */
function blinks(i: number): boolean {
  return (i * 2654435761) % 3 === 0;
}

/** Each bulb's own rhythm: its shimmer period and offset, and (a blinker) its blink cycle, seconds. */
function rhythm(i: number) {
  return {
    d: 2.4 + ((i * 7919) % 13) / 10,
    delay: ((i * 104729) % 37) / 10,
    bd: blinks(i) ? 40 + ((i * 6151) % 71) : 0,
    bdel: blinks(i) ? (i * 3571) % 97 : 0,
  };
}

/** How bright a bulb is at `t` s: shimmering between 1 and 0.35, 0 while it blinks out. */
function brightness(r: ReturnType<typeof rhythm>, t: number): number {
  if (r.bd) {
    const u = ((t + r.bdel) % r.bd) / r.bd;
    if ((u >= 0.955 && u < 0.966) || (u >= 0.977 && u < 0.981)) return 0;
  }
  const ph = (t + r.delay) / r.d;
  const k = Math.floor(ph);
  let f = ph - k;
  if (k % 2) f = 1 - f;
  const e = f < 0.5 ? 2 * f * f : 1 - 2 * (1 - f) * (1 - f);
  return 1 - 0.65 * e;
}

const rgba = (hex: string, a: number) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;

/** Light spills this far past the picture (the spots on the paper are 140 px across). */
const SPILL = 72;

/**
 * Fills a garland's box (positioned by the caller) with the picture, the author's bulbs and two
 * canvases for the light: under the picture the spots of colour on the paper and the halos, over
 * it the bright cores. One canvas each, redrawn 12 times a second while lit: dozens of animated
 * soft spots as page elements cost the home screen most of its frames (e2e/ny-fps.mjs). Returns a
 * stop function.
 */
function fill(box: HTMLElement, art: GarlandArt, urls: (string | null)[], lit: boolean, still: boolean): () => void {
  box.replaceChildren();
  // soft light needs no sharp pixels: drawn at 1x, it costs a quarter on a retina screen
  const dpr = 1;
  const W = art.width + SPILL * 2;
  const H = art.height + SPILL * 2;
  const canvas = (cls: string) => {
    const c = document.createElement('canvas');
    c.className = cls;
    c.width = Math.round(W * dpr);
    c.height = Math.round(H * dpr);
    c.style.cssText = `left:${-SPILL}px;top:${-SPILL}px;width:${W}px;height:${H}px`;
    return c;
  };
  const under = canvas('ny-light-under');
  const over = canvas('ny-light-over');
  box.append(under);
  const img = document.createElement('img');
  img.src = art.url;
  img.alt = '';
  img.className = 'ny-garland-art';
  img.width = art.width;
  img.height = art.height;
  box.append(img);
  art.bulbs.forEach((b) => {
    const url = urls[b.colour];
    if (!url) return;
    const own = document.createElement('img');
    own.src = url;
    own.alt = '';
    own.className = 'ny-bulb-own';
    const h = art.glass * BULB_TALL;
    const w = h * 0.6;
    own.style.cssText = `left:${b.hx - art.left - w / 2}px;top:${b.hy - art.top}px;width:${w}px;height:${h}px`;
    box.append(own);
  });
  // A switched-off glass: a dull shade over it (always while the garland is off, for a moment when a bulb blinks).
  const shades = art.bulbs.map((b) => {
    const s = document.createElement('span');
    const size = b.r * 2 + 1;
    s.className = 'ny-off';
    s.style.cssText = `left:${b.x - art.left - size / 2}px;top:${b.y - art.top - size / 2}px;width:${size}px;height:${size}px`;
    box.append(s);
    return s;
  });
  box.append(over);
  if (!lit) return () => undefined;

  const gu = under.getContext('2d');
  const go = over.getContext('2d');
  if (!gu || !go) return () => undefined;
  const rhythms = art.bulbs.map((_, i) => rhythm(i));
  const at = art.bulbs.map((b) => ({ x: b.x - art.left + SPILL, y: b.y - art.top + SPILL, c: BULB_COLOURS[b.colour].glow }));
  const light = 70 * Math.SQRT2;
  const halo = art.glass * 1.6 * Math.SQRT2;
  const core = art.glass * 0.65 * Math.SQRT2;
  const spot = (g: CanvasRenderingContext2D, x: number, y: number, rad: number, stops: [number, string][]) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    for (const [o, c] of stops) gr.addColorStop(o, c);
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  };
  const draw = (t: number) => {
    gu.setTransform(dpr, 0, 0, dpr, 0, 0);
    go.setTransform(dpr, 0, 0, dpr, 0, 0);
    gu.clearRect(0, 0, W, H);
    go.clearRect(0, 0, W, H);
    at.forEach((p, i) => {
      const k = still ? 1 : brightness(rhythms[i]!, t);
      // a blinking bulb's glass goes dull for that moment
      const off = k <= 0 ? '1' : '0';
      if (shades[i]!.style.opacity !== off) shades[i]!.style.opacity = off;
      if (k <= 0) return;
      spot(gu, p.x, p.y, light, [[0, rgba(p.c, 0.34 * k)], [0.4, rgba(p.c, 0.12 * k)], [0.7, rgba(p.c, 0)]]);
      spot(gu, p.x, p.y, halo, [[0, rgba(p.c, 0.7 * k)], [0.45, rgba(p.c, 0.28 * k)], [0.72, rgba(p.c, 0)]]);
      spot(go, p.x, p.y, core, [[0, `rgba(255,255,255,${0.95 * k})`], [0.45, rgba(p.c, 0.4 * k)], [0.7, rgba(p.c, 0)]]);
    });
  };
  const t0 = performance.now();
  draw(0);
  if (still) return () => undefined;
  let raf = 0;
  let last = 0;
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    // the shimmer is slow (2.4-3.7 s): 12 frames a second are plenty
    if (now - last < 80) return;
    last = now;
    draw((now - t0) / 1000);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}

/** Across the top of the home screen (from 13.12). */
export function HomeGarland(props: { phone: boolean; lit: boolean }) {
  const [size, setSize] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setSize(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const art = useMemo(() => {
    const own = ownBulbs();
    return { art: garlandArt(size, 1312, props.phone, own.set), urls: own.urls };
  }, [size, props.phone]);
  const still = prefersReducedMotion();
  useEffect(() => (box ? fill(box, art.art, art.urls, props.lit, still) : undefined), [box, art, props.lit, still]);
  return (
    <div
      ref={setBox}
      className="ny-garland ny-garland-home"
      data-lit={props.lit || undefined}
      aria-hidden
      style={{ left: art.art.left, top: art.art.top, width: art.art.width, height: art.art.height }}
    />
  );
}
