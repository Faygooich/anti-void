import { useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import type { StaffNotice } from '../../model/sanctions';
import { useStore } from '../hooks';
import { Button, Note } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';

/** The words of one message from the staff: its title and what it says. */
function words(n: StaffNotice, t: (k: MessageKey, p?: Record<string, string | number>) => string, locale: string): { title: string; text: string } {
  const reason = t('noticeReason', { reason: n.reason });
  if (n.kind === 'warning') return { title: t('notice_warning'), text: n.reason };
  if (n.kind === 'rename') return { title: t('notice_rename'), text: `${t('noticeRenameText', { name: n.detail })} ${reason}` };
  if (n.kind === 'reset') return { title: t('notice_reset'), text: `${t(`reset_${n.detail}` as MessageKey)}. ${reason}` };
  const [kind = '', until = '0'] = n.detail.split('|');
  return { title: t('notice_sanction', { what: t(`sanction_${kind}` as MessageKey) }), text: `${t('noticeSanctionText', { until: new Date(Number(until)).toLocaleString(locale) })} ${reason}` };
}

/**
 * What the staff has left for the player: one window at a time, closed only by «Понял», and - when
 * the staff took the name away - the window that asks for a new one and lets nothing else on.
 */
export function NoticeHost() {
  const app = useApp();
  const { t, lang } = useI18n();
  const notices = useStore(app.staffNotices);
  const mustRename = useStore(app.mustRename);
  const [name, setName] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const first = notices[0];
  const shown = first ? words(first, t, lang === 'ru' ? 'ru-RU' : 'en-GB') : null;

  const choose = async () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    setError(null);
    const failed = await app.forcedRename(name.trim());
    setBusy(false);
    if (failed) setError(failed);
    else setName('');
  };

  return (
    <>
      <Dialog open={!!first} label={shown?.title ?? ''} width={400}>
        {first && shown && (
          <div className="stack">
            <h2 className="h2">{shown.title}</h2>
            <p style={{ margin: 0, overflowWrap: 'anywhere' }}>{shown.text}</p>
            <div className="row-wrap">
              <Button variant="primary" onClick={() => app.noticeSeen(first.id)}>
                {t('noticeOk')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog open={mustRename && !first} label={t('forcedTitle')} width={400}>
        <div className="stack">
          <h2 className="h2">{t('forcedTitle')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {t('forcedText')}
          </p>
          <input className="input" value={name} maxLength={24} autoFocus aria-label={t('username')} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void choose()} />
          {error && <Note tone="error">{t(error)}</Note>}
          <div className="row-wrap">
            <Button variant="primary" disabled={busy || !name.trim()} onClick={() => void choose()}>
              {t('forcedDo')}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
