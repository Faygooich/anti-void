import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { Button } from '../primitives/controls';
import { hexToHsv, hsvToHex, parseHex, type Hsv } from './color';

/** Follows one pointer from a press on `el` to its release, as shares (0…1) of the element's box. */
function drag(e: React.PointerEvent<HTMLElement>, onMove: (u: number, v: number) => void, onDone: () => void): void {
  const el = e.currentTarget;
  try {
    el.setPointerCapture(e.pointerId);
  } catch {
    // A pointer the browser doesn't track: follow it without capture.
  }
  const at = (ev: PointerEvent | React.PointerEvent) => {
    const r = el.getBoundingClientRect();
    onMove(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)));
  };
  at(e);
  const move = (ev: PointerEvent) => ev.pointerId === e.pointerId && at(ev);
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    onDone();
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

/**
 * Any colour: a square of saturation (across) and brightness (down), a strip of hues and a
 * #hex field. `onChange` follows every move; `onPick` says the colour was chosen (the pointer
 * lifted, or a valid hex was typed) — that is when it joins the recent colours.
 */
/** `inline`: laid in a panel (the PC's dock), not a menu - no «Готово», nothing to close. */
export function ColorPicker(props: { color: string; onChange(hex: string): void; onPick(hex: string): void; onClose(): void; inline?: boolean }) {
  const { t } = useI18n();
  // Kept as HSV, so a hue survives dragging the square to black or grey.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(props.color));
  const [text, setText] = useState(props.color);
  const hex = hsvToHex(hsv);
  const own = useRef(hex);
  // A colour chosen elsewhere (a swatch, the pipette) moves the picker to it.
  useEffect(() => {
    if (props.color === own.current) return;
    own.current = props.color;
    setHsv(hexToHsv(props.color));
    setText(props.color);
  }, [props.color]);

  const set = (next: Hsv) => {
    const h = hsvToHex(next);
    own.current = h;
    setHsv(next);
    setText(h);
    props.onChange(h);
  };
  const pick = () => props.onPick(own.current);

  return (
    <div className={props.inline ? 'draw-picker draw-picker-inline' : 'draw-picker'}>
      <div
        className="draw-picker-sv"
        style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)`, ['--hue' as string]: `hsl(${hsv.h} 100% 50%)` }}
        onPointerDown={(e) => {
          e.preventDefault();
          drag(e, (u, v) => set({ ...hsv, s: u, v: 1 - v }), pick);
        }}
      >
        <span className="draw-picker-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex, ['--knob' as string]: hex }} />
      </div>
      <div
        className="draw-picker-hue"
        onPointerDown={(e) => {
          e.preventDefault();
          drag(e, (u) => set({ ...hsv, h: u * 359.9 }), pick);
        }}
      >
        <span className="draw-picker-knob" style={{ left: `${(hsv.h / 360) * 100}%`, top: '50%', background: `hsl(${hsv.h} 100% 50%)`, ['--knob' as string]: `hsl(${hsv.h} 100% 50%)` }} />
      </div>
      <div className="row" style={{ gap: 8 }}>
        <span className="draw-picker-now" style={{ background: hex, ['--sw' as string]: hex }} aria-hidden />
        <input
          className="input draw-picker-hex"
          value={text}
          maxLength={7}
          spellCheck={false}
          aria-label={t('drawHex')}
          onChange={(e) => {
            setText(e.target.value);
            const parsed = parseHex(e.target.value);
            if (!parsed) return;
            own.current = parsed;
            setHsv(hexToHsv(parsed));
            props.onChange(parsed);
          }}
          onBlur={() => {
            const parsed = parseHex(text);
            setText(parsed ?? own.current);
            if (parsed) props.onPick(parsed);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') {
              // The menu closes, not the dialog under it.
              e.stopPropagation();
              props.onClose();
            }
          }}
        />
        <span className="grow" />
        {!props.inline && (
          <Button size="sm" variant="ghost" onClick={props.onClose}>
            {t('done')}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * The colour menu floating by the button that opened it (below it, or above when there's no room),
 * over everything. A press anywhere else or Esc closes it.
 */
export function ColorPopover(props: { anchor: HTMLElement; color: string; onChange(hex: string): void; onPick(hex: string): void; onClose(): void }) {
  return (
    <DrawPopover anchor={props.anchor} onClose={props.onClose}>
      <ColorPicker color={props.color} onChange={props.onChange} onPick={props.onPick} onClose={props.onClose} />
    </DrawPopover>
  );
}

/** A card floating by the button that opened it (below it, or above when there's no room), over everything; a press elsewhere closes it. */
export function DrawPopover(props: { anchor: HTMLElement; onClose(): void; className?: string; label?: string; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const { anchor } = props;

  useLayoutEffect(() => {
    const place = () => {
      const el = card.current;
      if (!el) return;
      const a = anchor.getBoundingClientRect();
      const c = el.getBoundingClientRect();
      const m = 8;
      // Above an on-screen keyboard, if one is up.
      const vv = window.visualViewport;
      const bottom = (vv ? vv.offsetTop + vv.height : innerHeight) - m;
      let top = a.bottom + m;
      if (top + c.height > bottom) top = Math.max(m, a.top - m - c.height);
      const left = Math.min(Math.max(m, a.left + a.width / 2 - c.width / 2), innerWidth - c.width - m);
      setPos({ left, top });
    };
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    return () => {
      removeEventListener('resize', place);
      removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (card.current?.contains(t) || anchor.contains(t)) return;
      // Its own menus and questions, portaled out of it (a dropdown's list, «Изменить размер?»), are not outside.
      if (t instanceof Element && t.closest('.dd-pop, [role="alertdialog"], .draw-popover')) return;
      onClose.current();
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [anchor]);

  return createPortal(
    <div ref={card} className={`card draw-popover float-in${props.className ? ` ${props.className}` : ''}`} role={props.label ? 'dialog' : undefined} aria-label={props.label} style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}>
      {props.children}
    </div>,
    document.body,
  );
}
