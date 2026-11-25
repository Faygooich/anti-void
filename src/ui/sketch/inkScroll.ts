/**
 * A scrollbar drawn like the rest of the interface: a dashed pencil track and an ink stroke for the
 * thumb, inside the plate, instead of the system's grey bar. The wheel, the keyboard and a finger scroll
 * as before (the box is still `overflow: auto`, only its own bar is hidden in sketch.css); the stroke
 * can be dragged with the mouse. The rail is laid over the box from
 * its positioned ancestor (the plate), so the box's own layout and React's children stay untouched.
 */
/** Every vertically scrolling list of the game; scrollbars.css hides the native bar on the same ones. */
const SCROLLERS = '.sk-scroll, .dialog-body, .chat-log, .scroll, .admin-console-out, .bcollection, .bshelf, .logic-window-body, .npc-sheet-body, .ach-list, .action-picker-list, .logic-log-list, .wl-controls, .live-vars-list, .pf-sticker-archive, .tab-list-rows';
/** The profile scrolls with no bar at all (its bottom edge fades out instead). */
const SKIP = '.dialog:has(.profile-close) > .dialog-body';

const NS = 'http://www.w3.org/2000/svg';
/** Gap between the stroke and the box's right edge, and the stroke's ends and the box's edges, px. */
const EDGE = 3;
/**
 * A box that is the plate itself (a window's body, the chat's log) has its right edge on the drawn outline:
 * the stroke stands in from it, in the padding, as in a list inside a card, not on the line.
 */
const edgeOf = (box: HTMLElement) => (box.matches('.dialog-body') ? 14 : box.matches('.chat-log') ? 8 : EDGE);
const END = 6;
const MIN_THUMB = 28;

/** A vertical pen line from y0 to y1 at x, wandering a little; `seed` picks the wander. */
export function penLine(x: number, y0: number, y1: number, seed: number): string {
  const ph = (seed * 2.399) % (Math.PI * 2);
  const ph2 = (seed * 1.618) % (Math.PI * 2);
  const steps = Math.max(2, Math.round((y1 - y0) / 6));
  let d = '';
  for (let i = 0; i <= steps; i++) {
    const y = y0 + ((y1 - y0) * i) / steps;
    const dx = Math.sin(y / 17 + ph) * 0.6 + Math.sin(y / 5.3 + ph2) * 0.25;
    d += `${i ? 'L' : 'M'}${(x + dx).toFixed(2)} ${y.toFixed(2)}`;
  }
  return d;
}

interface Rail {
  svg: SVGSVGElement;
  sizes: ResizeObserver;
  kids: MutationObserver;
  draw(): void;
}

const rails = new WeakMap<HTMLElement, Rail>();
const live = new Set<HTMLElement>();

function attach(box: HTMLElement): void {
  if (rails.has(box) || box.matches(SKIP)) return;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'ink-rail');
  svg.setAttribute('aria-hidden', 'true');
  const track = document.createElementNS(NS, 'path');
  track.setAttribute('class', 'ink-rail-track');
  const thumb = document.createElementNS(NS, 'path');
  thumb.setAttribute('class', 'ink-rail-thumb');
  // A wide invisible copy of the stroke takes the pointer: a 3px line is too thin to grab.
  const grip = document.createElementNS(NS, 'path');
  grip.setAttribute('class', 'ink-rail-grip');
  svg.append(track, thumb, grip);
  // Where the thumb starts on the track and how tall it is, for dragging.
  let geo = { top: 0, len: 0, span: 0 };

  const draw = () => {
    if (!box.isConnected) return detach(box);
    const host = box.offsetParent as HTMLElement | null;
    const room = box.scrollHeight - box.clientHeight;
    if (!host || room <= 1 || box.clientHeight < 40) {
      svg.style.display = 'none';
      return;
    }
    if (svg.parentNode !== host) host.appendChild(svg);
    svg.style.display = '';
    const b = box.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const x = b.right - h.left - edgeOf(box) - host.clientLeft;
    const y = b.top - h.top - host.clientTop;
    const span = box.clientHeight - END * 2;
    const len = Math.max(MIN_THUMB, (span * box.clientHeight) / box.scrollHeight);
    const top = ((span - len) * box.scrollTop) / room;
    svg.style.left = `${x - 6}px`;
    svg.style.top = `${y}px`;
    svg.style.height = `${box.clientHeight}px`;
    svg.setAttribute('viewBox', `0 0 12 ${box.clientHeight}`);
    track.setAttribute('d', penLine(6, END, END + span, 7));
    // The stroke is redrawn a little differently as it moves, like a line drawn again by hand.
    const d = penLine(6, END + top + 2, END + top + len - 2, Math.round(top / 14));
    thumb.setAttribute('d', d);
    grip.setAttribute('d', d);
    geo = { top, len, span };
  };

  // Drag the stroke (the wheel, the keys and a finger scroll the box itself, as always).
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const startTop = box.scrollTop;
    const k = (box.scrollHeight - box.clientHeight) / Math.max(1, geo.span - geo.len);
    const move = (ev: PointerEvent) => {
      box.scrollTop = startTop + (ev.clientY - startY) * k;
    };
    const up = () => {
      svg.removeAttribute('data-dragging');
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
    };
    svg.setAttribute('data-dragging', '');
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });

  box.addEventListener('scroll', draw, { passive: true });
  // The content changes height without the box changing its own (a section opens): watch the children too.
  const sizes = new ResizeObserver(draw);
  const watchKids = () => {
    sizes.disconnect();
    sizes.observe(box);
    for (const c of box.children) sizes.observe(c);
  };
  const kids = new MutationObserver(() => {
    watchKids();
    draw();
  });
  kids.observe(box, { childList: true });
  watchKids();
  rails.set(box, { svg, sizes, kids, draw });
  live.add(box);
  draw();
}

function detach(box: HTMLElement): void {
  const r = rails.get(box);
  if (!r) return;
  r.sizes.disconnect();
  r.kids.disconnect();
  r.svg.remove();
  rails.delete(box);
  live.delete(box);
}

function scan(root: ParentNode): void {
  if (root instanceof HTMLElement && root.matches(SCROLLERS)) attach(root);
  for (const el of root.querySelectorAll<HTMLElement>(SCROLLERS)) attach(el);
}

/** Starts drawing the scrollbars, now and for every scrolling box that appears later. Call once. */
export function installInkScroll(): void {
  scan(document);
  let frame = 0;
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') {
        // A plate got its outline (data-sk) a frame later: the boxes inside it qualify now.
        if (r.target instanceof HTMLElement) scan(r.target);
        continue;
      }
      for (const n of r.addedNodes) if (n instanceof HTMLElement) scan(n);
    }
    // Boxes that left the page, and boxes that moved (a window opened beside them), in one frame.
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      for (const box of [...live]) rails.get(box)?.draw();
    });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-sk'] });
  window.addEventListener('resize', () => {
    for (const box of live) rails.get(box)?.draw();
  });
}
