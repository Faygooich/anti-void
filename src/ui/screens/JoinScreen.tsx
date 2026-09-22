import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { Hosting } from '../../app/AppController';
import { useI18n, type MessageKey } from '../../i18n';
import { answerManualInvite } from '../../network/signaling/ManualSignaling';
import { copyText, useStore } from '../hooks';
import { Button, Note, Section, Segmented } from '../primitives/controls';
import { ServerField } from './ServerField';

/** Guest side of the serverless fallback: paste the host's invitation, send back the answer. */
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

export function JoinScreen(props: { prefill: string }) {
  const app = useApp();
  const { t } = useI18n();
  const serverUrl = useStore(app.serverUrl);
  const hosting = useStore(app.hosting);
  const [code, setCode] = useState(props.prefill);
  const [error, setError] = useState<MessageKey | null>(null);
  const [via, setViaState] = useState<Hosting>(hosting === 'server' && serverUrl ? 'server' : 'p2p');
  const [touched, setTouched] = useState(false);
  const setVia = (v: Hosting) => {
    setTouched(true);
    setViaState(v);
  };
  // The server is detected asynchronously; follow it until the user picks a mode themselves.
  useEffect(() => {
    if (!touched) setViaState(hosting === 'server' && serverUrl ? 'server' : 'p2p');
  }, [hosting, serverUrl, touched]);
  const submit = () => {
    const err = app.requestJoin(code, via);
    setError(err as MessageKey | null);
  };
  return (
    <div className="screen">
      <div className="card stack-lg stagger" style={{ width: 'min(440px, 100%)' }}>
        <div className="stack-sm center">
          <h2 className="h2">{t('joinTitle')}</h2>
          <span className="muted small">{t('joinText')}</span>
        </div>
        <div className="stack">
          <input
            className="input input-code"
            value={code}
            autoFocus
            maxLength={12}
            placeholder={t('codePlaceholder')}
            onChange={(e) => {
              setCode(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
            }}
          />
          <div className="row" style={{ justifyContent: 'center' }}>
            <Segmented<Hosting>
              value={via}
              onChange={setVia}
              options={[
                { value: 'p2p', label: 'P2P' },
                { value: 'server', label: t('joinViaServer') },
              ]}
            />
          </div>
          {via === 'server' && (
            <div className="row" style={{ justifyContent: 'center' }}>
              <ServerField />
            </div>
          )}
          {error && <Note tone="error">{t(error)}</Note>}
          <Button variant="primary" size="big" disabled={via === 'server' && !serverUrl} onClick={submit}>
            {t('connect')}
          </Button>
        </div>
        <Section title={t('withoutServer')}>
          <ManualJoin />
        </Section>
        <button type="button" className="link-btn" style={{ alignSelf: 'center' }} onClick={() => app.home()}>
          {t('back')}
        </button>
      </div>
    </div>
  );
}
