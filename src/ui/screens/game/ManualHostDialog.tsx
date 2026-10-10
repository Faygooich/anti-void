import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n';
import type { ManualInvite, NetworkSession } from '../../../network/RoomManager';
import { copyText } from '../../hooks';
import { Button, Note } from '../../primitives/controls';
import { InfoTip } from '../../primitives/InfoTip';
import { Dialog } from '../../primitives/Dialog';

type Invite = ManualInvite;

/** Host side of the serverless fallback: send an invitation, paste the guest's answer. */
export function ManualHostDialog(props: { open: boolean; session: NetworkSession; onClose(): void }) {
  const { t } = useI18n();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [answer, setAnswer] = useState('');
  const [state, setState] = useState<'idle' | 'making' | 'waiting' | 'done' | 'bad'>('idle');

  useEffect(() => {
    if (!props.open) {
      setInvite(null);
      setAnswer('');
      setState('idle');
    }
  }, [props.open]);

  const make = async () => {
    setState('making');
    if (props.session.createManualInvite) setInvite(await props.session.createManualInvite());
    setState('idle');
  };

  const accept = async () => {
    if (!invite) return;
    setState('waiting');
    try {
      await invite.accept(answer);
      setState('done');
    } catch {
      setState('bad');
    }
  };

  return (
    <Dialog open={props.open} onClose={props.onClose} width={460} label={t('manualTitle')}>
      <div className="stack">
        <h2 className="h2 field-label">
          {t('manualTitle')}
          <InfoTip id={['manualExplain']} title={t('manualTitle')} />
        </h2>
        {!invite ? (
          <div>
            <Button variant="primary" disabled={state === 'making'} onClick={() => void make()}>
              {state === 'making' ? t('waitingConnection') : t('makeInvite')}
            </Button>
          </div>
        ) : (
          <>
            <label className="field">
              <span>{t('manualHostStep1')}</span>
              <textarea className="input textarea-code" readOnly value={invite.text} onFocus={(e) => e.target.select()} />
            </label>
            <div>
              <Button size="sm" onClick={() => void copyText(invite.text)}>
                {t('copy')}
              </Button>
            </div>
            <label className="field">
              <span>{t('manualHostStep2')}</span>
              <textarea className="input textarea-code" value={answer} placeholder={t('pasteHere')} onChange={(e) => setAnswer(e.target.value)} />
            </label>
            {state === 'bad' && <Note tone="error">{t('badInvite')}</Note>}
            {state === 'done' && <Note tone="calm">{t('connected')}</Note>}
            <div className="row">
              <Button variant="primary" disabled={!answer.trim() || state === 'waiting' || state === 'done'} onClick={() => void accept()}>
                {state === 'waiting' ? t('waitingConnection') : t('accept')}
              </Button>
              <Button variant="ghost" onClick={props.onClose}>
                {t('close')}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
