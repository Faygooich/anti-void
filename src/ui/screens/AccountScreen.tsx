import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { useStore } from '../hooks';
import { Button, Note, Segmented, Toggle } from '../primitives/controls';
import { InfoTip } from '../primitives/InfoTip';
import { Dialog } from '../primitives/Dialog';
import { PasswordMeter } from '../primitives/PasswordMeter';
import { InkMeter } from '../primitives/InkMeter';
import { PASSWORD_HINT_MAX, passwordLevel } from '../../model/passwordStrength';
import { ServerBackend } from '../../backend/ServerBackend';
import { startTutorial } from '../../tutorial/startTutorial';
import { CapIcon } from '../tutorial/CapIcon';
import { penStroke } from '../sketch/handDrawn';
import { LoginLinks } from './LoginWays';

type Result = { tone: 'calm' | 'error'; key: MessageKey } | null;

/** The window's pages, as the tabs of «Сабспейсы»: what one looks at often first, deleting last. */
const TABS = ['main', 'password', 'name', 'delete'] as const;
type Tab = (typeof TABS)[number];

const MB = 1024 * 1024;
/** «Расширить» under «Память»: off while /space is reachable only by its direct link (ЮKassa is looking at it). */
const SPACE_LINK = false;

/** Megabytes for the memory meter: one decimal under 10 (in the reader's language), whole above. */
function mb(bytes: number, lang: string): string {
  const v = bytes / MB;
  return v < 10 ? v.toLocaleString(lang, { maximumFractionDigits: 1 }) : String(Math.round(v));
}

/**
 * «Память»: what the account's uploads take of its limit, as the password meter. The ink is green
 * up to 70%, yellow to 90%, red beyond; the staff (no limit) gets only the number.
 */
function StorageMeter() {
  const app = useApp();
  const { t, lang } = useI18n();
  const backend = useStore(app.backend);
  const [usage, setUsage] = useState<{ used: number; limit: number | null } | null>(null);

  useEffect(() => {
    if (!(backend instanceof ServerBackend)) return;
    let alive = true;
    void backend.storageUsage().then((u) => alive && setUsage(u));
    return () => {
      alive = false;
    };
  }, [backend]);

  if (!usage) return null;
  if (usage.limit === null) return <span className="muted">{t('storageNoLimit', { used: mb(usage.used, lang) })}</span>;
  const share = usage.used / usage.limit;
  return (
    <>
      <InkMeter
        fill={usage.used > 0 ? Math.max(0.03, share) : 0}
        tone={share < 0.7 ? 'strong' : share < 0.9 ? 'medium' : 'weak'}
        label={t('storageUsage', { used: mb(usage.used, lang), limit: String(Math.round(usage.limit / MB)) })}
      />
      {/* «Расширение памяти» at /space: hidden (only by the direct link) until its payments go live. */}
      {SPACE_LINK && (
        <button type="button" className="link-btn small acct-space-link" onClick={() => app.openSpace()}>
          {t('spaceOpen')}
        </button>
      )}
    </>
  );
}

function PasswordInput(props: { label: string; value: string; onChange(v: string): void; autoComplete: string }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input className="input" type="password" value={props.value} autoComplete={props.autoComplete} onChange={(e) => props.onChange(e.target.value)} />
    </label>
  );
}

/** «Мне есть 14 / мне есть 18»: the player's own word, a plate that rides between the two. Nothing chosen until they say. */
export function AgePick(props: { age: 14 | 18 | null; onChange(age: 14 | 18): void }) {
  const { t } = useI18n();
  return (
    <Segmented<'14' | '18' | ''>
      className="age-pick"
      value={props.age === null ? '' : (String(props.age) as '14' | '18')}
      options={[
        { value: '14', label: t('age14') },
        { value: '18', label: t('age18') },
      ]}
      onChange={(v) => v && props.onChange(v === '18' ? 18 : 14)}
    />
  );
}

/**
 * «Аккаунт», in the look of «Сабспейсы» and «Мои Матии»: «Назад» and the title on one line, pages
 * as tabs under a pen line. «Общее» (memory, age, Telegram / Google, the tutorial, signing out), «Пароль» (with its
 * hint), «Имя», «Удаление».
 */
export function AccountScreen() {
  const app = useApp();
  const { t } = useI18n();
  const backend = useStore(app.backend);
  const busy = useStore(app.busy);
  const [tab, setTab] = useState<Tab>('main');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [logoutOthers, setLogoutOthers] = useState(true);
  const [pwResult, setPwResult] = useState<Result>(null);
  const [name, setName] = useState(backend?.account.username ?? '');
  const [namePassword, setNamePassword] = useState('');
  const [nameResult, setNameResult] = useState<Result>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  // The password hint: what is on the server (null until known) and what is being typed.
  const [savedHint, setSavedHint] = useState<string | null>(null);
  const [hint, setHint] = useState('');
  const [hintResult, setHintResult] = useState<Result>(null);
  const [ageResult, setAgeResult] = useState<Result>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteResult, setDeleteResult] = useState<Result>(null);
  const tabUnderline = useMemo(() => penStroke([[2, 3], [98, 3.4]], 'acct-tab'), []);
  const server = backend instanceof ServerBackend;
  const admin = backend?.account.role === 'admin';

  useEffect(() => {
    if (!(backend instanceof ServerBackend)) return;
    let alive = true;
    void backend.passwordHint().then((h) => {
      if (!alive) return;
      setSavedHint(h ?? '');
      setHint(h ?? '');
    });
    return () => {
      alive = false;
    };
  }, [backend]);

  const saveHint = async () => {
    const text = hint.trim().replace(/\s+/g, ' ');
    const error = await app.setPasswordHint(text);
    setHintResult(error ? { tone: 'error', key: error } : null);
    if (!error) {
      setSavedHint(text);
      setHint(text);
    }
  };

  const changePassword = async () => {
    if (next !== repeat) return setPwResult({ tone: 'error', key: 'auth_mismatch' });
    const error = await app.changePassword(current, next, logoutOthers);
    setPwResult(error ? { tone: 'error', key: error } : null);
    if (!error) {
      setCurrent('');
      setNext('');
      setRepeat('');
    }
  };

  const changeName = async () => {
    const error = await app.changeUsername(name, namePassword);
    setNameResult(error ? { tone: 'error', key: error } : null);
    if (!error) setNamePassword('');
  };

  const saveAge = async (age: 14 | 18) => {
    const error = await app.setAge(age);
    setAgeResult(error ? { tone: 'error', key: error } : null);
  };

  const deleteAccount = async () => {
    setConfirmDelete(false);
    // On success the app signs out and goes to the login screen: this screen is gone by then.
    const error = await app.deleteAccount(deletePassword);
    if (error) setDeleteResult({ tone: 'error', key: error });
  };

  return (
    <div className="screen subs-screen">
      <div className="card worlds acct float-in">
        <div className="subs-top">
          <Button size="sm" variant="ghost" onClick={() => app.home()}>
            {t('back')}
          </Button>
          <span className="subs-title-row">
            <h2 className="h2">{t('account')}</h2>
          </span>
          <span className="muted acct-who">
            @{backend?.account.username}
            {backend && backend.account.role !== 'user' && ` · ${t(`staff_${backend.account.role}` as MessageKey)}`}
          </span>
        </div>

        <div className="subs-tabs" role="group" aria-label={t('account')}>
          {TABS.map((id) => (
            <button key={id} type="button" className="subs-tab" data-tab={id} aria-pressed={id === tab} onClick={() => setTab(id)}>
              {t(`acctTab_${id}` as MessageKey)}
              {id === tab && (
                <svg className="subs-tab-line" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden>
                  <path d={tabUnderline} />
                </svg>
              )}
            </button>
          ))}
        </div>

        {tab === 'main' && (
          <div className="acct-pane stack-lg">
            {server && (
              <section className="stack">
                <span className="h3">{t('storageTitle')}</span>
                <StorageMeter />
              </section>
            )}
            {server && (
              <section className="stack">
                <span className="h3">{t('ageTitle')}</span>
                <AgePick age={backend.account.age ?? null} onChange={(age) => void saveAge(age)} />
                <span className="tiny muted">{t('ageNote')}</span>
                {ageResult && <Note tone={ageResult.tone}>{t(ageResult.key)}</Note>}
              </section>
            )}
            <LoginLinks />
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
        )}

        {tab === 'password' && (
          <div className="acct-pane stack-lg">
            <section className="stack">
              <span className="h3">{t('changePassword')}</span>
              <PasswordInput label={t('currentPassword')} value={current} onChange={setCurrent} autoComplete="current-password" />
              <PasswordInput label={t('newPassword')} value={next} onChange={setNext} autoComplete="new-password" />
              <PasswordMeter password={next} username={backend?.account.username} />
              <PasswordInput label={t('passwordRepeat')} value={repeat} onChange={setRepeat} autoComplete="new-password" />
              <Toggle label={t('logoutOtherDevices')} checked={logoutOthers} onChange={setLogoutOthers} />
              <div>
                <Button variant="primary" disabled={busy || !current || !next || passwordLevel(next, backend?.account.username) === 'weak'} onClick={() => void changePassword()}>
                  {t('changePassword')}
                </Button>
              </div>
              {pwResult && <Note tone={pwResult.tone}>{t(pwResult.key)}</Note>}
            </section>

            <hr className="divider" />
            <section className="stack">
              <span className="h3">{t('passwordHintTitle')}</span>
              <label className="field">
                <span>{t('passwordHintNote')}</span>
                <input
                  className="input"
                  value={hint}
                  maxLength={PASSWORD_HINT_MAX}
                  autoComplete="off"
                  disabled={savedHint === null}
                  onChange={(e) => {
                    setHint(e.target.value);
                    setHintResult(null);
                  }}
                />
              </label>
              <div>
                <Button disabled={busy || savedHint === null || hint.trim().replace(/\s+/g, ' ') === savedHint} onClick={() => void saveHint()}>
                  {t('save')}
                </Button>
              </div>
              {hintResult && <Note tone={hintResult.tone}>{t(hintResult.key)}</Note>}
            </section>
          </div>
        )}

        {tab === 'name' && (
          <div className="acct-pane stack">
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
          </div>
        )}

        {tab === 'delete' && (
          <div className="acct-pane stack">
            <span className="h3">{t('deleteAccount')}</span>
            {admin ? (
              <p className="muted" style={{ margin: 0 }}>
                {t('deleteAccountAdmin')}
              </p>
            ) : (
              <>
                <p className="muted" style={{ margin: 0 }}>
                  {t('deleteAccountText')}
                </p>
                <p className="muted" style={{ margin: 0 }}>
                  {t('deleteAccountBack')}
                </p>
                <PasswordInput label={t('currentPassword')} value={deletePassword} onChange={setDeletePassword} autoComplete="current-password" />
                <div>
                  <Button className="btn-quiet-danger" disabled={busy || !server || !deletePassword} onClick={() => setConfirmDelete(true)}>
                    {t('deleteAccount')}
                  </Button>
                </div>
                {deleteResult && <Note tone={deleteResult.tone}>{t(deleteResult.key)}</Note>}
              </>
            )}
          </div>
        )}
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

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} label={t('deleteAccount')}>
        <div className="stack">
          <h2 className="h2">{t('deleteAccount')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {t('deleteAccountBack')}
          </p>
          <div className="row-wrap">
            <Button className="btn-quiet-danger" data-act="delete-account" onClick={() => void deleteAccount()}>
              {t('deleteAccount')}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
