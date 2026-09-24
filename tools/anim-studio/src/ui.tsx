import { useState, type ReactNode } from 'react';

/** Small dense controls for the studio's dark theme. */

export function NumRow(props: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  /** Typed values may go past the slider, up to these. */
  hardMin?: number;
  hardMax?: number;
  step: number;
  /** The saved value: a dot marks a change, clicking it goes back. */
  saved?: number;
  onChange(v: number): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const changed = props.saved !== undefined && Math.abs(props.saved - props.value) > 1e-9;
  const digits = Math.max(0, Math.ceil(-Math.log10(props.step)));
  const commit = (text: string) => {
    const n = Number(text.replace(',', '.'));
    if (Number.isFinite(n)) props.onChange(Math.min(props.hardMax ?? props.max, Math.max(props.hardMin ?? props.min, n)));
    setDraft(null);
  };
  return (
    <div className="num-row" title={props.hint}>
      <span className="num-label">
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </span>
      <button
        type="button"
        className={`changed-dot${changed ? ' on' : ''}`}
        title={changed ? `Вернуть сохранённое: ${props.saved}` : 'Совпадает с сохранённым'}
        disabled={!changed}
        onClick={() => props.saved !== undefined && props.onChange(props.saved)}
      />
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={Math.min(props.max, Math.max(props.min, props.value))}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <input
        className="num-input"
        inputMode="decimal"
        value={draft ?? props.value.toFixed(digits)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </div>
  );
}

export function Seg<T extends string | number>(props: { value: T; options: readonly { value: T; label: string; title?: string }[]; onChange(v: T): void }) {
  return (
    <div className="seg">
      {props.options.map((o) => (
        <button key={String(o.value)} type="button" title={o.title} className={o.value === props.value ? 'on' : ''} onClick={() => props.onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Check(props: { label: string; checked: boolean; onChange(v: boolean): void; title?: string }) {
  return (
    <label className="check" title={props.title}>
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      {props.label}
    </label>
  );
}

export function Panel(props: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <header>
        <h3>{props.title}</h3>
        {props.right}
      </header>
      {props.children}
    </section>
  );
}

/** A text field that commits on blur or Enter (ids and names). */
export function TextRow(props: { label: string; value: string; onCommit(v: string): void; title?: string; mono?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== props.value) props.onCommit(draft.trim());
    setDraft(null);
  };
  return (
    <label className="text-row" title={props.title}>
      <span>{props.label}</span>
      <input
        className={props.mono ? 'mono' : ''}
        value={draft ?? props.value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </label>
  );
}

export function SelectRow<T extends string>(props: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange(v: T): void }) {
  return (
    <label className="text-row">
      <span>{props.label}</span>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
