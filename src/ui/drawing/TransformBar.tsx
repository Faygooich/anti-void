import { useI18n } from '../../i18n';
import { Icon } from '../icons';
import { Button, Toggle } from '../primitives/controls';
import type { DrawingDoc } from './DrawingDoc';
import { normAngle, type Placement } from './transform';

/**
 * What a transform under way offers, in place of the tool's options: keep the shape, mirror,
 * turn by 90°, fit or cover the canvas, whole pixels; «Применить» lands it, «Отмена» puts all back.
 */
export function TransformBar(props: { doc: DrawingDoc; place: Placement; smooth: boolean; keep: boolean; onKeep(keep: boolean): void }) {
  const { t } = useI18n();
  const { doc, place } = props;
  const set = (patch: Partial<Placement>) => doc.setPlacement({ ...place, ...patch });
  return (
    <div className="draw-tf-bar" role="group" aria-label={t('drawTfTitle')}>
      <Toggle label={t('drawTfKeep')} checked={props.keep} onChange={props.onKeep} />
      <span className="draw-sep" aria-hidden />
      <Button size="sm" variant="ghost" className="draw-tf-glyph" onClick={() => set({ flipX: !place.flipX })} title={t('drawTfFlipX')} aria-label={t('drawTfFlipX')}>
        ↔
      </Button>
      <Button size="sm" variant="ghost" className="draw-tf-glyph" onClick={() => set({ flipY: !place.flipY })} title={t('drawTfFlipY')} aria-label={t('drawTfFlipY')}>
        ↕
      </Button>
      <Button size="sm" variant="ghost" className="draw-tf-glyph" onClick={() => set({ angle: normAngle(place.angle + Math.PI / 2) })} title={t('drawTfTurn90')} aria-label={t('drawTfTurn90')}>
        ↻
      </Button>
      <Button size="sm" variant="ghost" onClick={() => doc.placeTransform('fit')} title={t('drawTfFitHint')}>
        <Icon name="stretch" /> {t('drawTfFit')}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => doc.placeTransform('cover')} title={t('drawTfCoverHint')}>
        <Icon name="cover" /> {t('drawTfCover')}
      </Button>
      <Toggle label={t('drawTfPixels')} checked={!props.smooth} onChange={(v) => doc.setTransformSmooth(!v)} />
      <span className="grow" />
      <Button size="sm" variant="primary" className="draw-tf-apply" onClick={() => doc.applyTransform()}>
        <Icon name="check" /> {t('drawTfApply')}
      </Button>
      <Button size="sm" className="draw-tf-cancel" onClick={() => doc.cancelTransform()}>
        {t('cancel')}
      </Button>
    </div>
  );
}
