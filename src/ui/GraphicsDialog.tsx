import { autoQualityScale, FRAME_RATE_CAPS, graphics, GRAPHICS_LEVELS, maxSharpness, PARTICLE_AMOUNTS, setGraphicsCustom, setGraphicsLevel, setGraphicsPref, setShowFps, SHARPNESS, showFps, type GraphicsLevel } from '../game/graphics';
import { touchUI } from '../game/input/touch';
import { useI18n } from '../i18n';
import { useStore } from './hooks';
import { Button, Segmented, Slider, Toggle } from './primitives/controls';
import { Dialog } from './primitives/Dialog';

const LEVEL_OPTIONS: readonly (GraphicsLevel | 'custom')[] = [...GRAPHICS_LEVELS, 'custom'];

/**
 * «Настройки графики», opened from «Настройки» («Графика...»), on a phone too. A row of levels on
 * top sets everything at once; below, the choices by section, each one changeable by hand.
 */
export function GraphicsDialog(props: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  const { level, prefs } = useStore(graphics);
  const touch = useStore(touchUI);
  const autoScale = useStore(autoQualityScale);
  const fpsShown = useStore(showFps);
  const percent = (v: number) => `${Math.round(v * 100)}%`;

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
          <Slider label={t('graphicsSharpness')} value={prefs.sharpness} min={SHARPNESS.min} max={maxSharpness(touch)} step={SHARPNESS.step} format={percent} onChange={(v) => setGraphicsPref('sharpness', v)} />
          <Toggle label={t('graphicsAntialias')} checked={prefs.antialias} onChange={(v) => setGraphicsPref('antialias', v)} />
          <div className="stack-sm">
            <Toggle label={t('graphicsAuto')} checked={prefs.autoQuality} onChange={(v) => setGraphicsPref('autoQuality', v)} />
            <span className="tiny muted">{prefs.autoQuality && autoScale < 1 ? t('graphicsAutoNow', { value: percent(prefs.sharpness * autoScale) }) : t('graphicsAutoHint')}</span>
          </div>
          <Toggle label={t('graphicsShowFps')} checked={fpsShown} onChange={setShowFps} />
        </section>
        <hr className="divider" />
        <section className="stack-sm">
          <span className="h3">{t('graphicsSection_room')}</span>
          <div className="stack-sm">
            <span className="tiny muted">{t('graphicsParticles')}</span>
            <Segmented value={prefs.particles} options={PARTICLE_AMOUNTS.map((p) => ({ value: p, label: t(`graphicsParticles_${p}`) }))} onChange={(p) => setGraphicsPref('particles', p)} />
          </div>
          <Toggle label={t('graphicsFlashes')} checked={prefs.flashes} onChange={(v) => setGraphicsPref('flashes', v)} />
          <Toggle label={t('graphicsHalos')} checked={prefs.halos} onChange={(v) => setGraphicsPref('halos', v)} />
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
