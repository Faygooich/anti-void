import { useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { useStore } from '../hooks';
import { Button, Note, Segmented } from '../primitives/controls';
import type { BanInfo } from '../../backend/ServerBackend';
import { banUntilText } from './AdminScreen';
import { ServerField } from './ServerField';

/** Server build, when no Anti-void server was found: where is it? */
export function ServerScreen() {
  const { t } = useI18n();
  return (
    <div className="screen">
      <div className="card stack-lg center stagger" style={{ width: 'min(440px, 100%)' }}>
        <div className="stack-sm center">
          <h1 className="title">{t('appName')}</h1>
          <span className="muted small">{t('serverNeeded')}</span>
        </div>
        <ServerField />
      </div>
    </div>
  );
}

/** Log in or create an account on the server — one short form. */
export function AuthScreen() {
  const app = useApp();
  const { t, lang, setLang } = useI18n();
  const busy = useStore(app.busy);
  const serverUrl = useStore(app.serverUrl);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [ban, setBan] = useState<BanInfo | null>(null);

  const submit = async () => {
    if (mode === 'register' && password !== repeat) return setError('auth_mismatch');
    const result = await app.authenticate(mode, username, password);
    setError(result?.error ?? null);
    setBan(result?.ban ?? null);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') void submit();
  };

  return (
    <div className="screen">
      <div className="card stack-lg stagger" style={{ width: 'min(400px, 100%)' }}>
        <div className="stack-sm center">
          <h1 className="title">{t('appName')}</h1>
          <span className="muted small">{t('authText')}</span>
        </div>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Segmented<'login' | 'register'>
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
            }}
            options={[
              { value: 'login', label: t('login') },
              { value: 'register', label: t('register') },
            ]}
          />
        </div>
        <div className="stack">
          <label className="field">
            <span>{t('username')}</span>
            <input className="input" value={username} autoFocus autoComplete="username" maxLength={24} placeholder="matia_fan" onChange={(e) => setUsername(e.target.value)} onKeyDown={onKey} />
          </label>
          <label className="field">
            <span>{t('password')}</span>
            <input className="input" type="password" value={password} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} onChange={(e) => setPassword(e.target.value)} onKeyDown={onKey} />
          </label>
          {mode === 'register' && (
            <label className="field">
              <span>{t('passwordRepeat')}</span>
              <input className="input" type="password" value={repeat} autoComplete="new-password" onChange={(e) => setRepeat(e.target.value)} onKeyDown={onKey} />
            </label>
          )}
          {mode === 'register' && <span className="tiny muted">{t('usernameHint')}</span>}
          {error && (
            <Note tone="error">
              <div className="stack-sm">
                <span>{t(error)}</span>
                {ban && (
                  <span className="small">
                    {ban.reason && `${t('banReason')}: ${ban.reason} · `}
                    {banUntilText(ban.until, lang, t)}
                  </span>
                )}
              </div>
            </Note>
          )}
          <Button variant="primary" size="big" disabled={busy || !username.trim() || !password} onClick={() => void submit()}>
            {mode === 'login' ? t('login') : t('register')}
          </Button>
        </div>
        <div className="row-wrap" style={{ justifyContent: 'center' }}>
          <span className="tiny muted">{serverUrl}</span>
          <button type="button" className="link-btn" onClick={() => app.changeServer()}>
            {t('changeServer')}
          </button>
          <span className="muted">·</span>
          <button type="button" className="link-btn" onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}>
            {t('langSwitch')}
          </button>
        </div>
      </div>
    </div>
  );
}
