import { useEffect, useLayoutEffect, useRef, useState, type FocusEventHandler, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../icons';
import { usePresence } from '../motion/usePresence';

/** The gap between the field and its list, and the margin the list keeps from the screen's edge. */
const GAP = 6;
const MARGIN = 8;
/** The F-keys open windows over a field, as they do over a <select> (every other key stays with the field). */
const isFKey = (e: { code: string }) => /^F\d+$/.test(e.code);

/**
 * A field that is a drawn button with a chevron, and a paper list under it with a tick at the chosen
 * one: the list of «Мои сабспейсы» (menuKit's PickMenu), for every choice in a form. It stands in for the
 * browser's own <select>. The list is drawn over everything (a portal, so a scrolling panel or a
 * window does not cut it), under the button, or above when there is no room, and scrolls inside
 * itself when it is long.
 */
export function Dropdown<T extends string | number>(props: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(v: T): void;
  id?: string;
  className?: string;
  'aria-label'?: string;
  onFocus?: FocusEventHandler<HTMLButtonElement>;
}) {
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  /** Opened from the keyboard: the chosen row takes the focus, so the arrows walk the list. */
  const byKey = useRef(false);
  const current = props.options.find((o) => o.value === props.value);

  const close = (refocus = false) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };
  const pick = (v: T) => {
    if (v !== props.value) props.onChange(v);
    close(true);
  };

  // Under the button, or above it when there is more room there; as wide as the button at least.
  useLayoutEffect(() => {
    if (!presence.mounted) return;
    const place = (e?: Event) => {
      const el = card.current;
      const inner = body.current;
      const anchor = button.current;
      if (!el || !inner || !anchor) return;
      // Its own list scrolling is no reason to move it.
      if (e && el.contains(e.target as Node)) return;
      const a = anchor.getBoundingClientRect();
      // Above an on-screen keyboard, if one is up.
      const vv = window.visualViewport;
      const top = vv?.offsetTop ?? 0;
      const bottom = (vv ? vv.offsetTop + vv.height : innerHeight) - MARGIN;
      // What the list would be with no height limit: its rows plus its own frame.
      const natural = inner.scrollHeight + (el.offsetHeight - inner.clientHeight);
      const below = bottom - a.bottom - GAP;
      const above = a.top - top - MARGIN - GAP;
      const up = natural > below && above > below;
      const height = Math.min(natural, Math.max(up ? above : below, 96));
      const width = el.offsetWidth;
      el.style.maxHeight = `${height}px`;
      el.style.top = `${up ? a.top - GAP - height : a.bottom + GAP}px`;
      el.style.left = `${Math.min(Math.max(MARGIN, a.left), Math.max(MARGIN, innerWidth - width - MARGIN))}px`;
      el.style.minWidth = `${Math.round(a.width)}px`;
      el.style.visibility = 'visible';
    };
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    return () => {
      removeEventListener('resize', place);
      removeEventListener('scroll', place, true);
    };
  }, [presence.mounted]);

  // A press anywhere else closes it, so does Escape (the window under it stays open).
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!card.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close(true);
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !byKey.current) return;
    byKey.current = false;
    const rows = body.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
    const at = [...(rows ?? [])].find((r) => r.getAttribute('aria-selected') === 'true') ?? rows?.[0];
    at?.focus();
  }, [open, presence.mounted]);

  /** The field's own keys: the arrows open the list like a click; every other key stays here, as in a <select>. */
  const fieldKeys = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Escape' || e.key === 'Tab' || isFKey(e)) return;
    e.stopPropagation();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      byKey.current = true;
      setOpen(true);
    }
  };

  const walk = (e: KeyboardEvent) => {
    // What is pressed in the list is the list's own, not the game's or the editor's.
    if (isFKey(e)) return;
    e.stopPropagation();
    if (e.key === 'Tab') return close();
    const rows = [...(body.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? (i + 1) % rows.length : e.key === 'ArrowUp' ? (i + rows.length - 1) % rows.length : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    rows[to]?.focus();
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        id={props.id}
        className={`input dd-btn ${props.className ?? ''}`}
        aria-label={props['aria-label']}
        aria-haspopup="listbox"
        aria-expanded={open}
        onFocus={props.onFocus}
        onKeyDown={fieldKeys}
        onClick={(e) => {
          // A click from the keyboard (Enter, Space) has no pointer: the list takes the focus then.
          byKey.current = e.detail === 0;
          setOpen(!open);
        }}
      >
        <span className="dd-text">{current?.label ?? ''}</span>
        <Icon name="chevron" size={12} className="dd-chev" />
      </button>
      {presence.mounted &&
        createPortal(
          <div ref={card} className={`card menu-pop sub-more-pop dd-pop ${presence.className}`} style={{ visibility: 'hidden' }} onKeyDown={walk}>
            <div ref={body} className="sk-scroll menu-pop-body" role="listbox" aria-label={props['aria-label']}>
              {props.options.map((o) => (
                <button key={o.value} type="button" className="btn btn-sm btn-ghost" role="option" aria-selected={o.value === props.value} onClick={() => pick(o.value)}>
                  {o.label}
                  {o.value === props.value && <Icon name="check" size={13} className="subs-pick-check" />}
                </button>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
