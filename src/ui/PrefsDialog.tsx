import { useCallback, useEffect, useState } from 'react';
import { hideTrackNames, setHideTrackNames } from '../app/hideTrackNames';
import { preloadEnabled, setPreloadEnabled } from '../app/preloadEnabled';
import { nyDecorOn, seasonStore, setNyDecorOn } from '../app/season';
import { setStreamerMode, streamerMode } from '../app/streamerMode';
import { useApp } from '../app/App';
import { IS_PAGES } from '../config/target';
import { inputMode, setInputMode, touchUI, type InputMode } from '../game/input/touch';
import { useI18n, type Lang } from '../i18n';
import { useStore } from './hooks';
import { ColorRow } from './primitives/ColorRow';
import { Button, Segmented, Select, Toggle } from './primitives/controls';
import { Dialog } from './primitives/Dialog';
import { GraphicsPage } from './GraphicsDialog';
import { helpBadgesShown, setHelpBadgesShown } from './primitives/InfoTip';
import { LANGS } from './primitives/LangMenu';
import { KeysPage } from './KeysDialog';
import { DEFAULT_UI_COLORS, setUiColors, UI_ACCENT_SWATCHES, UI_INK_SWATCHES, uiColors, type UiColors } from './uiColors';

/** «Устройство»: guessed, or a phone/tablet, or a computer whatever the guess. */
const INPUT_MODES: readonly InputMode[] = ['auto', 'touch', 'mouse'];

/** Which page «Настройки» shows: its own, or one opened from it like a tab. */
type PrefsPage = 'main' | 'keys' | 'graphics';

/**
 * «Настройки»: the player's own choices for this device on one sheet, the same from the home
 * screen and from the game's «Меню». «Клавиши...» (not on a phone) and «Графика...» open as pages
 * in the same window, like tabs, with an arrow back; Esc on such a page goes back too.
 */
export function PrefsDialog(props: { open: boolean; onClose(): void; /** The page it opens on (the graphics key opens «Графика...» straight away). */ startOn?: 'graphics' }) {
  const { t, lang, setLang } = useI18n();
  const touch = useStore(touchUI);
  const mode = useStore(inputMode);
  const preload = useStore(preloadEnabled);
  const decorOn = useStore(nyDecorOn);
  const season = useStore(seasonStore);
  const helpShown = useStore(helpBadgesShown);
  const hideTracks = useStore(hideTrackNames);
  const colors = useStore(uiColors);
  const [page, setPage] = useState<PrefsPage>('main');
  const [capturing, setCapturing] = useState(false);
  const back = useCallback(() => setPage('main'), []);
  // Opened again: from its own page (or the one asked for).
  useEffect(() => {
    if (props.open) setPage(props.startOn ?? 'main');
    else {
      setPage('main');
      setCapturing(false);
    }
  }, [props.open, props.startOn]);
  const streamer = useStore(streamerMode);
  const staff = useStore(useApp().backend)?.account.role;
  const [asking, setAsking] = useState(false);

  const setColor = (key: keyof UiColors, value: string) => setUiColors({ ...colors, [key]: value.toLowerCase() });
  const untouched = colors.accent === DEFAULT_UI_COLORS.accent && colors.ink === DEFAULT_UI_COLORS.ink;

  return (
    <>
      <Dialog
        open={props.open}
        // On a page Esc (and a click outside) goes back; while a key slot listens they are the slot's.
        onClose={capturing ? undefined : page === 'main' ? props.onClose : back}
        label={page === 'keys' ? t('keysTitle') : page === 'graphics' ? t('graphicsTitle') : t('settings')}
        width={page === 'keys' ? 480 : 440}
      >
        {page === 'keys' && <KeysPage onBack={back} onCapturing={setCapturing} />}
        {page === 'graphics' && <GraphicsPage onBack={back} />}
        {page === 'main' && (
          <div className="stack">
            <h2 className="h2">{t('settings')}</h2>
            <Select<Lang> label={t('language')} value={lang} options={LANGS.map((l) => ({ value: l.value, label: l.name }))} onChange={setLang} />
            <div className="stack-sm">
              <span className="h3">{t('inputMode')}</span>
              <Segmented<InputMode> value={mode} options={INPUT_MODES.map((m) => ({ value: m, label: t(`inputMode_${m}`) }))} onChange={setInputMode} />
              <span className="tiny muted">{t('inputModeHint')}</span>
            </div>
            <hr className="divider" />
            <div className="stack-sm prefs-colors">
              <span className="h3">{t('uiColors')}</span>
              <ColorRow label={t('editorColors_accent')} value={colors.accent} swatches={UI_ACCENT_SWATCHES} onChange={(v) => setColor('accent', v)} />
              <ColorRow label={t('uiColors_ink')} value={colors.ink} swatches={UI_INK_SWATCHES} onChange={(v) => setColor('ink', v)} />
              <div className="row">
                <Button size="sm" variant="ghost" disabled={untouched} onClick={() => setUiColors({ ...DEFAULT_UI_COLORS })}>
                  {t('editorColors_reset')}
                </Button>
              </div>
            </div>
            <hr className="divider" />
            {!IS_PAGES && (
              <div className="stack-sm">
                <Toggle label={t('preloadOn')} checked={preload} onChange={setPreloadEnabled} />
                <span className="tiny muted">{t('preloadHint')}</span>
              </div>
            )}
            {season.photo && (
              <div className="stack-sm">
                <Toggle label={t('nyDecor')} checked={decorOn} onChange={setNyDecorOn} />
                <span className="tiny muted">{t('nyDecorHint')}</span>
              </div>
            )}
            <div className="stack-sm">
              <Toggle label={t('helpBadgesShow')} checked={helpShown} onChange={setHelpBadgesShown} />
              <span className="tiny muted">{t('helpBadgesHint')}</span>
            </div>
            <Toggle label={t('hideTrackNames')} checked={hideTracks} onChange={setHideTrackNames} />
            {(staff === 'admin' || staff === 'moderator') && (
              <div className="stack-sm">
                <Toggle label={t('streamerMode')} checked={streamer} onChange={() => setAsking(true)} />
                <span className="tiny muted">{t('streamerHint')}</span>
              </div>
            )}
            <div className="row-wrap">
              {!touch && <Button onClick={() => setPage('keys')}>{t('settingsKeys')}</Button>}
              <Button onClick={() => setPage('graphics')}>{t('settingsGraphics')}</Button>
            </div>
            <div className="row-wrap">
              <Button variant="primary" onClick={props.onClose}>
                {t('done')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog open={asking} onClose={() => setAsking(false)} label={t('streamerMode')} width={380}>
        <div className="stack">
          <h2 className="h2">{streamer ? t('streamerOffTitle') : t('streamerOnTitle')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {streamer ? t('streamerOffText') : t('streamerOnText')}
          </p>
          <div className="row-wrap">
            <Button
              variant="primary"
              onClick={() => {
                setStreamerMode(!streamer);
                setAsking(false);
              }}
            >
              {streamer ? t('streamerOffDo') : t('streamerOnDo')}
            </Button>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
