import { useState } from 'react';
import { useI18n } from '../../i18n';
import type { FieldSpec } from '../../interaction/fields';
import type { AssetStore } from '../../storage/AssetStore';
import type { VarValue } from '../../types/interaction';
import { DropZone } from '../../ui/dnd';
import { Button, NumberField, Select, TextField, Toggle } from '../../ui/primitives/controls';
import { pickFile } from '../../utils/download';
import { useAssetUrl } from '../useAssetUrl';

function parseVarValue(text: string): VarValue {
  const t = text.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t !== '' && Number.isFinite(Number(t))) return Number(t);
  return text;
}

function AssetField(props: { label: string; value: string | null; accept: 'image' | 'audio'; assets: AssetStore; onChange(id: string | null): void }) {
  const { t } = useI18n();
  const url = useAssetUrl(props.assets, props.accept === 'image' ? props.value : null);
  const choose = async () => {
    const file = await pickFile(props.accept === 'image' ? 'image/png,image/webp,image/jpeg,image/gif' : 'audio/*');
    if (file) await take(file);
  };
  const take = async (file: File) => {
    const meta = await props.assets.importFile(file, file.name, props.accept);
    props.onChange(meta.id);
  };
  return (
    <div className="field">
      <span>{props.label}</span>
      <DropZone className="row" kinds={[props.accept]} hint={t(props.accept === 'image' ? 'dropImage' : 'dropSound')} onFiles={([f]) => void take(f!)}>
        {props.accept === 'image' && props.value && url && <img src={url} alt="" style={{ width: 28, height: 28, objectFit: 'contain', borderRadius: 6 }} />}
        <span className="small grow muted">{props.value ? props.value.slice(0, 8) : props.accept === 'audio' ? t('defaultSound') : '—'}</span>
        <Button size="sm" onClick={() => void choose()}>
          {t('chooseFile')}
        </Button>
        {props.value && (
          <Button size="sm" variant="ghost" onClick={() => props.onChange(null)}>
            ×
          </Button>
        )}
      </DropZone>
    </div>
  );
}

function VarValueField(props: { label: string; value: VarValue; onChange(v: VarValue): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        className="input"
        value={draft ?? String(props.value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null) props.onChange(parseVarValue(draft));
          setDraft(null);
        }}
      />
    </label>
  );
}

/** A colour; with `auto`, a switch hands the choice back to the default (null). */
export function ColorField(props: { label: string; value: string | null; auto?: string; onChange(v: string | null): void }) {
  const { label, value, auto } = props;
  return (
    <div className="field">
      <span>{label}</span>
      <div className="row">
        {auto && <Toggle label={auto} checked={value === null} onChange={(on) => props.onChange(on ? null : '#ffffff')} />}
        {(value !== null || !auto) && (
          <input type="color" className="color-input" aria-label={label} value={value ?? '#ffffff'} onChange={(e) => props.onChange(e.target.value)} />
        )}
      </div>
    </div>
  );
}

/**
 * Renders one declarative FieldSpec of a trigger/condition/action. Values are read and written
 * by key, so every registry entry gets an editor for free.
 */
export function FieldEditor<T extends object>(props: { spec: FieldSpec<T>; value: T; onChange(next: T): void; assets: AssetStore }) {
  const { t } = useI18n();
  const { spec, value } = props;
  const current = (value as Record<string, unknown>)[spec.key];
  const set = (v: unknown) => props.onChange({ ...value, [spec.key]: v });
  const label = t(spec.label);
  switch (spec.kind) {
    case 'text':
      return <TextField label={label} value={String(current ?? '')} maxLength={spec.maxLength} multiline={spec.multiline} onChange={set} />;
    case 'number':
      return <NumberField label={label} value={Number(current ?? 0)} min={spec.min} max={spec.max} step={spec.step} wide onChange={set} />;
    case 'select':
      return (
        <Select
          label={label}
          value={String(current)}
          options={spec.options.map((o) => ({ value: o.value, label: 'label' in o ? t(o.label) : o.text }))}
          onChange={set}
        />
      );
    case 'boolean':
      return <Toggle label={label} checked={Boolean(current)} onChange={set} />;
    case 'asset':
      return <AssetField label={label} value={(current as string | null) ?? null} accept={spec.accept} assets={props.assets} onChange={set} />;
    case 'varValue':
      return <VarValueField label={label} value={current as VarValue} onChange={set} />;
    case 'color':
      return <ColorField label={label} value={(current as string | null) ?? null} auto={spec.auto ? t(spec.auto) : undefined} onChange={set} />;
  }
}
