import { useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { useStore } from '../hooks';
import { Button, Note, Toggle } from '../primitives/controls';
import { InfoTip } from '../primitives/InfoTip';
import { Dialog } from '../primitives/Dialog';
import { startTutorial } from '../../tutorial/startTutorial';
import { CapIcon } from '../tutorial/CapIcon';

type Result = { tone: 'calm' | 'error'; key: MessageKey } | null;

function PasswordInput(props: { label: string; value: string; onChange(v: string): void; autoComplete: string }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input className="input" type="password" value={props.value} autoComplete={props.autoComplete} onChange={(e) => props.onChange(e.target.value)} />
    </label>
  );
}

/** "Аккаунт": change the password or @username, sign out everywhere. */
export function AccountScreen() {
  const app = useApp();
  const { t } = useI18n();
  const backend = useStore(app.backend);
  const busy = useStore(app.busy);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [logoutOthers, setLogoutOthers] = useState(true);
  const [pwResult, setPwResult] = useState<Result>(null);
  const [name, setName] = useState(backend?.account.username ?? '');
  const [namePassword, setNamePassword] = useState('');
  const [nameResult, setNameResult] = useState<Result>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const changePassword = async () => {
    if (next !== repeat) return setPwResult({ tone: 'error', key: 'auth_mismatch' });
    const error = await app.changePassword(current, next, logoutOthers);
    setPwResult(error ? { tone: 'error', key: error } : { tone: 'calm', key: 'passwordChanged' });
    if (!error) {
      setCurrent('');
      setNext('');
      setRepeat('');
    }
  };

  const changeName = async () => {
    const error = await app.changeUsername(name, namePassword);
    setNameResult(error ? { tone: 'error', key: error } : { tone: 'calm', key: 'usernameChanged' });
    if (!error) setNamePassword('');
  };

  return (
    <div className="screen">
      <div className="card stack-lg float-in" style={{ width: 'min(460px, 100%)' }}>
        <div className="row">
          <h2 className="h2 grow">{t('account')}</h2>
          <Button size="sm" variant="ghost" onClick={() => app.home()}>
            {t('back')}
          </Button>
        </div>
        <span className="muted">
          @{backend?.account.username}
          {backend && backend.account.role !== 'user' && ` · ${t(`staff_${backend.account.role}` as MessageKey)}`}
        </span>

        <section className="stack">
          <span className="h3">{t('changePassword')}</span>
          <PasswordInput label={t('currentPassword')} value={current} onChange={setCurrent} autoComplete="current-password" />
          <PasswordInput label={t('newPassword')} value={next} onChange={setNext} autoComplete="new-password" />
          <PasswordInput label={t('passwordRepeat')} value={repeat} onChange={setRepeat} autoComplete="new-password" />
          <Toggle label={t('logoutOtherDevices')} checked={logoutOthers} onChange={setLogoutOthers} />
          <div>
            <Button variant="primary" disabled={busy || !current || !next} onClick={() => void changePassword()}>
              {t('changePassword')}
            </Button>
          </div>
          {pwResult && <Note tone={pwResult.tone}>{t(pwResult.key)}</Note>}
        </section>

        <hr className="divider" />
        <section className="stack">
          <span className="h3 field-label">
            {t('changeUsername')}
            <InfoTip id={['changeUsernameHint']} title={t('changeUsername')} />
          </span>
          <label className="field">
            <span>{t('username')}</span>
            <input className="input" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
          </label>
          <PasswordInput label={t('currentPassword')} value={namePassword} onChange={setNamePassword} autoComplete="current-password" />
          <div>
            <Button disabled={busy || !name.trim() || !namePassword || name === backend?.account.username} onClick={() => void changeName()}>
              {t('changeUsername')}
            </Button>
          </div>
          {nameResult && <Note tone={nameResult.tone}>{t(nameResult.key)}</Note>}
        </section>

        <hr className="divider" />
        <div>
          <Button disabled={!backend} onClick={() => backend && startTutorial(app, backend.account.id)}>
            <CapIcon width={22} />
            {t('tutorialAgain')}
          </Button>
        </div>

        <hr className="divider" />
        <div className="row-wrap">
          <Button variant="ghost" onClick={() => void app.logout()}>
            {t('logout')}
          </Button>
          <Button variant="ghost" className="btn-quiet-danger" onClick={() => setConfirmAll(true)}>
            {t('logoutEverywhere')}
          </Button>
        </div>
      </div>

      <Dialog open={confirmAll} onClose={() => setConfirmAll(false)} label={t('logoutEverywhere')}>
        <div className="stack">
          <h2 className="h2">{t('logoutEverywhere')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {t('logoutEverywhereText')}
          </p>
          <div className="row-wrap">
            <Button className="btn-quiet-danger" onClick={() => void app.logoutEverywhere()}>
              {t('logoutEverywhere')}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmAll(false)}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
