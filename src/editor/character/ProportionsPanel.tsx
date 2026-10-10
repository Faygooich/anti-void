import { NAME_MAX_LENGTH, PIXELS_PER_UNIT_RANGE, PROPORTION_LIMITS } from '../../config/character';
import { useI18n, type MessageKey } from '../../i18n';
import { clampProportions, defaultProportions } from '../../model/character';
import type { CharacterProportions } from '../../types/character';
import { Button, Section, Segmented, Slider, TextField } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import type { ArtFacing, CharacterData } from '../../types/character';
import type { CharacterUpdate } from './PartPanel';

const KEYS = Object.keys(PROPORTION_LIMITS) as (keyof CharacterProportions)[];

/** Name + body proportion sliders. Ranges come from config, so nothing can break the body. */
export function ProportionsPanel(props: { character: CharacterData; update: CharacterUpdate }) {
  const { t } = useI18n();
  const { character, update } = props;
  const set = (key: keyof CharacterProportions, v: number) =>
    update((c) => ({ ...c, proportions: clampProportions({ ...c.proportions, [key]: v }) }));
  return (
    <div className="stack">
      <TextField
        label={t('name')}
        value={character.name}
        maxLength={NAME_MAX_LENGTH}
        placeholder={t('namePlaceholder')}
        onChange={(v) => update((c) => ({ ...c, name: v }))}
      />
      <div className="stack-sm">
        <span className="h3 field-label">
          {t('artFacing')}
          <InfoTip id={['artFacingHint']} title={t('artFacing')} />
        </span>
        <Segmented<ArtFacing>
          value={character.artFacing}
          onChange={(artFacing) => update((c) => ({ ...c, artFacing }))}
          options={[
            { value: 'left', label: `← ${t('artFacing_left')}` },
            { value: 'right', label: `${t('artFacing_right')} →` },
          ]}
        />
      </div>
      <div className="row">
        <span className="h3 grow field-label">
          {t('proportions')}
          <InfoTip id="matiaProportions" title={t('proportions')} />
        </span>
        <Button size="sm" variant="ghost" onClick={() => update((c) => ({ ...c, proportions: defaultProportions() }))}>
          {t('reset')}
        </Button>
      </div>
      {KEYS.map((key) => {
        const lim = PROPORTION_LIMITS[key];
        if (key === 'tailSize' && !character.parts.tail.enabled) return null;
        return (
          <Slider
            key={key}
            label={t(`prop_${key}` as MessageKey)}
            value={character.proportions[key]}
            min={lim.min}
            max={lim.max}
            step={lim.step}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => set(key, v)}
          />
        );
      })}
      <Section title={t('advanced')}>
        <Slider
          label={t('pixelsPerUnit')}
          help={['pixelsPerUnitHint']}
          value={character.pixelsPerUnit}
          min={PIXELS_PER_UNIT_RANGE.min}
          max={PIXELS_PER_UNIT_RANGE.max}
          step={10}
          format={(v) => String(v)}
          onChange={(v) => update((c) => ({ ...c, pixelsPerUnit: v }))}
        />
      </Section>
    </div>
  );
}
