import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

/** How far the mouse goes with the button held before a press on a card becomes a drag, px. */
const MOUSE_THRESHOLD = 5;
/** Near the scroll box's top or bottom edge the grid scrolls by itself while dragging, px. */
const EDGE = 36;
/** Fastest auto-scroll, px per frame. */
const EDGE_SPEED = 12;
/** A row is closer than a column: moving up or down a row should take a deliberate move. */
const ROW_WEIGHT = 1.4;

interface Slot {
  x: number;
  y: number;
}
interface Drag {
  from: number;
  to: number;
  /** How far the dragged card is from its own place, px (follows the pointer). */
  dx: number;
  dy: number;
}

/**
 * useDragSort (the editor's object list, the steps of «Логика») for a grid: the dragged card follows
 * the pointer, the cards it passes step aside into their new places, so you see where it lands
 * before letting go. `onMove(from, to)` fires on release.
 *
 * - `rowProps(i)` goes on each card (all in one parent). A mouse drags the whole card once it moves a
 *   few pixels; the click that ends such a drag is swallowed.
 * - `handleProps(i)` goes on a grip inside the card: a finger or pen drags from there at once, while
 *   a swipe elsewhere still scrolls the grid.
 */
export function useGridSort(count: number, onMove: (from: number, to: number) => void, enabled = true) {
  const [drag, setDrag] = useState<Drag | null>(null);
  /** The frame right after a drop: cards jump to their new places without sliding there. */
  const [settling, setSettling] = useState(false);
  const rows = useRef<(HTMLElement | null)[]>([]);
  /** Where each card stood when the drag began, in the scroll box's content coordinates. */
  const slots = useRef<Slot[]>([]);
  const latest = useRef(onMove);
  latest.current = onMove;
  const suppressClick = useRef(false);
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => () => stop.current?.(), []);
  useEffect(() => {
    if (!settling) return;
    const id = requestAnimationFrame(() => setSettling(false));
    return () => cancelAnimationFrame(id);
  }, [settling]);

  const begin = (index: number, e: ReactPointerEvent, immediate: boolean) => {
    if (!enabled || e.button !== 0 || stop.current || count < 2) return;
    const row = rows.current[index];
    const box = row && scrollParent(row);
    if (!row || !box) return;
    const origin = () => {
      const r = box.getBoundingClientRect();
      return { x: r.left - box.scrollLeft, y: r.top - box.scrollTop };
    };
    const o0 = origin();
    const centres = rows.current.slice(0, count).map((el) => {
      const r = el!.getBoundingClientRect();
      return { x: r.left - o0.x + r.width / 2, y: r.top - o0.y + r.height / 2 };
    });
    slots.current = rows.current.slice(0, count).map((el) => {
      const r = el!.getBoundingClientRect();
      return { x: r.left - o0.x, y: r.top - o0.y };
    });
    const start0 = { x: e.clientX - o0.x, y: e.clientY - o0.y };
    let pointer = { x: e.clientX, y: e.clientY };
    let started = immediate;
    let raf = 0;

    const target = (dx: number, dy: number) => {
      const cx = centres[index]!.x + dx;
      const cy = centres[index]!.y + dy;
      let best = index;
      let bestD = Infinity;
      centres.forEach((c, i) => {
        const d = (c.x - cx) ** 2 + ((c.y - cy) * ROW_WEIGHT) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    };
    const offset = () => {
      const o = origin();
      return { dx: pointer.x - o.x - start0.x, dy: pointer.y - o.y - start0.y };
    };
    const place = () => {
      const { dx, dy } = offset();
      setDrag({ from: index, to: target(dx, dy), dx, dy });
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const r = box.getBoundingClientRect();
      const push = pointer.y < r.top + EDGE ? -(r.top + EDGE - pointer.y) : pointer.y > r.bottom - EDGE ? pointer.y - (r.bottom - EDGE) : 0;
      if (!push) return;
      const before = box.scrollTop;
      box.scrollTop += Math.max(-EDGE_SPEED, Math.min(EDGE_SPEED, push / 3));
      if (box.scrollTop !== before) place();
    };
    const start = () => {
      started = true;
      document.body.dataset.dragSort = '';
      raf = requestAnimationFrame(tick);
      place();
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      pointer = { x: ev.clientX, y: ev.clientY };
      if (!started) {
        if (Math.abs(ev.clientY - e.clientY) < MOUSE_THRESHOLD && Math.abs(ev.clientX - e.clientX) < MOUSE_THRESHOLD) return;
        start();
      }
      ev.preventDefault();
      place();
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const was = started;
      const { dx, dy } = offset();
      finish();
      if (!was) return;
      suppressClick.current = ev.type === 'pointerup';
      setTimeout(() => (suppressClick.current = false), 0);
      const to = target(dx, dy);
      setSettling(true);
      if (ev.type === 'pointerup' && to !== index) latest.current(index, to);
    };
    const finish = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      cancelAnimationFrame(raf);
      delete document.body.dataset.dragSort;
      stop.current = null;
      setDrag(null);
    };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    stop.current = finish;
    if (immediate) {
      e.preventDefault();
      start();
    }
  };

  /** Where card `i` is drawn while dragging, relative to its own place. */
  const shift = (i: number): { x: number; y: number } | null => {
    if (!drag) return null;
    if (i === drag.from) return { x: drag.dx, y: drag.dy };
    const s = slots.current;
    const j = drag.from < i && i <= drag.to ? i - 1 : drag.to <= i && i < drag.from ? i + 1 : i;
    if (j === i || !s[i] || !s[j]) return null;
    return { x: s[j]!.x - s[i]!.x, y: s[j]!.y - s[i]!.y };
  };

  const rowProps = (i: number) => {
    const d = shift(i);
    const style: CSSProperties | undefined = d ? { transform: `translate(${d.x}px, ${d.y}px)` } : undefined;
    return {
      ref: (el: HTMLElement | null) => {
        rows.current[i] = el;
      },
      style,
      'data-sort-row': enabled ? '' : undefined,
      'data-sort-dragging': drag?.from === i ? '' : undefined,
      'data-sort-settling': settling ? '' : undefined,
      onPointerDown: (e: ReactPointerEvent) => {
        if (e.pointerType === 'mouse' && !(e.target as HTMLElement).closest('button, a, input')) begin(i, e, false);
      },
      onClickCapture: (e: ReactMouseEvent) => {
        if (!suppressClick.current) return;
        suppressClick.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    };
  };

  const handleProps = (i: number) => ({
    'data-sort-handle': '',
    onPointerDown: (e: ReactPointerEvent) => {
      e.stopPropagation();
      begin(i, e, true);
    },
  });

  return { rowProps, handleProps, dragging: drag !== null };
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll') return p;
  }
  return document.scrollingElement as HTMLElement | null;
}
