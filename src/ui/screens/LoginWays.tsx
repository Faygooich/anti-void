import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { useStore } from '../hooks';
import { Button, Note } from '../primitives/controls';
import { Icon } from '../icons';
import { penStroke } from '../sketch/handDrawn';
import { fetchLoginOptions, ServerBackend, type LoginOptions } from '../../backend/ServerBackend';
import type { LoginProvider } from '../../backend/types';

type Pt = readonly [number, number];

/** Google's «G» with the pen of Церетэл's cap (CapIcon): an open ring and the bar into its middle. */
const G_LINE: readonly Pt[] = [
  [23.8, 8.2],
  [17.9, 5.2],
  [11.4, 6],
  [6.5, 10.5],
  [5, 17],
  [7.6, 23.1],
  [13.2, 26.6],
  [19.8, 26.3],
  [25, 22.3],
  [27, 16],
  [16.5, 16.2],
];

export function GoogleIcon(props: { size: number }) {
  const d = useMemo(() => penStroke(G_LINE, 'google-g'), []);
  return (
    <svg className="pen-icon" width={props.size} height={props.size} viewBox="0 0 32 32" aria-hidden>
      <path d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Telegram is the paper plane of the home screen's «ТГк игры». */
function ProviderIcon(props: { provider: LoginProvider }) {
  return props.provider === 'google' ? <GoogleIcon size={20} /> : <Icon name="plane" size={18} className="login-plane" />;
}

// ── Telegram's widget ───────────────────────────────────────
type TelegramUser = Record<string, string | number>;
interface TelegramLogin {
  auth(options: { bot_id: number; request_access?: string; lang?: string }, callback: (user: TelegramUser | false) => void): void;
}
declare global {
  interface Window {
    Telegram?: { Login?: TelegramLogin };
  }
}

let widget: Promise<boolean> | null = null;
/** Loads Telegram's widget script once; its popup has to open inside the click, so it is loaded beforehand. */
function loadTelegram(): Promise<boolean> {
  widget ??= new Promise<boolean>((resolve) => {
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.onload = () => resolve(!!window.Telegram?.Login);
    s.onerror = () => {
      widget = null;
      resolve(false);
    };
    document.head.appendChild(s);
  });
  return widget;
}

/** Telegram's popup «Войти через Telegram»; its signed data, or null when closed or not loaded. Call it inside a click. */
function telegramPopup(botId: number, lang: string): Promise<TelegramUser | null> {
  const login = window.Telegram?.Login;
  if (!login) return Promise.resolve(null);
  return new Promise((resolve) => login.auth({ bot_id: botId, lang }, (user) => resolve(user || null)));
}

/** Which outside ways the server has keys for; Telegram's script is loaded as soon as it is on. */
function useLoginOptions(): LoginOptions | null {
  const app = useApp();
  const url = useStore(app.serverUrl);
  const [options, setOptions] = useState<LoginOptions | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    void fetchLoginOptions(url).then((o) => {
      if (!alive) return;
      setOptions(o);
      if (o.telegram) void loadTelegram();
    });
    return () => {
      alive = false;
    };
  }, [url]);
  return options;
}

/** The sign-in screen's «или войти через»: only the ways the server has keys for. */
export function OutsideLogin(props: { onResult(error: MessageKey | null): void }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const busy = useStore(app.busy);
  const options = useLoginOptions();
  // Google and Telegram are tucked away: only a player who says they are not from Russia sees them.
  const [shown, setShown] = useState(false);
  if (!options || (!options.telegram && !options.google)) return null;
  const telegram = options.telegram;
  return (
    <div className="stack-sm login-outside">
      <button type="button" className="tiny muted center login-abroad" data-act="login-abroad" aria-expanded={shown} onClick={() => setShown((v) => !v)}>
        {t('loginAbroad')}
      </button>
      {shown && <span className="tiny muted center">{t('loginOr')}</span>}
      {shown && (
      <div className="row-wrap" style={{ justifyContent: 'center' }}>
        {telegram && (
          <Button
            disabled={busy}
            data-login="telegram"
            onClick={() =>
              void telegramPopup(telegram, lang).then(async (data) => {
                if (data) props.onResult((await app.signInWith({ telegram: data }))?.error ?? null);
              })
            }
          >
            <ProviderIcon provider="telegram" />
            <span className="login-name">{t('loginTelegram')}</span>
          </Button>
        )}
        {options.google && (
          <Button disabled={busy} data-login="google" onClick={() => void app.signInWithGoogle().then((e) => e && props.onResult(e))}>
            <ProviderIcon provider="google" />
            <span className="login-name">{t('loginGoogle')}</span>
          </Button>
        )}
      </div>
      )}
    </div>
  );
}

/** «Вход через» in «Аккаунт» → «Общее»: a row for each way the server has keys for. */
export function LoginLinks() {
  const app = useApp();
  const { t, lang } = useI18n();
  const backend = useStore(app.backend);
  const busy = useStore(app.busy);
  const options = useLoginOptions();
  // The way being tied (its row shows the password field), and what the last action said.
  const [linking, setLinking] = useState<LoginProvider | null>(null);
  const [password, setPassword] = useState('');
  const [result, setResult] = useState<{ tone: 'calm' | 'error'; key: MessageKey } | null>(null);
  if (!(backend instanceof ServerBackend) || !options) return null;
  const ways = (['telegram', 'google'] as const).filter((p) => (p === 'telegram' ? !!options.telegram : options.google));
  if (!ways.length) return null;
  const linked = backend.account.logins ?? [];

  const link = (p: LoginProvider) => {
    setResult(null);
    if (p === 'google') {
      void app.linkGoogle(password).then((e) => e && setResult({ tone: 'error', key: e }));
      return;
    }
    // The popup opens inside this click; the password goes with what Telegram gives back.
    void telegramPopup(options.telegram!, lang).then(async (data) => {
      if (!data) return;
      const e = await app.linkTelegram(password, data);
      setResult(e ? { tone: 'error', key: e } : null);
      if (!e) {
        setLinking(null);
        setPassword('');
      }
    });
  };

  const unlink = async (p: LoginProvider) => {
    const e = await app.unlinkLogin(p);
    setResult(e ? { tone: 'error', key: e } : null);
  };

  return (
    <section className="stack">
      <span className="h3">{t('loginWaysTitle')}</span>
      <span className="tiny muted">{t('loginWaysNote')}</span>
      {ways.map((p) => {
        const on = linked.includes(p);
        return (
          <div key={p} className="stack-sm" data-login-row={p}>
            <div className="login-row">
              <ProviderIcon provider={p} />
              <span className="login-name">{t(p === 'telegram' ? 'loginTelegram' : 'loginGoogle')}</span>
              <span className="muted small login-state">{t(on ? 'loginStateOn' : 'loginStateOff')}</span>
              {on ? (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void unlink(p)}>
                  {t('loginUnlink')}
                </Button>
              ) : (
                linking !== p && (
                  <Button
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setLinking(p);
                      setPassword('');
                      setResult(null);
                    }}
                  >
                    {t('loginLink')}
                  </Button>
                )
              )}
            </div>
            {!on && linking === p && (
              <div className="login-confirm">
                <label className="field">
                  <span>{t('currentPassword')}</span>
                  <input className="input" type="password" value={password} autoFocus autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
                </label>
                <div className="row-wrap">
                  <Button variant="primary" size="sm" disabled={busy || !password} data-act="link-confirm" onClick={() => link(p)}>
                    {t('loginLink')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setLinking(null)}>
                    {t('cancel')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {result && <Note tone={result.tone}>{t(result.key)}</Note>}
    </section>
  );
}
