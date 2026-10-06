import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { IS_PAGES } from '../../config/target';
import { useI18n, type MessageKey } from '../../i18n';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { UserLink } from '../profile/UserLink';
import { WorldIcon } from '../screens/WorldsScreen';

/** The card a clicked subspace @id opens: what it is, who is inside, and "go in?". */
export function RoomPeekDialog() {
  const app = useApp();
  const { t } = useI18n();
  const peek = useStore(app.roomPeek);
  // Kept while the card fades out, so it doesn't go blank.
  const [shown, setShown] = useState(peek);
  useEffect(() => {
    if (peek) setShown(peek);
  }, [peek]);
  const close = () => app.roomPeek.set(null);
  const here = !!shown && app.currentRoomHandle() === shown.handle;
  const room = shown?.room ?? null;

  return (
    <Dialog open={!!peek} onClose={close} width={420} label={t('roomPeekTitle')}>
      {shown && (
        <div className="stack">
          <h2 className="h2">{t('roomPeekTitle')}</h2>
          <div className="world-row" style={{ cursor: 'default' }}>
            <WorldIcon name={room?.name || shown.handle} cover={room?.cover ?? null} />
            <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
              {room && <strong className="ellipsis">{room.name}</strong>}
              <span className="small muted row" style={{ gap: '0 6px', flexWrap: 'wrap' }}>
                <span className="mono">@{shown.handle}</span>
                {room?.owner && (
                  <span>
                    · {t('roomPeekOwner')} <UserLink username={room.owner} />
                  </span>
                )}
              </span>
              {room && (
                <span className="tiny muted">
                  {[t(`access_${room.access}` as MessageKey) + (room.hasPassword ? ` · ${t('withPassword')}` : ''), t('visitsCount', { count: room.visits })].join(' · ')}
                </span>
              )}
            </span>
            {room && room.online > 0 && (
              <span className="chip tiny" title={t('onlineNowHint', { count: room.online })}>
                <span className="dot" data-status="online" /> {t('onlineNow', { count: room.online })}
              </span>
            )}
          </div>
          {here ? (
            <p className="small muted" style={{ margin: 0 }}>
              {t('roomPeekHere')}
            </p>
          ) : (
            !room &&
            !IS_PAGES && (
              <p className="small muted" style={{ margin: 0 }}>
                {t('roomPeekClosed')}
              </p>
            )
          )}
          <div className="row-wrap">
            {!here && (
              <Button variant="primary" onClick={() => app.enterPeeked()}>
                {t('roomPeekEnter')}
              </Button>
            )}
            <Button variant="ghost" onClick={close}>
              {here ? t('close') : t('cancel')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
