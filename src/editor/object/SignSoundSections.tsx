import { useI18n } from '../../i18n';
import { LIMITS } from '../../model/schemas';
import type { AssetStore } from '../../storage/AssetStore';
import type { ObjectLoop, ObjectSign, SubspaceObject } from '../../types/subspace';
import { Section, Segmented, Slider, TextField, Toggle } from '../../ui/primitives/controls';
import { AudioPickField, ColorField } from './FieldEditor';

const NEW_SIGN: ObjectSign = { text: 'Открыто', color: '#2b2b33', background: '#ffffff', align: 'center' };
const NEW_LOOP: ObjectLoop = { assetId: null, on: true, volume: 0.6, radius: 6 };

/** A live sign: the object shows a text (with {variables}) in the template's heading face instead of its picture. */
export function SignSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void }) {
  const { t } = useI18n();
  const { obj } = props;
  const sign = obj.sign;
  const setSign = (next: ObjectSign | null) => {
    const o: SubspaceObject = { ...obj, ...(next ? { sign: next } : {}) };
    if (!next) delete o.sign;
    props.set(o);
  };
  return (
    <Section title={t('section_sign')} right={sign ? <span className="tiny muted">{t('on')}</span> : undefined}>
      <Toggle label={t('signOn')} checked={!!sign} onChange={(on) => setSign(on ? { ...NEW_SIGN, ...(obj.sign ?? {}) } : null)} />
      {sign && (
        <>
          <TextField label={t('field_text')} value={sign.text} multiline maxLength={LIMITS.maxText} onChange={(text) => setSign({ ...sign, text })} />
          <span className="tiny muted">{t('hint_substitutions')}</span>
          <ColorField label={t('signColor')} value={sign.color} onChange={(color) => setSign({ ...sign, color: color ?? sign.color })} />
          <ColorField label={t('signBackground')} value={sign.background} auto={t('signNoPlate')} onChange={(background) => setSign({ ...sign, background })} />
          <div className="field">
            <span>{t('signAlign')}</span>
            <Segmented<ObjectSign['align']>
              value={sign.align}
              onChange={(align) => setSign({ ...sign, align })}
              options={[
                { value: 'left', label: t('align_left') },
                { value: 'center', label: t('align_center') },
                { value: 'right', label: t('align_right') },
              ]}
            />
          </div>
        </>
      )}
      <span className="tiny muted">{t('signHint')}</span>
    </Section>
  );
}

/** A sound playing round and round around the object, quieter with distance; rules switch it. */
export function LoopSoundSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void; assets: AssetStore }) {
  const { t } = useI18n();
  const { obj } = props;
  const loop = obj.loop;
  const setLoop = (next: ObjectLoop | null) => {
    const o: SubspaceObject = { ...obj, ...(next ? { loop: next } : {}) };
    if (!next) delete o.loop;
    props.set(o);
  };
  return (
    <Section title={t('section_loop')} right={loop?.on && loop.assetId ? <span className="tiny muted">{t('on')}</span> : undefined}>
      <Toggle label={t('loopHas')} checked={!!loop} onChange={(on) => setLoop(on ? { ...NEW_LOOP, ...(obj.loop ?? {}) } : null)} />
      {loop && (
        <>
          <AudioPickField label={t('field_asset')} value={loop.assetId} assets={props.assets} onChange={(assetId) => setLoop({ ...loop, assetId })} />
          <Toggle label={t('loopPlaying')} checked={loop.on} onChange={(on) => setLoop({ ...loop, on })} />
          <Slider label={t('field_volume')} value={loop.volume} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(volume) => setLoop({ ...loop, volume })} />
          <Slider label={t('loopRadius')} value={loop.radius} min={0.5} max={60} step={0.5} format={(v) => `${v} м`} onChange={(radius) => setLoop({ ...loop, radius })} />
        </>
      )}
      <span className="tiny muted">{t('loopHint')}</span>
    </Section>
  );
}
