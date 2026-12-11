import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { REPORT_TEXT_MAX } from '../../model/reports';
import { useStore } from '../hooks';
import { Button, Note } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { Icon } from '../icons';
import { openReport, reportAsk, type ReportAsk } from './reportStore';

/** The words the server's refusals get here, in place of the account screens' general ones. */
const ERRORS: Partial<Record<string, MessageKey>> = { auth_tooMany: 'reportLimit', auth_notFound: 'reportGone', auth_roomNotFound: 'reportGone' };

/**
 * One window for everything players send the staff: a note to «Поддержка» or a complaint about a
 * guestbook entry, a chat line, a Матия or a subspace (opened from anywhere with `openReport`).
 */
export function ReportDialog() {
  const app = useApp();
  const { t } = useI18n();
  const ask = useStore(reportAsk);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [sent, setSent] = useState(false);
  // The window keeps its last ask while it fades out.
  const [shown, setShown] = useState<ReportAsk | null>(null);
  useEffect(() => {
    if (!ask) return;
    setShown(ask);
    setText('');
    setError(null);
    setSent(false);
  }, [ask]);

  const close = () => reportAsk.set(null);
  const kind = shown?.ref.kind ?? 'support';
  const support = kind === 'support';
  const send = async () => {
    if (!shown || busy) return;
    setBusy(true);
    setError(null);
    const failed = await app.sendReport({ text, ref: shown.ref });
    setBusy(false);
    if (failed) return setError(ERRORS[failed] ?? failed);
    setSent(true);
  };

  return (
    <Dialog open={!!ask} onClose={close} label={support ? t('support') : t('complaint')} width={420} phone="pin">
      <div className="stack">
        <h2 className="h2">{support ? t('support') : t('complaint')}</h2>
        {shown && shown.ref.kind !== 'support' && shown.name && <span className="small muted">{t(`reportAbout_${shown.ref.kind}` as MessageKey, { name: shown.name })}</span>}
        {sent ? (
          <>
            <Note tone="calm">{t('reportSent')}</Note>
            <div className="row-wrap">
              <Button variant="primary" onClick={close}>
                {t('close')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <textarea
              className="input"
              rows={5}
              value={text}
              maxLength={REPORT_TEXT_MAX}
              autoFocus
              placeholder={support ? t('supportHint') : t('complaintHint')}
              aria-label={support ? t('supportHint') : t('complaintHint')}
              onChange={(e) => setText(e.target.value)}
            />
            <span className="tiny muted" style={{ textAlign: 'right' }}>
              {text.length}/{REPORT_TEXT_MAX}
            </span>
            {error && <Note tone="error">{t(error)}</Note>}
            <div className="row-wrap">
              <Button variant="primary" disabled={busy || (support && !text.trim())} onClick={() => void send()}>
                {t('reportSend')}
              </Button>
              <Button variant="ghost" onClick={close}>
                {t('cancel')}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** A small flag next to someone's content: a click opens the complaint window for it. */
export function ReportFlag(props: { ask: ReportAsk; className?: string }) {
  const { t } = useI18n();
  return (
    <button type="button" className={`link-btn tiny report-flag ${props.className ?? ''}`} title={t('reportFlag')} aria-label={t('reportFlag')} onClick={() => openReport(props.ask)}>
      <Icon name="flag" />
    </button>
  );
}
