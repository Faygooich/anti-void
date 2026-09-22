import { useId, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

type Variant = 'default' | 'primary' | 'accent' | 'ghost';
type Size = 'sm' | 'md' | 'big';

export function Button({
  variant = 'default',
  size = 'md',
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  const cls = ['btn', variant !== 'default' && `btn-${variant}`, size !== 'md' && `btn-${size}`, className].filter(Boolean).join(' ');
  return <button type="button" className={cls} {...rest} />;
}

export function TextField(props: {
  label: string;
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.multiline ? (
        <textarea className="input" value={props.value} maxLength={props.maxLength} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input
          className="input"
          value={props.value}
          maxLength={props.maxLength}
          placeholder={props.placeholder}
          autoFocus={props.autoFocus}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </label>
  );
}

/**
 * Number input that lets people type freely ("1.", "-") and commits a clamped value on blur/Enter.
 */
export function NumberField(props: { label: string; value: number; onChange(v: number): void; min: number; max: number; step: number; wide?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string) => {
    const n = Number(text.replace(',', '.'));
    if (Number.isFinite(n)) props.onChange(Math.min(props.max, Math.max(props.min, n)));
    setDraft(null);
  };
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        className={props.wide ? 'input' : 'input input-num'}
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

function round(v: number, step: number): number {
  const digits = Math.max(0, Math.min(4, Math.ceil(-Math.log10(step))));
  return Number(v.toFixed(digits));
}

export function Slider(props: { label: string; value: number; min: number; max: number; step: number; onChange(v: number): void; format?(v: number): string }) {
  const id = useId();
  return (
    <div className="slider">
      <span id={id}>{props.label}</span>
      <output>{props.format ? props.format(props.value) : props.value.toFixed(2)}</output>
      <input
        type="range"
        aria-labelledby={id}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function Toggle(props: { label: ReactNode; checked: boolean; onChange(v: boolean): void; disabled?: boolean }) {
  return (
    <label className="toggle" style={props.disabled ? { opacity: 0.5 } : undefined}>
      <span>{props.label}</span>
      <input type="checkbox" checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="track" aria-hidden />
    </label>
  );
}

export function Select<T extends string>(props: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange(v: T): void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <select className="input" value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Segmented<T extends string>(props: { value: T; options: readonly { value: T; label: string }[]; onChange(v: T): void }) {
  return (
    <div className="segmented" role="group">
      {props.options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === props.value} onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Section(props: { title: string; defaultOpen?: boolean; children: ReactNode; right?: ReactNode }) {
  const [open, setOpen] = useState(props.defaultOpen ?? false);
  return (
    <div className="section" data-open={open}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{props.title}</span>
        <span className="row">
          {props.right}
          <span className="chev">›</span>
        </span>
      </button>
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
