import { useEffect, useState } from 'react';
import { useApp } from '../../../app/App';
import { roomWeightMb } from '../../../config/heavyRoom';
import { useI18n } from '../../../i18n';
import { useStore } from '../../hooks';
import { Button } from '../../primitives/controls';
import { Dialog } from '../../primitives/Dialog';

/** Before going into a room of hundreds of megabytes (card, @link or Blinkie): it can hang the browser, so ask. */
export function HeavyRoomDialog() {
  const app = useApp();
  const { t } = useI18n();
  const dialog = useStore(app.dialog);
  const ask = dialog?.kind === 'heavyRoom' ? dialog : null;
  // Keeps the last question while the dialog fades out.
  const [shown, setShown] = useState(ask);
  useEffect(() => {
    if (ask) setShown(ask);
  }, [ask]);

  const handle = shown ? (shown.target.startsWith('s_') ? shown.target : `@${shown.target.replace(/^@+/, '')}`) : '';
  return (
    <Dialog open={!!ask} onClose={() => app.closeDialog()} label={t('heavyRoomTitle')} width={380}>
      <div className="stack">
        <h2 className="h2">{t('heavyRoomTitle')}</h2>
        <p className="muted" style={{ margin: 0 }}>
          {t('heavyRoomText', { handle, mb: shown ? roomWeightMb(shown.bytes) : 0 })}
        </p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={() => app.closeDialog()}>
            {t('back')}
          </Button>
          <Button variant="primary" onClick={() => app.confirmHeavyRoom()}>
            {t('heavyRoomEnter')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
