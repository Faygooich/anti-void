import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../primitives/controls';
import { Icon } from '../icons';
import { usePresence } from '../motion/usePresence';
import { prefersReducedMotion } from '../motion/spring';

/* What «Сабспейсы» and «Мои Матии» share: the drawn pick lists, the grid button's picture, cards that
   are controls, the search's marks. */

/** The part of a text that matches the search, marked. */
export function highlight(text: string, q: string): ReactNode {
  if (!q) return text;
  const i = text.toLowerCase().indexOf(q);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

/** A small menu under its button: it closes on a click away from it and on Escape. */
export function usePopup<T extends HTMLElement>() {
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  const root = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('pointerdown', away);
    addEventListener('keydown', esc);
    return () => {
      removeEventListener('pointerdown', away);
      removeEventListener('keydown', esc);
    };
  }, [open]);
  const run = (f: () => void) => () => {
    setOpen(false);
    f();
  };
  return { open, setOpen, presence, root, run };
}

/** A choice of a few: a drawn button with a drawn list, like «⋯», not the browser's own dropdown (the order, the grid). */
export function PickMenu<T extends string | number>(props: { label: string; value: T; options: readonly { value: T; label: string }[]; button: ReactNode; className?: string; onChange(v: T): void }) {
  const { open, setOpen, presence, root, run } = usePopup<HTMLDivElement>();
  return (
    <div ref={root} className={`subs-pick ${props.className ?? ''}`}>
      <Button size="sm" className="subs-pick-btn" aria-label={props.label} title={props.label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {props.button}
        <Icon name="chevron" size={12} className="subs-pick-chev" />
      </Button>
      {presence.mounted && (
        <div className={`card menu-pop sub-more-pop sub-more-down subs-pick-pop ${presence.className}`} role="menu" aria-label={props.label}>
          {props.options.map((o) => (
            <Button key={o.value} size="sm" variant="ghost" role="menuitemradio" aria-checked={o.value === props.value} onClick={run(() => props.onChange(o.value))}>
              {o.label}
              {o.value === props.value && <Icon name="check" size={13} className="subs-pick-check" />}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The grid button's picture: four little cards two over two, or three lines for «Список». */
export function ColsGlyph(props: { list: boolean }) {
  return (
    <svg className="subs-cols-glyph" width={15} height={15} viewBox="0 0 16 16" aria-hidden>
      {props.list
        ? [2, 6.25, 10.5].map((y) => <rect key={y} x={1.5} y={y} width={13} height={3.5} rx={1.4} />)
        : [
            [1.5, 1.5],
            [9, 1.5],
            [1.5, 9],
            [9, 9],
          ].map(([x, y]) => <rect key={`${x}-${y}`} x={x} y={y} width={5.5} height={5.5} rx={1.6} />)}
    </svg>
  );
}

/** A chosen card or row half under the edge of the list (a low window, a phone on its side) comes all into view, its «Играть» too. */
export const bringIn = (el: HTMLElement) => el.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });

/** A card that is a control (it holds buttons, so it can't be a <button>): Enter and Space press it. */
export const pressKeys = (press: () => void) => (e: KeyboardEvent) => {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    press();
  }
};

/** A setting kept in this browser only (a private window: it just isn't kept). */
export function loadPref<T>(key: string, ok: (v: string) => T | undefined, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : (ok(v) ?? fallback);
  } catch {
    return fallback;
  }
}
export function savePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A private window: the menu works without it.
  }
}
