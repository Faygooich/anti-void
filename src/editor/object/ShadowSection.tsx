import { useI18n } from '../../i18n';
import { DEFAULT_SHADOW } from '../../model/subspace';
import type { ObjectShadow, SpatialObject, SubspaceObject } from '../../types/subspace';
import { Button, NumberField, Section, Slider, Toggle } from '../../ui/primitives/controls';

const percent = (v: number) => `${Math.round(v * 100)}%`;

/** The soft spot a standing object casts on the floor: on or off, how dark, how big, where. */
export function ShadowSection(props: { obj: SpatialObject; set(o: SubspaceObject): void }) {
  const { t } = useI18n();
  const { obj } = props;
  const sh = obj.shadow ?? DEFAULT_SHADOW;
  const setShadow = (patch: Partial<ObjectShadow>) => props.set({ ...obj, shadow: { ...sh, ...patch } });
  return (
    <Section title={t('section_shadow')} right={<span className="tiny muted">{sh.on ? percent(sh.opacity) : t('shadowOff')}</span>}>
      <Toggle label={t('shadowOn')} checked={sh.on} onChange={(on) => setShadow({ on })} />
      {sh.on && (
        <>
          <Slider label={t('shadowOpacity')} value={sh.opacity} min={0} max={1} step={0.01} format={percent} onChange={(opacity) => setShadow({ opacity })} />
          <Slider label={t('shadowWidth')} value={sh.width} min={0} max={4} step={0.05} format={percent} onChange={(width) => setShadow({ width })} />
          <Slider label={t('shadowDepth')} value={sh.depth} min={0} max={4} step={0.05} format={percent} onChange={(depth) => setShadow({ depth })} />
          <div className="grid-2">
            <NumberField label={t('shadowX')} value={sh.x} min={-20} max={20} step={0.05} onChange={(x) => setShadow({ x })} />
            <NumberField label={t('shadowZ')} value={sh.z} min={-20} max={20} step={0.05} onChange={(z) => setShadow({ z })} />
          </div>
          <span className="tiny muted">{t('shadowHint')}</span>
          {obj.shadow && (
            <Button size="sm" variant="ghost" onClick={() => props.set({ ...obj, shadow: undefined })}>
              {t('shadowReset')}
            </Button>
          )}
        </>
      )}
    </Section>
  );
}
