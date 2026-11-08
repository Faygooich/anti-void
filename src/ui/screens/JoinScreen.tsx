import { useState } from 'react';
import { useApp } from '../../app/App';
import { IS_PAGES } from '../../config/target';
import { useI18n, type MessageKey } from '../../i18n';
import { answerManualInvite } from '../../network/signaling/ManualSignaling';
import { copyText } from '../hooks';
import { Button, Note, Section } from '../primitives/controls';

/** Pages build, guest side of the serverless fallback: paste the host's invitation, send back the answer. */
function ManualJoin() {
  const app = useApp();
  const { t } = useI18n();
  const [invite, setInvite] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const make = async () => {
    setError(false);
    try {
      const res = await answerManualInvite(invite);
      setAnswer(res.text);
      void res.link.then((link) => app.joinManual(link)).catch(() => setError(true));
    } catch {
      setError(true);
    }
  };
  return (
    <div className="stack">
      <span className="small muted">{t('manualExplain')}</span>
      <label className="field">
        <span>{t('manualGuestStep1')}</span>
        <textarea className="input textarea-code" value={invite} placeholder={t('pasteHere')} onChange={(e) => setInvite(e.target.value)} />
      </label>
      {!answer && (
        <div>
          <Button size="sm" variant="primary" disabled={!invite.trim()} onClick={() => void make()}>
            {t('makeAnswer')}
          </Button>
        </div>
      )}
      {answer && (
        <div className="stack-sm">
          <span className="small">{t('manualGuestStep2')}</span>
          <textarea className="input textarea-code" readOnly value={answer} onFocus={(e) => e.target.select()} />
          <div className="row">
            <Button size="sm" onClick={() => void copyText(answer)}>
              {t('copy')}
            </Button>
            <span className="row small muted">
              <span className="spinner" style={{ width: 14, height: 14 }} /> {t('waitingConnection')}
            </span>
          </div>
        </div>
      )}
      {error && <Note tone="error">{t('badInvite')}</Note>}
    </div>
  );
}

/** Enter someone's subspace by its @id (and its password, if it has one). The window of «Сабспейсы», one field wide. */
export function JoinScreen(props: { prefill: string; needPassword: boolean; error: MessageKey | null }) {
  const app = useApp();
  const { t } = useI18n();
  // The @ is drawn in front of the field, so the text itself never has one.
  const [handle, setHandle] = useState(props.prefill.replace(/^@+/, ''));
  const [password, setPassword] = useState('');
  const [error, setError] = useState<MessageKey | null>(props.error);
  const submit = () => setError(app.requestEnter(handle, props.needPassword ? password : null));
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') submit();
  };
  return (
    <div className="screen">
      <div className="card idw float-in">
        <div className="subs-top">
          <Button size="sm" variant="ghost" onClick={() => app.home()}>
            {t('back')}
          </Button>
          <div className="subs-title">
            <h2 className="h2">{t('joinTitle')}</h2>
            <span className="tiny muted">{IS_PAGES ? t('joinTextPages') : t('joinText')}</span>
          </div>
        </div>
        <label className="subs-search idw-field">
          <span aria-hidden>@</span>
          <input
            className="idw-input"
            value={handle}
            autoFocus={!props.needPassword}
            maxLength={40}
            placeholder={t('handlePlaceholder').replace(/^@/, '')}
            aria-label={t('handlePlaceholder')}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setHandle(e.target.value.replace(/^@+/, ''));
              setError(null);
            }}
            onKeyDown={onKey}
          />
        </label>
        {props.needPassword && (
          <label className="field">
            <span>{t('roomPassword')}</span>
            <input className="input" type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={onKey} />
          </label>
        )}
        {error && <Note tone="error">{t(error, { handle: `@${handle}` })}</Note>}
        {!error && props.needPassword && <Note tone="calm">{t('join_passwordRequired')}</Note>}
        <Button variant="primary" size="big" disabled={!handle.trim() || (props.needPassword && !password)} onClick={submit}>
          {t('connect')}
        </Button>
        {IS_PAGES && (
          <Section title={t('withoutServer')}>
            <ManualJoin />
          </Section>
        )}
      </div>
    </div>
  );
}
