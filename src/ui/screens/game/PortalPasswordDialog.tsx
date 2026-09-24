import { useEffect, useState } from 'react';
import { useApp } from '../../../app/App';
import { useI18n } from '../../../i18n';
import { useStore } from '../../hooks';
import { Button, Note } from '../../primitives/controls';
import { Dialog } from '../../primitives/Dialog';

/** A Blinkie led to a subspace with a password: ask for it right over the game, then go on. */
export function PortalPasswordDialog() {
  const app = useApp();
  const { t } = useI18n();
  const ask = useStore(app.portalPassword);
  const [password, setPassword] = useState('');
  // Keeps the last request while the dialog fades out.
  const [shown, setShown] = useState(ask);

  useEffect(() => {
    if (ask) setShown(ask);
    if (ask && !ask.wrong) setPassword('');
  }, [ask]);

  const submit = () => {
    if (!ask || !password) return;
    void app.portal(ask.handle, ask.arrival, password);
  };
  const handle = shown ? `@${shown.handle}` : '';

  return (
    <Dialog open={!!ask} onClose={() => app.cancelPortalPassword()} label={t('roomPassword')} width={380}>
      <div className="stack">
        <h2 className="h2">{t('blinkiePasswordTitle', { handle })}</h2>
        <label className="field">
          <span>{t('roomPassword')}</span>
          <input
            className="input"
            type="password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
          />
        </label>
        {shown?.wrong ? <Note tone="error">{t('join_wrongPassword')}</Note> : <Note tone="calm">{t('join_passwordRequired')}</Note>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant="ghost" onClick={() => app.cancelPortalPassword()}>
            {t('cancel')}
          </Button>
          <Button variant="primary" disabled={!password} onClick={submit}>
            {t('connect')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
