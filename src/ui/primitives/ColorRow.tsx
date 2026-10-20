import { useI18n } from '../../i18n';

/** One colour: the ready-made swatches and a last, rainbow one that opens the free picker. */
export function ColorRow(props: { label: string; value: string; swatches: readonly string[]; onChange(v: string): void }) {
  const { t } = useI18n();
  const { value } = props;
  const own = !props.swatches.includes(value);
  return (
    <div className="editor-color-row">
      <span className="small">{props.label}</span>
      <div className="editor-color-swatches">
        {props.swatches.map((c) => (
          <button key={c} type="button" className="swatch" aria-pressed={c === value} aria-label={`${props.label}: ${c}`} style={{ background: c }} onClick={() => props.onChange(c)} />
        ))}
        <label className="swatch swatch-own" data-on={own} title={t('editorColors_own')} style={own ? { background: value } : undefined}>
          <input type="color" aria-label={`${props.label}: ${t('editorColors_own')}`} value={value} onChange={(e) => props.onChange(e.target.value)} />
        </label>
      </div>
    </div>
  );
}
