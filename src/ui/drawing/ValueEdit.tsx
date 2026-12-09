import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { evalNumber } from '../../utils/mathExpr';

/**
 * The number beside a slider of the drawing editor, typed into straight away: the same text in the same
 * place (no field around it), a click puts the caret in, Enter or leaving takes the number, Esc puts the old
 * one back. Sums work as in number fields («50+10»). The value is clamped to the slider's ends.
 */
export function ValueEdit(props: { value: number; min: number; max: number; onChange(v: number): void; suffix?: string; className?: string; label?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = `${props.value}${props.suffix ?? ''}`;
  // While the caret is in, React leaves the text alone (it is the player's); otherwise it follows the value.
  useLayoutEffect(() => {
    const e = el.current;
    if (e && document.activeElement !== e && e.textContent !== shown) e.textContent = shown;
  });
  const commit = () => {
    const e = el.current;
    if (!e) return;
    const s = (e.textContent ?? '').replace(props.suffix ?? '\u0000', '').replace(',', '.').trim();
    const n = evalNumber(s) ?? (s && Number.isFinite(Number(s)) ? Number(s) : null);
    if (n !== null && Number.isFinite(n)) {
      const v = Math.min(props.max, Math.max(props.min, Math.round(n)));
      if (v !== props.value) props.onChange(v);
      e.textContent = `${v}${props.suffix ?? ''}`;
    } else e.textContent = shown;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    // The editor's own keys (B, E, [ ], Ctrl+Z...) stay out while typing here.
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      el.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (el.current) el.current.textContent = shown;
      el.current?.blur();
    }
  };
  return (
    <span
      ref={el}
      className={`${props.className ?? ''} draw-value-edit`}
      contentEditable
      role="textbox"
      inputMode="decimal"
      spellCheck={false}
      aria-label={props.label}
      // Inside a <label>: the click is the number's, not the slider's.
      onClick={(e) => e.preventDefault()}
      onFocus={() => {
        // The whole number picked, so typing replaces it.
        const r = document.createRange();
        r.selectNodeContents(el.current!);
        const s = window.getSelection();
        s?.removeAllRanges();
        s?.addRange(r);
      }}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}
