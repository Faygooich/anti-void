import { useI18n, type MessageKey } from '../../i18n';
import type { BodyPartId, CharacterData } from '../../types/character';
import { Slider, Toggle } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { extraOf, type ExtraKey } from './extraParts';
import type { CharacterUpdate } from './PartPanel';

/** What an own part can move like: the body's parts (the колпак is no choice), or nothing. */
const FOLLOWS: BodyPartId[] = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'tail', 'hat'];

/** «Анимация» of an own part: which body part it moves like, whether it moves, and how much. */
export function ExtraMotion(props: { character: CharacterData; id: ExtraKey; update: CharacterUpdate }) {
  const { t } = useI18n();
  const x = extraOf(props.character, props.id);
  if (!x) return null;
  const set = (patch: Partial<typeof x>) => props.update((c) => ({ ...c, extras: c.extras?.map((e) => (e.id === props.id ? { ...e, ...patch } : e)) }));
  // Following another body part keeps the picture where it is on her: the offset is taken over by
  // the new part's middle, so here it starts again from there.
  const follow = (to: BodyPartId | null) => set({ follows: to, offset: { x: 0, y: 0 } });
  return (
    <div className="stack">
      <div className="stack-sm">
        <span className="h3 field-label">
          {t('med_followsLabel')}
          <InfoTip id="medFollows" title={t('med_followsLabel')} />
        </span>
        <div className="part-list med-follows">
          {FOLLOWS.map((id) => (
            <button key={id} type="button" className="part-pill" aria-pressed={x.follows === id} onClick={() => follow(id)}>
              {t(`part_${id}` as MessageKey)}
            </button>
          ))}
          <button type="button" className="part-pill" aria-pressed={x.follows === null} onClick={() => follow(null)}>
            {t('med_followsNone')}
          </button>
        </div>
      </div>
      {x.follows && (
        <>
          <Toggle label={t('med_animated')} checked={!x.still} onChange={(v) => set({ still: v ? undefined : true })} />
          {!x.still && <Slider label={t('med_swing')} value={x.swing} min={0} max={2} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ swing: v })} />}
        </>
      )}
    </div>
  );
}
