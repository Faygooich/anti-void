import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../icons';
import type { HelpRef } from '../../i18n/help';
import { InfoTip } from './InfoTip';
import { Dropdown } from './Dropdown';
import { prefersReducedMotion } from '../motion/spring';
import { evalNumber } from '../../utils/mathExpr';

/** A field's label with its help badge «i», when it has one. */
function Label(props: { text: ReactNode; help?: HelpRef }) {
  if (!props.help) return <span>{props.text}</span>;
  return (
    <span className="field-label">
      {props.text}
      <InfoTip id={props.help} title={typeof props.text === 'string' ? props.text : undefined} />
    </span>
  );
}

type Variant = 'default' | 'primary' | 'accent' | 'ghost';
type Size = 'sm' | 'md' | 'big';

export function Button({
  variant = 'default',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  const cls = ['btn', variant !== 'default' && `btn-${variant}`, size !== 'md' && `btn-${size}`, className].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} {...rest}>
      {children}
      <TouchHit />
    </button>
  );
}

/** An unseen layer that makes a small button on a phone take a finger over 40px (ui/phone.css); nothing elsewhere. */
export function TouchHit() {
  return <i className="ph-hit" aria-hidden="true" />;
}

export function TextField(props: {
  label: string;
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  autoFocus?: boolean;
  help?: HelpRef;
}) {
  // With a badge in the label the field is named by its label alone, not by the badge too, and the
  // label points at the field: else the badge (the first control inside) would take its clicks.
  const name = props.help ? props.label : undefined;
  const id = useId();
  const check = useContext(FieldCheckContext);
  const issues = check ? check(props.value) : [];
  return (
    <label className="field" htmlFor={id}>
      <Label text={props.label} help={props.help} />
      {props.multiline ? (
        <textarea id={id} className="input" aria-label={name} value={props.value} maxLength={props.maxLength} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input
          id={id}
          className="input"
          aria-label={name}
          value={props.value}
          maxLength={props.maxLength}
          placeholder={props.placeholder}
          autoFocus={props.autoFocus}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
      {issues.map((issue) => (
        <small key={issue} className="tiny field-issue">
          {issue}
        </small>
      ))}
    </label>
  );
}

/**
 * What is wrong with a field's words, line by line (the editor's {…} that name nothing): shown
 * under every TextField inside it. None outside the editor.
 */
export const FieldCheckContext = createContext<((text: string) => string[]) | null>(null);

/**
 * Number input that lets people type freely ("1.", "-") and commits a clamped value on blur/Enter.
 */
export function NumberField(props: { label: string; value: number; onChange(v: number): void; min: number; max: number; step: number; wide?: boolean; help?: HelpRef }) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const commit = (text: string) => {
    const n = evalNumber(text);
    if (n !== null) props.onChange(Math.min(props.max, Math.max(props.min, n)));
    setDraft(null);
  };
  return (
    <label className="field" htmlFor={id}>
      <Label text={props.label} help={props.help} />
      <input
        id={id}
        className={props.wide ? 'input' : 'input input-num'}
        aria-label={props.help ? props.label : undefined}
        inputMode="decimal"
        value={draft ?? String(round(props.value, props.step))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const next = props.value + (e.key === 'ArrowUp' ? props.step : -props.step);
            props.onChange(Math.min(props.max, Math.max(props.min, round(next, props.step))));
          }
        }}
      />
    </label>
  );
}

/**
 * A number that may also be a sum in braces: `{Random(1, 5)}`, `{player.pos.x} + 1`. Typed plain, it
 * is the number (sums like `1.5+2` are worked out, clamped); with a «{» in it, it is kept as the
 * words typed, for the game to work out when it is used (and the «{» list opens under it).
 */
export function ExprNumberField(props: { label: string; value: number | string; onChange(v: number | string): void; min: number; max: number; step: number; wide?: boolean; help?: HelpRef }) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const check = useContext(FieldCheckContext);
  const typed = typeof props.value === 'string';
  const shown = draft ?? (typed ? (props.value as string) : String(round(props.value as number, props.step)));
  const issues = check && shown.includes('{') ? check(shown) : [];
  const commit = (text: string) => {
    if (text.includes('{')) {
      if (text.trim() !== props.value) props.onChange(text.trim().slice(0, 120));
    } else {
      const n = evalNumber(text);
      if (n !== null) props.onChange(Math.min(props.max, Math.max(props.min, n)));
    }
    setDraft(null);
  };
  return (
    <label className="field" htmlFor={id}>
      <Label text={props.label} help={props.help} />
      <input
        id={id}
        className={props.wide ? 'input' : 'input input-num'}
        aria-label={props.help ? props.label : undefined}
        data-expr=""
        maxLength={120}
        value={shown}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
          if (!typed && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            const next = (props.value as number) + (e.key === 'ArrowUp' ? props.step : -props.step);
            props.onChange(Math.min(props.max, Math.max(props.min, round(next, props.step))));
          }
        }}
      />
      {issues.map((issue) => (
        <small key={issue} className="tiny field-issue">
          {issue}
        </small>
      ))}
    </label>
  );
}

/** Values are kept to thousandths at least (coordinates in millimetres), finer if the step is. */
const PRECISION = 0.001;

function round(v: number, step: number): number {
  const digits = Math.max(0, Math.min(4, Math.ceil(-Math.log10(Math.min(step, PRECISION)))));
  return Number(v.toFixed(digits));
}

/** A slider's plain readout: up to three decimals, no trailing zeros. */
const plain = (v: number) => String(round(v, PRECISION));

/** First number in a formatted slider label ("−45°", "×1.5", "+12 px") — what the value field edits. */
function numberIn(text: string): number | null {
  const m = text.replace(',', '.').replace('−', '-').match(/-?\d*\.?\d+/);
  return m ? Number(m[0]) : null;
}

/**
 * Range slider whose readout doubles as a number field: type a value in the same units the label shows
 * (degrees, px, percent…) and it commits clamped on blur/Enter; Esc cancels, arrows nudge by one step.
 */
/**
 * Where a range input's thumb stands, 0..1, as `--range-p`: sketch.css stops the ink part of the track at
 * the thumb's edge with it (Firefox paints that part over the thumb, by a share of the track that grows
 * with the value).
 */
export function rangeStyle(value: number, min: number, max: number): CSSProperties {
  return { ['--range-p' as string]: String(max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0) };
}

/** The bare track and thumb every slider on the site is made of (the `Slider` below and the drawing editor's compact ones). */
export function RangeBar(props: { value: number; min: number; max: number; step?: number; onChange(v: number): void; labelledBy?: string; label?: string }) {
  return (
    <input
      type="range"
      aria-labelledby={props.labelledBy}
      aria-label={props.labelledBy ? undefined : props.label}
      min={props.min}
      max={props.max}
      step={props.step}
      value={props.value}
      style={rangeStyle(props.value, props.min, props.max)}
      onChange={(e) => props.onChange(Number(e.target.value))}
    />
  );
}

export function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange(v: number): void;
  format?(v: number): string;
  help?: HelpRef;
  /** What a typed number is divided by (the label shows value × this), when it is not % or °. */
  typedScale?: number;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  // What the field showed on focus: leaving it untouched (or Esc) must not re-commit a rounded value.
  const untouched = useRef<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // Select the bare number right after focus swaps it in, before the next keystroke lands.
  const selectAll = useRef(false);
  useLayoutEffect(() => {
    if (selectAll.current && draft !== null) {
      selectAll.current = false;
      field.current?.select();
    }
  });
  const text = props.format ? props.format(props.value) : plain(props.value);
  // Percent labels show value × 100, so typed numbers are scaled back (other units: typedScale).
  const scale = props.typedScale ?? (text.trim().endsWith('%') ? 100 : 1);
  const clamp = (v: number) => Math.min(props.max, Math.max(props.min, round(v, props.step)));
  const commit = (s: string) => {
    const n = evalNumber(s) ?? numberIn(s);
    if (s !== untouched.current && n !== null && Number.isFinite(n)) props.onChange(clamp(n / scale));
    untouched.current = null;
    setDraft(null);
  };
  return (
    <div className="slider">
      {props.help ? (
        <span className="field-label">
          <span id={id}>{props.label}</span>
          <InfoTip id={props.help} title={props.label} />
        </span>
      ) : (
        <span id={id}>{props.label}</span>
      )}
      <input
        className="slider-value"
        aria-labelledby={id}
        inputMode="decimal"
        value={draft ?? text}
        ref={field}
        onFocus={() => {
          const initial = String(numberIn(text) ?? '');
          untouched.current = initial;
          selectAll.current = true;
          setDraft(initial);
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          const el = e.target as HTMLInputElement;
          if (e.key === 'Enter') el.blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(untouched.current);
            el.value = untouched.current ?? '';
            el.blur();
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const next = clamp(props.value + (e.key === 'ArrowUp' ? props.step : -props.step));
            props.onChange(next);
            const shown = String(numberIn(props.format ? props.format(next) : plain(next)) ?? '');
            untouched.current = shown;
            setDraft(shown);
          }
        }}
      />
      <RangeBar labelledBy={id} min={props.min} max={props.max} step={props.step} value={props.value} onChange={props.onChange} />
    </div>
  );
}

export function Toggle(props: { label: ReactNode; checked: boolean; onChange(v: boolean): void; disabled?: boolean; help?: HelpRef }) {
  const id = useId();
  const knob = useRef<HTMLSpanElement>(null);
  return (
    <label className="toggle" htmlFor={id} style={props.disabled ? { opacity: 0.5 } : undefined}>
      <Label text={props.label} help={props.help} />
      <input
        id={id}
        type="checkbox"
        aria-label={props.help && typeof props.label === 'string' ? props.label : undefined}
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => {
          // On its way the knob squashes like a drop of ink, then rounds again (`scale`, so the slide's
          // own `transform` transition is left alone).
          if (!prefersReducedMotion()) knob.current?.animate([{ scale: '1 1' }, { scale: '1.3 0.78', offset: 0.45 }, { scale: '1 1' }], { duration: 340, easing: 'ease-out' });
          props.onChange(e.target.checked);
        }}
      />
      <span className="track" aria-hidden>
        <span className="knob" ref={knob} />
      </span>
    </label>
  );
}

/** A choice of a few or many: the drawn field and paper list of «Мои сабспейсы» (see Dropdown), not the browser's own <select>. */
export function Select<T extends string>(props: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange(v: T): void; help?: HelpRef; className?: string }) {
  const id = useId();
  return (
    <label className="field" htmlFor={id}>
      <Label text={props.label} help={props.help} />
      <Dropdown<T> id={id} aria-label={props.help ? props.label : undefined} value={props.value} options={props.options} onChange={props.onChange} className={props.className} />
    </label>
  );
}

export function Segmented<T extends string>(props: { value: T; options: readonly { value: T; label: string }[]; onChange(v: T): void; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const labels = props.options.map((o) => o.label).join('\n');
  // The chosen part is one plate that rides over to the button pressed, not a fill that jumps.
  useLayoutEffect(() => {
    const root = ref.current;
    const plate = thumb.current;
    if (!root || !plate) return;
    const place = () => {
      const on = root.querySelector<HTMLElement>('button[aria-pressed="true"]');
      plate.hidden = !on;
      if (!on) return;
      plate.style.width = `${on.offsetWidth}px`;
      plate.style.height = `${on.offsetHeight}px`;
      plate.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
    };
    place();
    // Only a move rides; the first placement must not slide in from the left edge.
    const ready = requestAnimationFrame(() => (plate.dataset.ready = 'true'));
    const resize = new ResizeObserver(place);
    resize.observe(root);
    return () => {
      cancelAnimationFrame(ready);
      resize.disconnect();
    };
  }, [props.value, labels]);
  return (
    <div className={props.className ? `segmented ${props.className}` : 'segmented'} role="group" ref={ref}>
      <span className="segmented-thumb" ref={thumb} aria-hidden />
      {props.options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === props.value} onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Section(props: { title: string; defaultOpen?: boolean; children: ReactNode; right?: ReactNode; help?: HelpRef; onToggle?(open: boolean): void }) {
  const [open, setOpen] = useState(props.defaultOpen ?? false);
  return (
    <div className="section" data-open={open} data-help={props.help}>
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
          props.onToggle?.(!open);
        }}
        aria-expanded={open}
      >
        <span>{props.title}</span>
        <span className="row">
          {props.right}
          <span className="chev"><Icon name="chevron" /></span>
        </span>
      </button>
      {/* Beside the head, not in it: a button inside a button is not allowed. */}
      {props.help && (
        // Wrapped: a bare button here would be styled as the section's head (`.section > button`).
        <span className="section-help">
          <InfoTip id={props.help} title={props.title} />
        </span>
      )}
      <div className="section-body">
        <div>
          <div className="section-inner">{open ? props.children : null}</div>
        </div>
      </div>
    </div>
  );
}

export function Note(props: { tone?: 'warm' | 'calm' | 'error'; children: ReactNode }) {
  const cls = props.tone === 'calm' ? 'note note-calm' : props.tone === 'error' ? 'note note-error' : 'note';
  return <div className={cls}>{props.children}</div>;
}
