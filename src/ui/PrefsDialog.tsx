import { useState } from 'react';
import { hideTrackNames, setHideTrackNames } from '../app/hideTrackNames';
import { preloadEnabled, setPreloadEnabled } from '../app/preloadEnabled';
import { setStreamerMode, streamerMode } from '../app/streamerMode';
import { useApp } from '../app/App';
import { IS_PAGES } from '../config/target';
import { frameRate, FRAME_RATE_CAPS, setFrameRate } from '../game/frameRate';
import { touchUI } from '../game/input/touch';
import { useI18n, type Lang } from '../i18n';
import { useStore } from './hooks';
import { ColorRow } from './primitives/ColorRow';
import { Button, Segmented, Select, Toggle } from './primitives/controls';
import { Dialog } from './primitives/Dialog';
import { helpBadgesShown, setHelpBadgesShown } from './primitives/InfoTip';
import { LANGS } from './primitives/LangMenu';
import { KeysDialog } from './KeysDialog';
import { DEFAULT_UI_COLORS, setUiColors, UI_ACCENT_SWATCHES, UI_INK_SWATCHES, uiColors, type UiColors } from './uiColors';

/**
 * «Настройки»: the player's own choices for this device on one sheet, the same from the home
 * screen and from the game's «Меню». «Клавиши...» opens the keys window over it (not on a phone).
 */
export function PrefsDialog(props: { open: boolean; onClose(): void }) {
  const { t, lang, setLang } = useI18n();
  const touch = useStore(touchUI);
  const fpsCap = useStore(frameRate);
  const preload = useStore(preloadEnabled);
  const helpShown = useStore(helpBadgesShown);
  const hideTracks = useStore(hideTrackNames);
  const colors = useStore(uiColors);
  const [keysOpen, setKeysOpen] = useState(false);
  const streamer = useStore(streamerMode);
  const staff = useStore(useApp().backend)?.account.role;
  const [asking, setAsking] = useState(false);

  const setColor = (key: keyof UiColors, value: string) => setUiColors({ ...colors, [key]: value.toLowerCase() });
  const untouched = colors.accent === DEFAULT_UI_COLORS.accent && colors.ink === DEFAULT_UI_COLORS.ink;

  return (
    <>
      <Dialog open={props.open} onClose={props.onClose} label={t('settings')} width={440}>
        <div className="stack">
          <h2 className="h2">{t('settings')}</h2>
          <Select<Lang> label={t('language')} value={lang} options={LANGS.map((l) => ({ value: l.value, label: l.name }))} onChange={setLang} />
          <div className="stack-sm">
            <span className="tiny muted">{t('frameRate')}</span>
            <Segmented value={fpsCap} options={FRAME_RATE_CAPS.map((c) => ({ value: c, label: t(`frameRate_${c}`) }))} onChange={setFrameRate} />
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
          {!touch && (
            <div className="row">
              <Button onClick={() => setKeysOpen(true)}>{t('settingsKeys')}</Button>
            </div>
          )}
          <div className="row-wrap">
            <Button variant="primary" onClick={props.onClose}>
              {t('done')}
            </Button>
          </div>
        </div>
      </Dialog>
      <KeysDialog open={keysOpen} onClose={() => setKeysOpen(false)} />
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
