import { FRAME_RATE_CAPS, graphics, GRAPHICS_LEVELS, setGraphicsCustom, setGraphicsLevel, setGraphicsPref, type GraphicsLevel } from '../game/graphics';
import { useI18n } from '../i18n';
import { useStore } from './hooks';
import { Button, Segmented } from './primitives/controls';
import { Dialog } from './primitives/Dialog';

const LEVEL_OPTIONS: readonly (GraphicsLevel | 'custom')[] = [...GRAPHICS_LEVELS, 'custom'];

/**
 * «Настройки графики», opened from «Настройки» («Графика...»), on a phone too. A row of levels on
 * top sets everything at once; below, the choices by section, each one changeable by hand.
 */
export function GraphicsDialog(props: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const { level, prefs } = useStore(graphics);

  return (
    <Dialog open={props.open} onClose={props.onClose} label={t('graphicsTitle')} width={440}>
      <div className="stack">
        <h2 className="h2">{t('graphicsTitle')}</h2>
        <Segmented
          className="graphics-levels"
          value={level}
          options={LEVEL_OPTIONS.map((l) => ({ value: l, label: t(`graphicsLevel_${l}`) }))}
          onChange={(l) => (l === 'custom' ? setGraphicsCustom() : setGraphicsLevel(l))}
        />
        <hr className="divider" />
        <section className="stack-sm">
          <span className="h3">{t('graphicsSection_screen')}</span>
          <div className="stack-sm">
            <span className="tiny muted">{t('frameRate')}</span>
            <Segmented value={prefs.fps} options={FRAME_RATE_CAPS.map((c) => ({ value: c, label: t(`frameRate_${c}`) }))} onChange={(c) => setGraphicsPref('fps', c)} />
          </div>
        </section>
        <div className="row-wrap">
          <Button variant="primary" onClick={props.onClose}>
            {t('done')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
