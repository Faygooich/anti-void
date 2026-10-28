import { ANCHOR_RANGE, NAME_MAX_LENGTH, PART_SCALE_RANGE, PIXELS_PER_UNIT_RANGE, PROPORTION_LIMITS, UNLOCKED_PROPORTION_RANGE } from '../../config/character';
import { useI18n, type MessageKey } from '../../i18n';
import { clampProportions, defaultProportions } from '../../model/character';
import type { CharacterProportions } from '../../types/character';
import { Icon } from '../../ui/icons';
import { Button, Section, Segmented, Slider, TextField } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import type { ArtFacing, BodyPartData, BodyPartId, CharacterData } from '../../types/character';
import { clamp } from '../../utils/timing';
import type { CharacterUpdate } from './PartPanel';

const KEYS = Object.keys(PROPORTION_LIMITS) as (keyof CharacterProportions)[];

const inside = (p: { x: number; y: number }) => ({ x: clamp(p.x, ANCHOR_RANGE.min, ANCHOR_RANGE.max), y: clamp(p.y, ANCHOR_RANGE.min, ANCHOR_RANGE.max) });

/** Closing the lock brings proportions, part scales, anchors and pivots back inside the usual limits. */
function locked(c: CharacterData): CharacterData {
  const parts = {} as Record<BodyPartId, BodyPartData>;
  for (const [id, part] of Object.entries(c.parts) as [BodyPartId, BodyPartData][]) {
    parts[id] = {
      ...part,
      scale: clamp(part.scale, PART_SCALE_RANGE.min, PART_SCALE_RANGE.max),
      anchor: inside(part.anchor),
      ...(part.pivot ? { pivot: inside(part.pivot) } : {}),
    };
  }
  const out = { ...c, parts, proportions: clampProportions(c.proportions) };
  delete out.unlocked;
  return out;
}

/**
 * Name + body proportion sliders. Ranges come from config, so nothing can break the body, unless
 * the lock is open: then they go as far as the format does.
 */
export function ProportionsPanel(props: { character: CharacterData; update: CharacterUpdate }) {
  const { t } = useI18n();
  const { character, update } = props;
  const open = !!character.unlocked;
  const set = (key: keyof CharacterProportions, v: number) =>
    update((c) => ({ ...c, proportions: c.unlocked ? { ...c.proportions, [key]: v } : clampProportions({ ...c.proportions, [key]: v }) }));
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
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={open}
          aria-label={open ? t('lockLimits') : t('unlockLimits')}
          title={open ? t('lockLimits') : t('unlockLimits')}
          onClick={() => update((c) => (c.unlocked ? locked(c) : { ...c, unlocked: true }))}
        >
          <Icon name={open ? 'unlock' : 'lock'} />
        </Button>
        <Button size="sm" variant="ghost" onClick={() => update((c) => ({ ...c, proportions: defaultProportions() }))}>
          {t('reset')}
        </Button>
      </div>
      {KEYS.map((key) => {
        const lim = open ? { ...UNLOCKED_PROPORTION_RANGE, step: 0.01 } : PROPORTION_LIMITS[key];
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
