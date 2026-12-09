import { useState } from 'react';
import { ValueEdit } from './ValueEdit';
import { useI18n } from '../../i18n';
import { useStore } from '../hooks';
import { Icon } from '../icons';
import { Button, RangeBar, Toggle } from '../primitives/controls';
import { BUILT_IN_ICON, BUILT_IN_PRESETS, DYNAMICS_DEFAULTS, DYNAMICS_FIELDS, isBuiltIn, OWN_PRESET_MAX, PRESET_ICONS, PRESET_NAME_MAX, type BrushDynamics, type PresetIcon } from './dynamics';
import { activePreset, choosePreset, deletePreset, drawSettings, renamePreset, savePreset, setBrushDynamics } from './settings';

type Slider = Exclude<keyof BrushDynamics, 'fakePressure'>;

/**
 * The settings of a brush (the same for every one and the eraser): how its line tapers at the ends,
 * how thin it may get, how it answers the pressure and the speed, the fake pressure for a mouse and a
 * finger, and its edge and dabs (all hard and whole: a solid line). Each value 0…100 %. `reset` puts a ready one back as it comes.
 */
function DynamicsFields(props: { which: 'brush' | 'eraser'; d: BrushDynamics; reset: BrushDynamics | null }) {
  const { t } = useI18n();
  const { d, reset } = props;
  const same = !reset || (Object.keys(reset) as (keyof BrushDynamics)[]).every((k) => reset[k] === d[k]);
  return (
    <div className="stack-sm draw-brush-panel">
      {reset && (
        <div className="row">
          <Button size="sm" variant="ghost" disabled={same} onClick={() => setBrushDynamics(props.which, null)}>
            {t('drawDynReset')}
          </Button>
        </div>
      )}
      {DYNAMICS_FIELDS.map((f) =>
        f === 'fakePressure' ? (
          <Toggle key={f} label={t('drawDyn_fakePressure')} checked={d.fakePressure} onChange={(fakePressure) => setBrushDynamics(props.which, { fakePressure })} />
        ) : (
          <label key={f} className="draw-slider draw-brush-slider">
            <span className="tiny muted">{t(`drawDyn_${f as Slider}`)}</span>
            <RangeBar label={t(`drawDyn_${f as Slider}`)} min={f === 'spacing' ? 5 : 0} max={100} value={Math.round(d[f as Slider] * 100)} onChange={(v) => setBrushDynamics(props.which, { [f]: v / 100 })} />
            <ValueEdit className="tiny draw-value" label={t(`drawDyn_${f as Slider}`)} min={f === 'spacing' ? 5 : 0} max={100} value={Math.round(d[f as Slider] * 100)} onChange={(v) => setBrushDynamics(props.which, { [f]: v / 100 })} />
          </label>
        ),
      )}
    </div>
  );
}

/**
 * The card the brush's circle opens. For «Кисть»: its presets (the ready ones and one's own; pick
 * one, rename or delete one's own), «Настройки» of the one in use, and «Сохранить как...» to keep
 * it under a name. For the eraser: its settings alone.
 */
export function BrushCard(props: { which: 'brush' | 'eraser' }) {
  const { t } = useI18n();
  const s = useStore(drawSettings);
  const [settingsOpen, setSettingsOpen] = useState(props.which === 'eraser');
  /** The name field open: for a new preset (`id` null) or renaming one, with the icon chosen. */
  const [naming, setNaming] = useState<{ id: string | null; name: string; icon: PresetIcon } | null>(null);
  if (props.which === 'eraser') return <DynamicsFields which="eraser" d={s.dynamics.eraser} reset={DYNAMICS_DEFAULTS.eraser} />;

  const active = activePreset(s);
  const nameOf = (id: string) => (isBuiltIn(id) ? t(`drawTool_${id}`) : (s.ownPresets.find((p) => p.id === id)?.name ?? ''));
  const iconOf = (id: string): PresetIcon => (isBuiltIn(id) ? BUILT_IN_ICON[id] : (s.ownPresets.find((p) => p.id === id)?.icon ?? 'crayon'));
  const full = s.ownPresets.length >= OWN_PRESET_MAX;
  const finishNaming = () => {
    if (!naming) return;
    if (naming.id) renamePreset(naming.id, naming.name, naming.icon);
    else savePreset(naming.name, naming.icon);
    setNaming(null);
  };
  const nameField = (
    <form
      className="row draw-preset-naming"
      onSubmit={(e) => {
        e.preventDefault();
        finishNaming();
      }}
    >
      <Button
        size="sm"
        variant="ghost"
        type="button"
        className="btn-icon draw-preset-icon"
        title={t('drawPresetIcon')}
        aria-label={t('drawPresetIcon')}
        onClick={() => setNaming((n) => n && { ...n, icon: PRESET_ICONS[(PRESET_ICONS.indexOf(n.icon) + 1) % PRESET_ICONS.length]! })}
      >
        <Icon name={naming?.icon ?? 'crayon'} />
      </Button>
      <span className="draw-preset-field grow">
        <input
          aria-label={t('drawPresetName')}
          maxLength={PRESET_NAME_MAX}
          autoFocus
          value={naming?.name ?? ''}
          onChange={(e) => setNaming((n) => n && { ...n, name: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setNaming(null);
            }
          }}
        />
      </span>
      <Button size="sm" type="submit" disabled={!naming?.name.trim()}>
        {t('drawPresetSave')}
      </Button>
    </form>
  );

  return (
    <div className="stack-sm draw-presets">
      <div className="draw-preset-list" role="listbox" aria-label={t('drawPresets')}>
        {[...BUILT_IN_PRESETS, ...s.ownPresets.map((p) => p.id)].map((id) => {
          const own = !isBuiltIn(id);
          if (naming?.id === id) return <div key={id}>{nameField}</div>;
          return (
            <div key={id} className="draw-preset" data-own={own || undefined}>
              <button type="button" role="option" className="draw-preset-pick" aria-selected={s.preset === id} onClick={() => choosePreset(id)}>
                <Icon name={iconOf(id)} />
                <span className="draw-preset-name">{nameOf(id)}</span>
              </button>
              {own && (
                <>
                  <Button size="sm" variant="ghost" className="btn-icon" title={t('drawPresetRename')} aria-label={`${t('drawPresetRename')}: ${nameOf(id)}`} onClick={() => setNaming({ id, name: nameOf(id), icon: iconOf(id) })}>
                    <Icon name="edit" />
                  </Button>
                  <Button size="sm" variant="ghost" className="btn-icon btn-quiet-danger" title={t('drawPresetDelete')} aria-label={`${t('drawPresetDelete')}: ${nameOf(id)}`} onClick={() => deletePreset(id)}>
                    <Icon name="trash" />
                  </Button>
                </>
              )}
            </div>
          );
        })}
      </div>
      {naming && !naming.id && nameField}
      <div className="row draw-preset-actions">
        <Button size="sm" variant="ghost" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>
          <Icon name="settings" />
          {t('drawPresetSettings')}
        </Button>
        <span className="grow" />
        <Button size="sm" variant="ghost" disabled={full || !!naming} title={full ? t('drawPresetLimit', { max: OWN_PRESET_MAX }) : undefined} onClick={() => setNaming({ id: null, name: t('drawPresetNameNew', { n: s.ownPresets.length + 1 }), icon: active.icon })}>
          {t('drawPresetSaveAs')}
        </Button>
      </div>
      {settingsOpen && (
        <div className="stack-sm draw-preset-settings">
          <DynamicsFields which="brush" d={active.dynamics} reset={isBuiltIn(active.id) ? DYNAMICS_DEFAULTS[active.id] : null} />
        </div>
      )}
    </div>
  );
}
