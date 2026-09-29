import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

/** How far the mouse goes with the button held before a press on a row becomes a drag, px. */
const MOUSE_THRESHOLD = 5;
/** Near the scroll box's top or bottom edge the list scrolls by itself while dragging, px. */
const EDGE = 36;
/** Fastest auto-scroll, px per frame. */
const EDGE_SPEED = 12;

interface Drag {
  from: number;
  to: number;
  /** How far the dragged row is from its own place, px (follows the pointer). */
  dy: number;
  /** Height of the dragged row plus the gap to the next one: how far the others step aside. */
  step: number;
}

/**
 * Reordering a vertical list by dragging a row, with the mouse or a finger. The dragged row follows
 * the pointer and the rows it passes step aside, so you see where it lands before letting go.
 * `onMove(from, to)` fires on release.
 *
 * - `rowProps(i)` goes on each row (the row's own element, all rows in one parent). A mouse drags
 *   the whole row once it moves a few pixels; the click that ends such a drag is swallowed.
 * - `handleProps(i)` goes on a grip inside the row: a finger or pen drags from there at once,
 *   while a swipe elsewhere on the row still scrolls the list.
 */
export function useDragSort(count: number, onMove: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  /** The frame right after a drop: rows jump to their new places without sliding there. */
  const [settling, setSettling] = useState(false);
  const rows = useRef<(HTMLElement | null)[]>([]);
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
    if (e.button !== 0 || stop.current || count < 2) return;
    const row = rows.current[index];
    const box = row && scrollParent(row);
    if (!row || !box) return;
    // Places at the start, in the scroll box's content coordinates (the box may scroll meanwhile).
    const boxTop = () => box.getBoundingClientRect().top;
    const origin = boxTop() - box.scrollTop;
    const mids = rows.current.slice(0, count).map((el) => {
      const r = el!.getBoundingClientRect();
      return r.top - origin + r.height / 2;
    });
    const own = row.getBoundingClientRect();
    const next = rows.current[index + 1] ?? rows.current[index - 1];
    const gap = next ? Math.abs(next.getBoundingClientRect().top - own.top) - own.height : 0;
    const step = own.height + Math.max(0, gap);
    const startY = e.clientY - origin;
    let pointerY = e.clientY;
    let started = immediate;
    let raf = 0;

    const target = (dy: number) => {
      const mid = mids[index]! + dy;
      let to = index;
      while (to < count - 1 && mid > mids[to + 1]!) to++;
      while (to > 0 && mid < mids[to - 1]!) to--;
      return to;
    };
    const place = () => {
      const dy = pointerY - (boxTop() - box.scrollTop) - startY;
      setDrag({ from: index, to: target(dy), dy, step });
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const r = box.getBoundingClientRect();
      const push = pointerY < r.top + EDGE ? -(r.top + EDGE - pointerY) : pointerY > r.bottom - EDGE ? pointerY - (r.bottom - EDGE) : 0;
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
      pointerY = ev.clientY;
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
      const dy = pointerY - (boxTop() - box.scrollTop) - startY;
      finish();
      if (!was) return;
      suppressClick.current = ev.type === 'pointerup';
      setTimeout(() => (suppressClick.current = false), 0);
      const to = target(dy);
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

  const shift = (i: number): number => {
    if (!drag) return 0;
    if (i === drag.from) return drag.dy;
    if (drag.from < i && i <= drag.to) return -drag.step;
    if (drag.to <= i && i < drag.from) return drag.step;
    return 0;
  };

  const rowProps = (i: number) => {
    const dy = shift(i);
    const style: CSSProperties | undefined = dy ? { transform: `translateY(${dy}px)` } : undefined;
    return {
      ref: (el: HTMLElement | null) => {
        rows.current[i] = el;
      },
      style,
      'data-sort-row': '',
      'data-sort-dragging': drag?.from === i ? '' : undefined,
      'data-sort-settling': settling ? '' : undefined,
      onPointerDown: (e: ReactPointerEvent) => {
        if (e.pointerType === 'mouse') begin(i, e, false);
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
