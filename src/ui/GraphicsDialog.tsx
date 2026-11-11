import { autoQualityScale, FRAME_RATE_CAPS, graphics, GRAPHICS_LEVELS, homeMatiaLive, maxSharpness, PARTICLE_AMOUNTS, resetRoomGraphics, roomGraphics, roomShadeBan, saveRoomGraphics, setGraphicsCustom, setGraphicsLevel, setGraphicsPref, setHomeMatiaLive, setShowFps, SHARPNESS, shadowModes, showFps, TEXTURE_QUALITIES, type GraphicsLevel } from '../game/graphics';
import { touchUI } from '../game/input/touch';
import { useI18n } from '../i18n';
import { useStore } from './hooks';
import { Button, Segmented, Slider, Toggle } from './primitives/controls';
import { PageHead } from './primitives/PageHead';
import { setUiMotion, uiMotion } from './motion/uiMotion';

const LEVEL_OPTIONS: readonly (GraphicsLevel | 'custom')[] = [...GRAPHICS_LEVELS, 'custom'];

/**
 * «Настройки графики»: «Настройки» → «Графика...» (on a phone too), a page in place of the
 * settings' own. A row of levels on top sets everything at once; below, the choices by section,
 * each one changeable by hand.
 */
export function GraphicsPage(props: { onBack(): void }) {
  const { t } = useI18n();
  const { level, prefs } = useStore(graphics);
  const touch = useStore(touchUI);
  const autoScale = useStore(autoQualityScale);
  const fpsShown = useStore(showFps);
  const homeLive = useStore(homeMatiaLive);
  const motion = useStore(uiMotion);
  const room = useStore(roomGraphics);
  const ban = useStore(roomShadeBan);
  const percent = (v: number) => `${Math.round(v * 100)}%`;

  return (
    <div className="stack">
      <PageHead title={t('graphicsTitle')} onBack={props.onBack} />
      <Segmented
        className="graphics-levels"
        value={level}
        options={LEVEL_OPTIONS.map((l) => ({ value: l, label: t(`graphicsLevel_${l}`) }))}
        onChange={(l) => (l === 'custom' ? setGraphicsCustom() : setGraphicsLevel(l))}
      />
      {room.handle && (
        <div className="stack-sm">
          <div className="row-wrap">
            <Button size="sm" onClick={saveRoomGraphics}>
              {t('graphicsRoomSave', { handle: `@${room.handle}` })}
            </Button>
            {room.own && (
              <Button size="sm" variant="ghost" onClick={resetRoomGraphics}>
                {t('graphicsRoomReset')}
              </Button>
            )}
          </div>
          <span className="tiny muted">{t(room.own ? 'graphicsRoomOwn' : 'graphicsRoomHint')}</span>
        </div>
      )}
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
        <Toggle label={t('graphicsAnimSheets')} checked={prefs.animSheets} onChange={(v) => setGraphicsPref('animSheets', v)} />
        <Toggle label={t('graphicsAnimGifs')} checked={prefs.animGifs} onChange={(v) => setGraphicsPref('animGifs', v)} />
        <Toggle label={t('graphicsAnimSky')} checked={prefs.animSky} onChange={(v) => setGraphicsPref('animSky', v)} />
        <div className="stack-sm">
          <span className="tiny muted">{t('graphicsTextures')}</span>
          <Segmented value={prefs.textures} options={TEXTURE_QUALITIES.map((q) => ({ value: q, label: t(`graphicsTextures_${q}`) }))} onChange={(q) => setGraphicsPref('textures', q)} />
          <span className="tiny muted">{t('graphicsTexturesHint')}</span>
        </div>
      </section>
      <hr className="divider" />
      <section className="stack-sm">
        <span className="h3">{t('graphicsSection_beauty')}</span>
        <div className="stack-sm">
          <span className="tiny muted">{t('graphicsShadows')}</span>
          <Segmented value={prefs.shadows} options={shadowModes(touch).map((m) => ({ value: m, label: t(`graphicsShadows_${m}`) }))} onChange={(m) => setGraphicsPref('shadows', m)} />
        </div>
        {/* The two shadings side by side, under «Тени»; the crevices need a depth picture every frame: on a PC only. */}
        <div className="stack-sm">
          <Toggle label={t('graphicsCorners')} checked={prefs.corners && !ban.corners} disabled={ban.corners} onChange={(v) => setGraphicsPref('corners', v)} />
          {ban.corners && <span className="tiny muted">{t('graphicsBanned')}</span>}
        </div>
        {!touch && (
          <div className="stack-sm">
            <Toggle label={t('graphicsSsao')} checked={prefs.ssao && !ban.ssao} disabled={ban.ssao} onChange={(v) => setGraphicsPref('ssao', v)} />
            {ban.ssao && <span className="tiny muted">{t('graphicsBanned')}</span>}
          </div>
        )}
        {/* Needs a depth picture of the room every frame: on a PC only. */}
        {!touch && <Toggle label={t('graphicsSoftParticles')} checked={prefs.softParticles} onChange={(v) => setGraphicsPref('softParticles', v)} />}
        {!touch && <Toggle label={t('graphicsBloom')} checked={prefs.bloom} onChange={(v) => setGraphicsPref('bloom', v)} />}
        {!touch && (
          <div className="stack-sm">
            <Toggle label={t('graphicsRays')} checked={prefs.rays} onChange={(v) => setGraphicsPref('rays', v)} />
            <span className="tiny muted">{t('graphicsRaysHint')}</span>
          </div>
        )}
      </section>
      <hr className="divider" />
      <section className="stack-sm">
        <span className="h3">{t('graphicsSection_ui')}</span>
        <Toggle label={t('graphicsHomeMatia')} checked={homeLive} onChange={setHomeMatiaLive} />
        <Toggle label={t('graphicsUiMotion')} checked={motion} onChange={setUiMotion} />
      </section>
      <div className="row-wrap">
        <Button variant="primary" onClick={props.onBack}>
          {t('done')}
        </Button>
      </div>
    </div>
  );
}
