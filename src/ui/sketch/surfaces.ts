import { outlinePath } from './handDrawn';
import { SURFACES } from './surfaceList';
import { prefersReducedMotion } from '../motion/spring';

/** Plates whose outline the pen draws as they open, and how long until it is a plain outline again. */
const PEN = '.card.dialog, .card.menu-pop';
const PEN_MS = 820;

/**
 * Every plate, panel, pill and button of the interface gets the author's hand-drawn outline: a
 * wobbling thin line around a flat fill, each shape its own (see handDrawn.ts). It is drawn without
 * touching the markup: the element gets `data-sk`, and two pseudo-elements of it (::before the fill,
 * ::after the line, see sketch.css) are cut to the shape by a mask set as custom properties on the
 * element. So React never sees it, `:first-child` and the like keep working, and colours, hover and
 * selection stay plain CSS (--sk-fill, --sk-stroke).
 */
let nextSeed = 1;
const seeds = new WeakMap<Element, number>();
const drawn = new WeakMap<Element, string>();

/** The pixels around the shape that the element's own border takes: the outline covers them too. */
function borderWidth(cs: CSSStyleDeclaration): number {
  return Math.max(parseFloat(cs.borderTopWidth) || 0, parseFloat(cs.borderLeftWidth) || 0);
}

const url = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

function draw(el: HTMLElement): void {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (!w || !h) return;
  const cs = getComputedStyle(el);
  // --sk-r wins; otherwise the element's own corner radius (999px of a pill makes a pill).
  const own = parseFloat(cs.getPropertyValue('--sk-r'));
  const radius = Number.isFinite(own) ? own : parseFloat(cs.borderTopLeftRadius) || 0;
  const seed = seeds.get(el) ?? 1;
  const key = `${w}x${h}/${radius}/${seed}`;
  if (drawn.get(el) === key) return;
  drawn.set(el, key);
  const d = outlinePath({ w, h, radius, seed });
  if (!d) return;
  const box = `xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}'`;
  if (el.dataset.pen !== undefined) {
    // A window opening: the pen runs round the outline from where its line begins (the slip), the paper
    // comes in behind it. The animation lives inside the mask's own SVG, so it plays once per shape.
    el.style.setProperty(
      '--sk-fill-mask',
      url(`<svg ${box}><path d='${d}' fill='#000' fill-opacity='0'><animate attributeName='fill-opacity' from='0' to='1' begin='0.16s' dur='0.26s' fill='freeze'/></path></svg>`),
    );
    el.style.setProperty(
      '--sk-ring-mask',
      url(
        `<svg ${box}><path d='${d}' fill='none' stroke='#000' stroke-width='1' stroke-linejoin='round' pathLength='1' stroke-dasharray='1' stroke-dashoffset='1'><animate attributeName='stroke-dashoffset' from='1' to='0' dur='0.52s' fill='freeze' calcMode='spline' keyTimes='0;1' keySplines='0.35 0.6 0.2 1'/></path></svg>`,
      ),
    );
  } else {
    el.style.setProperty('--sk-fill-mask', url(`<svg ${box}><path d='${d}' fill='#000'/></svg>`));
    el.style.setProperty('--sk-ring-mask', url(`<svg ${box}><path d='${d}' fill='none' stroke='#000' stroke-width='1' stroke-linejoin='round'/></svg>`));
  }
  // The same line in pencil dashes: a button that cannot be pressed yet is drawn but not inked.
  el.style.setProperty('--sk-dash-mask', url(`<svg ${box}><path d='${d}' fill='none' stroke='#000' stroke-width='1' stroke-dasharray='4 3.5' stroke-linecap='round'/></svg>`));
  el.style.setProperty('--sk-bw', `${borderWidth(cs)}px`);
}

let pending = new Set<HTMLElement>();
let frame = 0;
/** Redraws batched into one frame: a window resize touches every plate at once. */
function later(el: HTMLElement): void {
  pending.add(el);
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const batch = pending;
    pending = new Set();
    for (const e of batch) if (e.isConnected) draw(e);
  });
}

const resizes = new ResizeObserver((entries) => {
  for (const entry of entries) later(entry.target as HTMLElement);
});

function decorate(el: HTMLElement): void {
  if (el.dataset.sk) return;
  // A panel that scrolls itself would carry its outline away with the content: it keeps a plain border.
  if (/auto|scroll/.test(getComputedStyle(el).overflowY)) {
    el.dataset.sk = 'flat';
    return;
  }
  el.dataset.sk = '1';
  seeds.set(el, nextSeed++);
  resizes.observe(el);
  // A dialog or a menu is drawn by the pen as it opens (sketch.css holds its float back meanwhile).
  if (el.matches(PEN) && !prefersReducedMotion()) {
    // `penned` stays for the window's life: it keeps the old float-in off. Taking it off with `pen`
    // would start the float over again when the pen is done (the window blinked out and floated back).
    el.dataset.penned = '';
    el.dataset.pen = '';
    setTimeout(() => {
      delete el.dataset.pen;
      drawn.delete(el);
      if (el.isConnected) draw(el);
    }, PEN_MS);
  }
  draw(el);
}

function scan(root: ParentNode): void {
  if (root instanceof HTMLElement && root.matches(SURFACES)) decorate(root);
  for (const el of root.querySelectorAll<HTMLElement>(SURFACES)) decorate(el);
}

function release(root: Element): void {
  const gone = root.matches('[data-sk]') ? [root, ...root.querySelectorAll('[data-sk]')] : [...root.querySelectorAll('[data-sk]')];
  for (const el of gone) resizes.unobserve(el);
}

/**
 * The line "boils" under the mouse, as a drawn cartoon's does: a button cycles through three takes of
 * its own outline, eight times a second, and is still again the moment the pointer leaves.
 */
const BOIL = '.btn[data-sk="1"]';
const BOIL_MS = 120;
/** Seeds far apart give unlike takes of the same shape; take 0 is the button's own. */
const BOIL_STEP = 7919;
let boiling: { el: HTMLElement; base: number; timer: number } | null = null;

function stopBoil(): void {
  if (!boiling) return;
  const { el, base, timer } = boiling;
  boiling = null;
  clearInterval(timer);
  seeds.set(el, base);
  if (el.isConnected) draw(el);
}

function startBoil(e: PointerEvent): void {
  if (e.pointerType !== 'mouse' || prefersReducedMotion()) return;
  const el = (e.target as Element | null)?.closest?.<HTMLElement>(BOIL);
  if (!el || el === boiling?.el || (el as HTMLButtonElement).disabled) return;
  stopBoil();
  const base = seeds.get(el) ?? 1;
  let take = 0;
  const timer = window.setInterval(() => {
    if (!el.isConnected) return stopBoil();
    take = (take + 1) % 3;
    seeds.set(el, base + take * BOIL_STEP);
    draw(el);
  }, BOIL_MS);
  boiling = { el, base, timer };
}

/** Starts drawing the outlines, now and for everything that appears later. Call once. */
export function installSketchSurfaces(): void {
  document.addEventListener('pointerover', startBoil);
  document.addEventListener('pointerout', (e) => {
    if (boiling && !boiling.el.contains(e.relatedTarget as Node | null)) stopBoil();
  });
  scan(document);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') {
        const t = r.target as HTMLElement;
        if (t.matches(SURFACES)) decorate(t);
        continue;
      }
      for (const n of r.removedNodes) if (n instanceof Element) release(n);
      for (const n of r.addedNodes) if (n instanceof HTMLElement) scan(n);
      // A host whose children were swapped (text set on it) keeps its mask: nothing to do.
    }
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  // Webfonts change text widths after first paint; the observer sees the boxes change, this is for the first frame.
  void document.fonts?.ready.then(() => document.querySelectorAll<HTMLElement>('[data-sk="1"]').forEach(later));
}
