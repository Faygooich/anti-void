import { useI18n, type MessageKey } from '../../i18n';
import { createGlow } from '../../model/ambience';
import type { GlowFlicker, ObjectGlow, SubspaceObject } from '../../types/subspace';
import { GLOW_FLICKERS } from '../../types/subspace';
import { Section, Select, Slider, Toggle } from '../../ui/primitives/controls';
import { ColorField } from './FieldEditor';

/** An object's own light: a pool around it in a darkened room, a halo, a flicker. */
export function GlowSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void }) {
  const { t } = useI18n();
  const { obj } = props;
  const glow = obj.glow;
  const setGlow = (next: ObjectGlow) => props.set({ ...obj, glow: next });

  return (
    <Section title={t('section_glow')} right={glow?.on ? <span className="dot" style={{ background: glow.color }} /> : undefined}>
      <Toggle label={t('glowOn')} checked={!!glow?.on} onChange={(on) => setGlow({ ...(glow ?? createGlow()), on })} />
      {glow && (
        <>
          <ColorField label={t('glowColor')} value={glow.color} onChange={(color) => setGlow({ ...glow, color: color ?? glow.color })} />
          <Slider label={t('glowRadius')} value={glow.radius} min={0.5} max={15} step={0.5} format={(v) => String(v)} onChange={(radius) => setGlow({ ...glow, radius })} />
          <Slider label={t('glowIntensity')} value={glow.intensity} min={0} max={2} step={0.05} format={(v) => v.toFixed(2)} onChange={(intensity) => setGlow({ ...glow, intensity })} />
          <Select<GlowFlicker>
            label={t('glowFlicker')}
            value={glow.flicker}
            options={GLOW_FLICKERS.map((f) => ({ value: f, label: t(`flicker_${f}` as MessageKey) }))}
            onChange={(flicker) => setGlow({ ...glow, flicker })}
          />
          <Toggle label={t('glowUnlit')} checked={glow.unlit} onChange={(unlit) => setGlow({ ...glow, unlit })} />
          <Toggle label={t('glowHalo')} checked={glow.halo} onChange={(halo) => setGlow({ ...glow, halo })} />
        </>
      )}
      <span className="tiny muted">{t('glowHint')}</span>
    </Section>
  );
}
