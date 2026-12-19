import { outlinePath, stairPath } from './handDrawn';
import { PANELS, SURFACES } from './surfaceList';
import { prefersReducedMotion } from '../motion/spring';
import { capFor, capSvg, currentSeason, onCapSeason, type CapSize } from '../season/snowCaps';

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

/** The masks a plate shows now and the size they were cut for, so a new set can be laid over them (setMasks). */
const shown = new WeakMap<Element, { masks: Record<string, string>; size: string }>();
/** How long an old shape stays under the new one: the new one is surely on screen by then. */
const HOLD_MS = 250;

/**
 * Puts a plate's masks on. A shape it had is kept a moment as a second layer under the new one
 * (the layers add up): Firefox drawing on the graphics card showed a new mask only a frame after it
 * was decoded, and the window's paper blinked out with nothing under it (the pen giving way to the
 * plain line). Only the paper is kept when the size changed: an old line stretched to the new size is
 * another shape, and a tab's plate riding to a wider tab showed a second oval inside its outline.
 */
function setMasks(el: HTMLElement, masks: Record<string, string>, bw: number, size: string): void {
  const old = shown.get(el);
  shown.set(el, { masks, size });
  const keep = (k: string) => old?.masks[k] && (old.size === size || k === '--sk-fill-mask');
  for (const [k, v] of Object.entries(masks)) el.style.setProperty(k, keep(k) ? `${v}, ${old!.masks[k]}` : v);
  el.style.setProperty('--sk-bw', `${bw}px`);
  if (!old) return;
  setTimeout(() => {
    if (shown.get(el)?.masks !== masks) return;
    for (const [k, v] of Object.entries(masks)) el.style.setProperty(k, v);
  }, HOLD_MS);
}

const url = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/** Everything that gets a shape: the interface's plates and the players' panels. */
const ALL = `${SURFACES},${PANELS}`;
/** Room round a panel's outline for its line (up to 8 px wide, half of it outside) and its stamp shadow. */
export const PANEL_MARGIN = 6;
export const PANEL_SHADE = 6;
/** The roots that dress panels (a profile, a look's window): their panels' line and shadow change with this. */
const PANEL_ROOTS = '[data-panel-shape]';

type Size = { w: number; h: number; radius: number; bw: number; wander: number; line: number; shade: boolean; pixel: boolean };

/** Only reads: the size and corners of a plate. */
function measure(el: HTMLElement, panel = el.dataset.sk === 'panel'): Size | null {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (!w || !h) return null;
  const cs = getComputedStyle(el);
  // --sk-r wins; otherwise the element's own corner radius (999px of a pill makes a pill).
  const own = parseFloat(cs.getPropertyValue('--sk-r'));
  let radius = Number.isFinite(own) ? own : parseFloat(cs.borderTopLeftRadius) || 0;
  // --sk-wander: a calmer line (the canvas's edge, which the picture is cut along).
  const wander = parseFloat(cs.getPropertyValue('--sk-wander'));
  // A player's panel takes its corners, line and shadow from its look (the root's data-panel-shape,
  // looks.ts panelShape): set as CSS variables they would pass down to the interface's plates inside.
  let line = 0;
  let shade = false;
  let pixel = false;
  if (panel) {
    const [r, l, s, kind] = (el.closest(PANEL_ROOTS)?.getAttribute('data-panel-shape') ?? '').split('/');
    radius = Number(r) || 0;
    line = Number(l) || 0;
    shade = s === 'hard';
    pixel = kind === 'pixel';
  }
  return { w, h, radius, bw: borderWidth(cs), wander: Number.isFinite(wander) ? wander : 1, line, shade, pixel };
}

function draw(el: HTMLElement): void {
  if (el.dataset.sk === 'in') return paintField(el);
  const size = measure(el);
  if (size) paint(el, size);
}

/**
 * Many plates at once (a list coming in, a window resized): all of them measured first, then all
 * drawn. A read after a write makes the browser lay the page out again, so measuring and drawing
 * them one by one laid it out once per plate, and a tab's plate stalled on its way over.
 */
function drawAll(els: Iterable<HTMLElement>): void {
  const sized: [HTMLElement, Size][] = [];
  for (const el of els) {
    if (el.dataset.sk === 'in') {
      if (el.isConnected) paintField(el);
      continue;
    }
    const size = el.isConnected ? measure(el) : null;
    if (size) sized.push([el, size]);
  }
  for (const [el, size] of sized) paint(el, size);
}

/** Only writes: the masks of a plate of this size. */
function paint(el: HTMLElement, { w, h, radius, bw, wander, line, shade, pixel }: Size): void {
  const seed = seeds.get(el) ?? 1;
  paintCap(el, w, h, radius, seed);
  const key = `${w}x${h}/${radius}/${seed}/${wander}/${line}/${shade}/${pixel}`;
  const before = drawn.get(el);
  if (before === key) return;
  // Reshaped while the pen draws (a profile's «Загрузка...» turning into the profile): the pen's line
  // stretches to the new size and goes on; drawn from the start again, the window blinked empty.
  // The pen's end draws the plain shape at the size it has then.
  if (before && el.dataset.pen !== undefined) return;
  drawn.set(el, key);
  // A new mask shows nothing until the browser has decoded it. Reshaped (a segmented plate taking a
  // new width, a window filling up), the old shape stays, stretched, until the new one is ready; a new
  // plate stays unseen meanwhile (data-sk-wait), so it comes whole, not its words first on no paper.
  if (el.dataset.pen === undefined) {
    const masks = el.dataset.sk !== 'panel' ? masksOf(el, w, h, radius, seed, wander) : pixel ? pixelMasks(w, h, line, shade) : panelMasks(w, h, radius, seed, wander, line, shade);
    if (!masks) return;
    if (!before) {
      el.dataset.skWait = '';
      // Never unseen for good, whatever happens to the decoding.
      setTimeout(() => delete el.dataset.skWait, 400);
    }
    Promise.all(Object.values(masks).map(preload)).then(() => {
      if (drawn.get(el) !== key) return;
      setMasks(el, masks, bw, `${w}x${h}`);
      delete el.dataset.skWait;
    });
    return;
  }
  const d = outlinePath({ w, h, radius, seed, wander });
  if (!d) return;
  const box = `xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' preserveAspectRatio='none'`;
  // A window opening: the pen runs round the outline from where its line begins (the slip), the paper
  // comes in behind it. The animation lives inside the mask's own SVG, so it plays once per shape.
  setMasks(
    el,
    {
      '--sk-fill-mask': url(
        `<svg ${box}><path d='${d}' fill='#000' fill-opacity='0'><animate attributeName='fill-opacity' from='0' to='1' begin='0.16s' dur='0.26s' fill='freeze'/></path></svg>`,
      ),
      '--sk-ring-mask': url(
        `<svg ${box}><path d='${d}' fill='none' stroke='#000' stroke-width='1' stroke-linejoin='round' vector-effect='non-scaling-stroke' pathLength='1' stroke-dasharray='1' stroke-dashoffset='1'><animate attributeName='stroke-dashoffset' from='1' to='0' dur='0.52s' fill='freeze' calcMode='spline' keyTimes='0;1' keySplines='0.35 0.6 0.2 1'/></path></svg>`,
      ),
      '--sk-dash-mask': plainMasks(w, h, [d])['--sk-dash-mask']!,
    },
    bw,
    `${w}x${h}`,
  );
}

/** The plain masks of a plate; a button's hold all its boiling takes side by side (see BOIL). */
function masksOf(el: HTMLElement, w: number, h: number, radius: number, seed: number, wander: number): Record<string, string> | null {
  if (!el.matches(BOIL)) {
    const d = outlinePath({ w, h, radius, seed, wander });
    return d ? plainMasks(w, h, [d]) : null;
  }
  const takes = [0, 1, 2].map((k) => outlinePath({ w, h, radius, seed: seed + k * BOIL_STEP, wander }));
  return takes.every(Boolean) ? plainMasks(w, h, takes) : null;
}

/** One take is the whole image; several are a strip of them, each cut to its own box. */
function plainMasks(w: number, h: number, takes: string[]): Record<string, string> {
  // Stretched, not fitted: an old shape left on a plate that has grown (paint) covers it, as a fitted one
  // shrank to a strip across its middle. The line keeps its width however far it is stretched.
  const box = `xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w * takes.length} ${h}' preserveAspectRatio='none'`;
  const strip = (path: (d: string) => string) =>
    url(
      `<svg ${box}>${
        takes.length === 1 ? path(takes[0]!) : takes.map((d, k) => `<svg x='${k * w}' width='${w}' height='${h}'>${path(d)}</svg>`).join('')
      }</svg>`,
    );
  return {
    '--sk-fill-mask': strip((d) => `<path d='${d}' fill='#000'/>`),
    '--sk-ring-mask': strip((d) => `<path d='${d}' fill='none' stroke='#000' stroke-width='1' stroke-linejoin='round' vector-effect='non-scaling-stroke'/>`),
    // The same line in pencil dashes: a button that cannot be pressed yet is drawn but not inked.
    '--sk-dash-mask': strip((d) => `<path d='${d}' fill='none' stroke='#000' stroke-width='1' stroke-dasharray='4 3.5' stroke-linecap='round' vector-effect='non-scaling-stroke'/>`),
  };
}

/**
 * A player's panel: its fill shape, and its line and stamp shadow in one picture that reaches
 * PANEL_MARGIN past the plate on every side (a thick line's outer half) and PANEL_SHADE more to the
 * right and down (the shadow): the plate's own copy moved down-right, less the plate itself.
 */
function panelMasks(w: number, h: number, radius: number, seed: number, wander: number, line: number, shade: boolean): Record<string, string> | null {
  const d = outlinePath({ w, h, radius, seed, wander });
  if (!d) return null;
  const m = PANEL_MARGIN;
  const [W, H] = [w + m * 2 + PANEL_SHADE, h + m * 2 + PANEL_SHADE];
  const at = (x: number, y: number) => `transform='translate(${x} ${y})'`;
  const stamp = shade
    ? `<mask id='p' maskUnits='userSpaceOnUse' x='0' y='0' width='${W}' height='${H}'><rect width='${W}' height='${H}' fill='#fff'/><path ${at(m, m)} d='${d}' fill='#000'/></mask>` +
      // The mask on a group: on the moved path itself it would be read in that path's moved space.
      `<g mask='url(#p)'><path ${at(m + PANEL_SHADE, m + PANEL_SHADE)} d='${d}' fill='#000'/></g>`
    : '';
  const ring = line > 0 ? `<path ${at(m, m)} d='${d}' fill='none' stroke='#000' stroke-width='${line}' stroke-linejoin='round'/>` : '';
  return {
    '--sk-fill-mask': `${plainMasks(w, h, [d])['--sk-fill-mask']}`,
    '--sk-line-mask': url(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${W} ${H}' width='${W}' height='${H}'>${stamp}${ring}</svg>`),
  };
}

/**
 * A pixel panel («Пиксельные»): crisp cells of `px`, the corners two steps in, a border of one cell
 * inside the plate and, for a hard shadow, the plate's copy one cell down-right at 40%: all in the line's
 * picture, which reaches PANEL_MARGIN round the plate like a drawn one's.
 */
function pixelMasks(w: number, h: number, px: number, shade: boolean): Record<string, string> | null {
  const s = Math.max(2, Math.round(px));
  if (w < s * 6 || h < s * 6) return null;
  const m = PANEL_MARGIN;
  const [W, H] = [w + m * 2 + PANEL_SHADE, h + m * 2 + PANEL_SHADE];
  const outer = stairPath(0, 0, w, h, s);
  const inner = stairPath(s, s, w - s, h - s, s);
  const k = Math.min(s, PANEL_SHADE);
  const svg = (vb: string, body: string) => url(`<svg xmlns='http://www.w3.org/2000/svg' ${vb} shape-rendering='crispEdges'>${body}</svg>`);
  const stamp = shade
    ? `<mask id='p' maskUnits='userSpaceOnUse' x='0' y='0' width='${W}' height='${H}'><rect width='${W}' height='${H}' fill='#fff'/><path transform='translate(${m} ${m})' d='${outer}' fill='#000'/></mask>` +
      `<g mask='url(#p)'><path transform='translate(${m + k} ${m + k})' d='${outer}' fill='#000' fill-opacity='0.4'/></g>`
    : '';
  return {
    '--sk-fill-mask': svg(`viewBox='0 0 ${w} ${h}' preserveAspectRatio='none'`, `<path d='${outer}' fill='#000'/>`),
    '--sk-line-mask': svg(`viewBox='0 0 ${W} ${H}' width='${W}' height='${H}'`, `${stamp}<path transform='translate(${m} ${m})' d='${outer}${inner}' fill-rule='evenodd' fill='#000'/>`),
  };
}

/**
 * Text fields (name, pixels, numbers...) and the choice fields (Dropdown) are drawn too, but a field has no pseudo-elements to carry
 * masks: its outline is a picture in its own background, the colours painted in (--sk-in-fill,
 * --sk-in-line, --sk-in-line-on for the focused one, sketch.css). Fields inside a plate that is
 * itself the drawn box (the chat, the search) or in a player's own look keep theirs.
 */
const FIELDS = ':is(input, select, textarea, button).input:not(.dd-sketch):not(:is(.chat-field, .subs-search, .draw-preset-field, .look-theme) *)';
const fieldKeys = new WeakMap<Element, string>();

function paintField(el: HTMLElement): void {
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (!w || !h) return;
  const cs = getComputedStyle(el);
  const own = parseFloat(cs.getPropertyValue('--sk-r'));
  const radius = Number.isFinite(own) ? own : parseFloat(cs.borderTopLeftRadius) || 0;
  const fill = cs.getPropertyValue('--sk-in-fill').trim() || '#fff';
  const line = cs.getPropertyValue('--sk-in-line').trim() || '#999';
  const on = cs.getPropertyValue('--sk-in-line-on').trim() || line;
  const seed = seeds.get(el) ?? 1;
  const key = `${w}x${h}/${radius}/${fill}/${line}/${on}`;
  if (fieldKeys.get(el) === key) return;
  fieldKeys.set(el, key);
  const d = outlinePath({ w, h, radius, seed, wander: 1 });
  if (!d) return;
  // Single quotes inside: the colours may be rgb(...) or a name, never a quote.
  const svg = (stroke: string) =>
    url(
      `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}' preserveAspectRatio='none'><path d='${d}' fill='${fill}' stroke='${stroke}' stroke-width='1' stroke-linejoin='round' vector-effect='non-scaling-stroke'/></svg>`,
    );
  el.style.setProperty('--sk-in', svg(line));
  el.style.setProperty('--sk-in-on', svg(on));
}

/** A new stage of the colours (the player's interface colours): every field paints its outline again. */
function repaintFields(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-sk="in"]')) paintField(el);
}

/** Decodes a mask's image ahead, so setting it shows the shape at once (a failure just sets it as is). */
function preload(css: string): Promise<void> {
  const img = new Image();
  img.src = css.slice(5, -2);
  return img.decode().catch(() => undefined);
}

/**
 * How many different snows plates of one size share. A snow is a picture with pencil noise filters,
 * costly to draw: one of its own on every plate (each has its own seed) made a long list (the admin's
 * 168 subspaces, 343 plates) draw hundreds of them, and the tab hung for a minute and crashed. Plates
 * of one size and corner now take one of a few, the same picture, which the browser draws once.
 */
const CAP_TAKES = 5;

/** The snows made so far, by size and take: built and decoded once each (a window resized makes new sizes, so it is kept small). */
const capPictures = new Map<string, { css: string; cap: number; ready: Promise<void> }>();
function capPicture(key: string, w: number, h: number, radius: number, size: CapSize, seed: number) {
  let pic = capPictures.get(key);
  if (pic) {
    // The latest used goes to the end, the oldest is let go first.
    capPictures.delete(key);
  } else {
    const { svg, cap } = capSvg(w, h, radius, size, seed);
    const css = url(svg);
    pic = { css, cap, ready: cap ? preload(css) : Promise.resolve() };
    if (capPictures.size >= 300) capPictures.delete(capPictures.keys().next().value!);
  }
  capPictures.set(key, pic);
  return pic;
}

/** The season's snow on the plate's top edge (season/snowCaps.ts), kept apart from the outline's masks. */
const capped = new WeakMap<Element, string>();
function paintCap(el: HTMLElement, w: number, h: number, radius: number, plateSeed: number): void {
  const size = capFor(el, w, h, currentSeason());
  const seed = (plateSeed % CAP_TAKES) + 1;
  const key = size ? `${w}x${h}/${radius}/${seed}/${size}` : '';
  if ((capped.get(el) ?? '') === key) return;
  capped.set(el, key);
  if (!size) {
    delete el.dataset.cap;
    el.style.removeProperty('--sk-cap');
    el.style.removeProperty('--sk-cap-h');
    return;
  }
  const { css, cap, ready } = capPicture(key, w, h, radius, size, seed);
  if (!cap) {
    delete el.dataset.cap;
    el.style.removeProperty('--sk-cap');
    el.style.removeProperty('--sk-cap-h');
    return;
  }
  // Put on once its picture is decoded: set at once, its shape (the mask) showed in the line's dark
  // colour for a moment before the white snow came (the author, 2026-11-25).
  void ready.then(() => {
    if (capped.get(el) !== key) return;
    el.style.setProperty('--sk-cap', css);
    el.style.setProperty('--sk-cap-h', `${cap}px`);
    el.dataset.cap = '';
  });
}

/** A new stage: every plate on the page puts its snow on (or off). */
function recapAll(): void {
  const sized: [HTMLElement, Size][] = [];
  for (const el of document.querySelectorAll<HTMLElement>('[data-sk="1"]')) {
    const size = measure(el);
    if (size) sized.push([el, size]);
  }
  for (const [el, size] of sized) paintCap(el, size.w, size.h, size.radius, seeds.get(el) ?? 1);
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
    drawAll(batch);
  });
}

const resizes = new ResizeObserver((entries) => {
  for (const entry of entries) later(entry.target as HTMLElement);
});

/** New plates, as drawAll: every read (scrolls itself? its size) before the first write. */
function decorateAll(els: HTMLElement[]): void {
  const fresh = [...new Set(els)].filter((el) => !el.dataset.sk);
  // Fields: their outline is a picture of their own (paintField), redrawn as they change size.
  for (const el of fresh.filter((f) => f.matches(FIELDS))) {
    el.dataset.sk = 'in';
    seeds.set(el, nextSeed++);
    resizes.observe(el);
    paintField(el);
  }
  // A panel that scrolls itself would carry its outline away with the content: an interface plate keeps
  // a plain border, a player's panel its look's plain box (left undecorated).
  const plates = fresh.filter((el) => !el.dataset.sk);
  const scrolls = plates.map((el) => /auto|scroll/.test(getComputedStyle(el).overflowY));
  const kinds = plates.map((el, i) => (el.matches(PANELS) ? (scrolls[i] ? null : 'panel') : scrolls[i] ? 'flat' : '1'));
  // data-sk changes no size (only colours and the pseudo-elements), so these stay true after it is set.
  const sizes = plates.map((el, i) => (kinds[i] === '1' || kinds[i] === 'panel' ? measure(el, kinds[i] === 'panel') : null));
  plates.forEach((el, i) => {
    const kind = kinds[i];
    if (!kind) return;
    if (kind === 'flat') {
      el.dataset.sk = 'flat';
      return;
    }
    decorate(el, kind);
    const size = sizes[i];
    if (size) paint(el, size);
  });
}

function decorate(el: HTMLElement, kind: '1' | 'panel'): void {
  el.dataset.sk = kind;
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
      // Not forgotten but stale: the plain masks go through paint's preload, so the pen's line stays
      // until they are decoded (set at once, the window blinked empty the moment its outline closed).
      drawn.set(el, 'pen');
      if (el.isConnected) draw(el);
    }, PEN_MS);
  }
}

const DRAWN = `${ALL}, ${FIELDS}`;

function collect(root: ParentNode, into: HTMLElement[]): void {
  if (root instanceof HTMLElement && root.matches(DRAWN)) into.push(root);
  for (const el of root.querySelectorAll<HTMLElement>(DRAWN)) into.push(el);
}

function release(root: Element): void {
  const gone = root.matches('[data-sk]') ? [root, ...root.querySelectorAll('[data-sk]')] : [...root.querySelectorAll('[data-sk]')];
  for (const el of gone) resizes.unobserve(el);
}

/**
 * The line "boils" under the mouse, as a drawn cartoon's does: a button cycles through three takes of
 * its own outline, eight times a second, and is still again the moment the pointer leaves. All three
 * are in its masks from the start, side by side (plainMasks), and the boil only moves the strip
 * (--sk-take, sketch.css): a new mask under the pointer showed nothing until Firefox had rasterized it,
 * so the button blinked through its first round of takes before it boiled.
 */
const BOIL = '.btn[data-sk="1"]';
const BOIL_MS = 120;
/** Seeds far apart give unlike takes of the same shape; take 0 is the button's own. */
const BOIL_STEP = 7919;
let boiling: { el: HTMLElement; timer: number } | null = null;

function stopBoil(): void {
  if (!boiling) return;
  const { el, timer } = boiling;
  boiling = null;
  clearInterval(timer);
  el.style.removeProperty('--sk-take');
}

function startBoil(e: PointerEvent): void {
  if (e.pointerType !== 'mouse' || prefersReducedMotion()) return;
  const el = (e.target as Element | null)?.closest?.<HTMLElement>(BOIL);
  if (!el || el === boiling?.el || (el as HTMLButtonElement).disabled) return;
  stopBoil();
  let take = 0;
  const timer = window.setInterval(() => {
    if (!el.isConnected) return stopBoil();
    take = (take + 1) % 3;
    el.style.setProperty('--sk-take', String(take));
  }, BOIL_MS);
  boiling = { el, timer };
}

/** Starts drawing the outlines, now and for everything that appears later. Call once. */
export function installSketchSurfaces(): void {
  document.addEventListener('pointerover', startBoil);
  document.addEventListener('pointerout', (e) => {
    if (boiling && !boiling.el.contains(e.relatedTarget as Node | null)) stopBoil();
  });
  const first: HTMLElement[] = [];
  collect(document, first);
  decorateAll(first);
  new MutationObserver((records) => {
    const found: HTMLElement[] = [];
    for (const r of records) {
      if (r.type === 'attributes') {
        const t = r.target as HTMLElement;
        // A look's line or shadow changed: its panels are cut again (the root can be a panel itself).
        if (r.attributeName === 'data-panel-shape') {
          if (t.matches(PANEL_ROOTS)) for (const el of [t, ...t.querySelectorAll<HTMLElement>(PANELS)]) if (el.dataset.sk === 'panel') later(el);
          continue;
        }
        if (t.matches(DRAWN)) found.push(t);
        continue;
      }
      for (const n of r.removedNodes) if (n instanceof Element) release(n);
      for (const n of r.addedNodes) if (n instanceof HTMLElement && n.isConnected) collect(n, found);
      // A host whose children were swapped (text set on it) keeps its mask: nothing to do.
    }
    decorateAll(found);
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-panel-shape'] });
  // The interface colours live on the page's root: a change of them repaints the fields' outlines.
  new MutationObserver(repaintFields).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
  onCapSeason(recapAll);
  // Webfonts change text widths after first paint; the observer sees the boxes change, this is for the first frame.
  void document.fonts?.ready.then(() => document.querySelectorAll<HTMLElement>('[data-sk="1"]').forEach(later));
}
