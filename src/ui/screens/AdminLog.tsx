import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { AuditItem } from '../../backend/ServerBackend';
import { useI18n, type MessageKey } from '../../i18n';
import { Button, Note } from '../primitives/controls';

/** Admin only: what the staff did over the last two weeks, newest first; some actions can be taken back. */
export function AdminLog() {
  const app = useApp();
  const { t, lang } = useI18n();
  const [log, setLog] = useState<AuditItem[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  const load = useCallback(async () => {
    const api = app.adminApi();
    if (!api) return;
    try {
      setLog(await api.adminLog());
    } catch {
      setError('somethingWrong');
    }
  }, [app]);
  useEffect(() => void load(), [load]);

  const undo = async (id: number) => {
    setError(null);
    try {
      await app.adminApi()!.adminUndo(id);
    } catch {
      setError('adminForbidden');
    }
    await load();
  };
  const when = (ms: number) => new Date(ms).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="stack">
      <span className="tiny muted">{t('adminLogNote')}</span>
      {error && <Note tone="error">{t(error)}</Note>}
      {log && log.length === 0 && <span className="small muted">{t('adminLogEmpty')}</span>}
      <div className="world-list scroll">
        {log?.map((e) => (
          <div key={e.id} className="world-row" style={{ cursor: 'default', alignItems: 'flex-start' }}>
            <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
              <span className="small" style={{ overflowWrap: 'anywhere' }}>
                <strong>@{e.staffName}</strong> {t(`log_${e.action}` as MessageKey)} {e.target}
                {e.undoneAt !== null && <span className="muted"> · {t('adminLogUndone')}</span>}
              </span>
              {e.detail && <span className="tiny muted" style={{ overflowWrap: 'anywhere' }}>{e.detail}</span>}
              <span className="tiny muted">{when(e.at)}</span>
            </span>
            {e.undoable && (
              <Button size="sm" onClick={() => void undo(e.id)}>
                {t('adminLogUndo')}
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
