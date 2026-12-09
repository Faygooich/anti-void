import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { useStore } from '../hooks';
import { Button, Note, Segmented } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { REPORT_TEXT_MAX } from '../../model/reports';
import { LangMenu } from '../primitives/LangMenu';
import { PasswordMeter } from '../primitives/PasswordMeter';
import { passwordLevel } from '../../model/passwordStrength';
import type { BanInfo } from '../../backend/ServerBackend';
import { banUntilText } from './AdminScreen';
import { ServerField } from './ServerField';
import { AgePick } from './AccountScreen';
import { OutsideLogin } from './LoginWays';
import { ConsentTicks, type ConsentState } from './Consent';

const SERVER_RETRY_MS = 2500;
/** How long the typed name rests before its password hint is asked for. */
const HINT_DELAY_MS = 450;

/**
 * Server build, when the server did not answer: it keeps asking and opens the game by itself.
 * Only a dev build (Vite apart from the server) also offers to type the server's address.
 */
export function ServerScreen() {
  const app = useApp();
  const { t } = useI18n();
  const [checking, setChecking] = useState(false);
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  const busy = useRef(false);

  const retry = useCallback(async () => {
    if (busy.current || navigator.onLine === false) return;
    busy.current = true;
    setChecking(true);
    try {
      await app.findServer();
    } finally {
      busy.current = false;
      setChecking(false);
    }
  }, [app]);

  useEffect(() => {
    const online = () => {
      setOffline(false);
      void retry();
    };
    const gone = () => setOffline(true);
    addEventListener('online', online);
    addEventListener('offline', gone);
    const timer = setInterval(() => void retry(), SERVER_RETRY_MS);
    return () => {
      removeEventListener('online', online);
      removeEventListener('offline', gone);
      clearInterval(timer);
    };
  }, [retry]);

  return (
    <div className="screen">
      <div className="card stack-lg center stagger" style={{ width: 'min(440px, 100%)' }}>
        <div className="stack-sm center">
          <span className="tiny muted" style={{ letterSpacing: '0.14em', textTransform: 'uppercase' }}>
            {t('serverDownCode')}
          </span>
          <h1 className="title">{t(offline ? 'serverOfflineTitle' : 'serverDownTitle')}</h1>
          <span className="muted small" style={{ maxWidth: '36ch' }}>
            {t(offline ? 'serverOfflineText' : 'serverDownText')}
          </span>
        </div>
        <Button variant="primary" size="big" disabled={checking || offline} onClick={() => void retry()}>
          {t('serverRetry')}
        </Button>
        {import.meta.env.DEV && <ServerField />}
      </div>
    </div>
  );
}

/** Log in or create an account on the server — one short form. */
export function AuthScreen() {
  const app = useApp();
  const { t, lang } = useI18n();
  const busy = useStore(app.busy);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  // «Мне есть 14 / мне есть 18»: said once when the account is made.
  const [age, setAge] = useState<14 | 18 | null>(null);
  // «Правила» + «Согласие»: both ticked, or no account is made (the server checks it too).
  const [consent, setConsent] = useState<ConsentState>({ rules: false, data: false });
  const [error, setError] = useState<MessageKey | null>(null);
  const [ban, setBan] = useState<BanInfo | null>(null);
  // The appeal of the ban: its text while the window is open, null when closed.
  const [appeal, setAppeal] = useState<string | null>(null);
  const [appealNote, setAppealNote] = useState<MessageKey | null>(null);
  // The hint the player left for this name: «Подсказка?» shows once it is known, its text on a click.
  const [hint, setHint] = useState<string | null>(null);
  const [hintOpen, setHintOpen] = useState(false);
  const passwordId = useId();

  useEffect(() => {
    setHint(null);
    setHintOpen(false);
    const name = username.trim();
    if (mode !== 'login' || name.length < 3) return;
    let alive = true;
    const timer = setTimeout(() => void app.passwordHintFor(name).then((h) => alive && setHint(h)), HINT_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [app, mode, username]);

  const submit = async () => {
    if (mode === 'register' && password !== repeat) return setError('auth_mismatch');
    const result = await app.authenticate(mode, username, password, mode === 'register' && age ? age : undefined, mode === 'register' && consent.rules && consent.data);
    setError(result?.error ?? null);
    setBan(result?.ban ?? null);
  };
  const weak = mode === 'register' && passwordLevel(password, username) === 'weak';
  const noAge = mode === 'register' && age === null;
  const noConsent = mode === 'register' && !(consent.rules && consent.data);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !weak && !noAge && !noConsent) void submit();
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
          {/* Not a <label>: the «Подсказка?» button in its head would take the label's clicks. */}
          <div className="field">
            <span className="row pw-head">
              <label htmlFor={passwordId}>{t('password')}</label>
              {hint && !hintOpen && (
                <button type="button" className="link-btn pw-hint-ask" onClick={() => setHintOpen(true)}>
                  {t('passwordHintAsk')}
                </button>
              )}
            </span>
            <input id={passwordId} className="input" type="password" value={password} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} onChange={(e) => setPassword(e.target.value)} onKeyDown={onKey} />
          </div>
          {mode === 'register' && <PasswordMeter password={password} username={username} />}
          {hint && hintOpen && <span className="small pw-hint">{t('passwordHintShown', { hint })}</span>}
          {mode === 'register' && (
            <input className="input" type="password" value={repeat} aria-label={t('passwordRepeat')} autoComplete="new-password" onChange={(e) => setRepeat(e.target.value)} onKeyDown={onKey} />
          )}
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
                {ban && (
                  <Button size="sm" onClick={() => setAppeal('')}>
                    {t('appealBtn')}
                  </Button>
                )}
              </div>
            </Note>
          )}
          {mode === 'register' && (
            <div className="stack-sm">
              <AgePick age={age} onChange={setAge} />
              <span className="tiny muted">{t('ageNote')}</span>
            </div>
          )}
          {mode === 'register' && <ConsentTicks value={consent} onChange={setConsent} />}
          <Button variant="primary" size="big" disabled={busy || !username.trim() || !password || weak || noAge || noConsent} onClick={() => void submit()}>
            {mode === 'login' ? t('login') : t('register')}
          </Button>
          {mode === 'login' && (
            <OutsideLogin
              onResult={(e) => {
                setError(e);
                setBan(null);
              }}
            />
          )}
        </div>
        <div className="row-wrap" style={{ justifyContent: 'center' }}>
          <LangMenu />
        </div>
      </div>
      <Dialog open={appeal !== null} onClose={() => setAppeal(null)} label={t('appealTitle')} width={400}>
        <div className="stack">
          <h2 className="h2">{t('appealTitle')}</h2>
          <span className="small muted">{t('appealHint')}</span>
          {appealNote ? (
            <Note tone={appealNote === 'appealSent' ? 'calm' : 'error'}>{t(appealNote)}</Note>
          ) : (
            <textarea className="input" rows={5} maxLength={REPORT_TEXT_MAX} value={appeal ?? ''} autoFocus onChange={(e) => setAppeal(e.target.value)} />
          )}
          <div className="row-wrap">
            {!appealNote && (
              <Button
                variant="primary"
                disabled={!appeal?.trim()}
                onClick={async () => {
                  const code = await app.appealBan(username, password, appeal ?? '');
                  setAppealNote(code === null ? 'appealSent' : code === 'appealUsed' ? 'appealUsed' : 'somethingWrong');
                }}
              >
                {t('appealSend')}
              </Button>
            )}
            <Button variant="ghost" onClick={() => { setAppeal(null); setAppealNote(null); }}>
              {t('close')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
