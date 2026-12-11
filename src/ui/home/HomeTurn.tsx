import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { phoneUI } from '../../game/input/touch';
import { useI18n } from '../../i18n';
import { enterFullscreen } from '../fullscreen';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';

/** Offered once per visit: kept while the page lives, not on the device. */
let done = false;

const PORTRAIT = '(orientation: portrait)';
/** Opened from the home screen's icon with no browser bars: nothing to fill. */
const BARELESS = '(display-mode: fullscreen)';

function read() {
  return {
    portrait: matchMedia(PORTRAIT).matches,
    full: !!document.fullscreenElement || matchMedia(BARELESS).matches,
  };
}

/**
 * A phone on the home screen: «Поверните телефон» and «На весь экран» over the whole page, until both
 * are done or «Не сейчас». Where the browser has no full screen (iPhone), only the turning is asked.
 */
export function HomeTurn() {
  const { t } = useI18n();
  const phone = useStore(phoneUI);
  const [now, setNow] = useState(read);
  const [closed, setClosed] = useState(done);

  useEffect(() => {
    const update = () => setNow(read());
    const mq = matchMedia(PORTRAIT);
    mq.addEventListener('change', update);
    document.addEventListener('fullscreenchange', update);
    return () => {
      mq.removeEventListener('change', update);
      document.removeEventListener('fullscreenchange', update);
    };
  }, []);

  const canFill = document.fullscreenEnabled && !now.full;
  const wanted = phone && !closed && (now.portrait || canFill);
  // Both done while it was up: not asked again after leaving the full screen.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (wanted) setShown(true);
    else if (shown) done = true;
  }, [wanted, shown]);

  if (!wanted || (shown && done)) return null;
  return createPortal(
    <div className="home-turn" role="dialog" aria-modal="true">
      <div className="stack center">
        {now.portrait && (
          <>
            <div className="rotate-phone" aria-hidden />
            <strong style={{ fontWeight: 500 }}>{t('rotatePhone')}</strong>
          </>
        )}
        {canFill && (
          <Button variant="primary" onClick={enterFullscreen}>
            {t('fullscreen')}
          </Button>
        )}
        <Button
          variant="ghost"
          onClick={() => {
            done = true;
            setClosed(true);
          }}
        >
          {t('notNow')}
        </Button>
      </div>
    </div>,
    document.body,
  );
}
