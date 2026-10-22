import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import type { LadderStep, PunishmentMark } from '../../model/ladder';
import { leftText } from '../timeLeft';
import { RESET_KINDS, SANCTION_KINDS, SANCTION_MINUTES, type ResetKind, type SanctionKind } from '../../model/sanctions';
import { Button, Note, Select } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import type { ReportPerson } from './AdminReports';

type Action = 'warn' | 'mute' | 'restrict' | 'rename' | 'reset';
const ACTIONS: Action[] = ['warn', 'mute', 'restrict', 'rename', 'reset'];
/** What can be shut besides the chat. */
const SHUTTABLE = SANCTION_KINDS.filter((k) => k !== 'mute');

/** Staff: a warning, a mute, a shut thing, a new name or a reset for one player; every one needs a reason. */
export function PunishDialog(props: { user: ReportPerson | null; active: SanctionKind[]; onClose(): void; onDone(): void }) {
  const app = useApp();
  const { t } = useI18n();
  const [action, setAction] = useState<Action>('warn');
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState(String(SANCTION_MINUTES[1]));
  const [kind, setKind] = useState<SanctionKind>('guestbook');
  const [what, setWhat] = useState<ResetKind>('avatar');
  const [error, setError] = useState<MessageKey | null>(null);
  const [past, setPast] = useState<{ marks: PunishmentMark[]; next: LadderStep } | null>(null);
  useEffect(() => {
    setAction('warn');
    setReason('');
    setError(null);
    setPast(null);
    const u = props.user;
    const api = app.adminApi();
    if (!u || !api) return;
    let alive = true;
    api.adminHistory(u.id).then(
      (h) => alive && setPast(h),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [app, props.user]);
  const stepText = (s: LadderStep) =>
    s.kind === 'warn' ? t('ladder_warn') : s.kind === 'mute' ? t('ladder_mute', { term: t(`term_${s.minutes}` as MessageKey) }) : s.minutes === null ? t('ladder_banForever') : t('ladder_ban', { term: t(`term_${s.minutes}` as MessageKey) });

  const run = async () => {
    const api = app.adminApi();
    const u = props.user;
    if (!api || !u || !reason.trim()) return;
    setError(null);
    try {
      if (action === 'warn') await api.adminWarn(u.id, reason.trim());
      else if (action === 'mute') await api.adminMute(u.id, reason.trim(), Number(minutes));
      else if (action === 'restrict') await api.adminRestrict(u.id, kind, reason.trim(), Number(minutes));
      else if (action === 'rename') await api.adminRename(u.id, reason.trim());
      else await api.adminReset(u.id, what, reason.trim());
      props.onDone();
    } catch {
      setError('adminForbidden');
    }
  };
  const timed = action === 'mute' || action === 'restrict';

  return (
    <Dialog open={props.user !== null} onClose={props.onClose} label={t('adminPunish')}>
      {props.user && (
        <div className="stack">
          <h2 className="h2">{t('adminPunishTitle', { name: `@${props.user.username}` })}</h2>
          {past && (
            <div className="stack-sm">
              <span className="small">
                <strong>{t('ladderNext', { step: stepText(past.next) })}</strong> <span className="muted">{t('ladderOnlyHint')}</span>
              </span>
              <span className="tiny muted">{past.marks.length === 0 ? t('ladderNone') : t('ladderTitle', { count: past.marks.length })}</span>
              {past.marks.map((m) => (
                <span key={`${m.kind}${m.at}`} className="tiny" style={{ overflowWrap: 'anywhere' }}>
                  {t(`mark_${m.kind}` as MessageKey)} · {leftText(Date.now() - m.at, t)} {t('ladderAgo')} · {m.detail}
                </span>
              ))}
            </div>
          )}
          <Select<Action> label={t('punishAction')} value={action} options={ACTIONS.map((a) => ({ value: a, label: t(`punish_${a}` as MessageKey) }))} onChange={setAction} />
          {action === 'restrict' && <Select<SanctionKind> label={t('punishWhat')} value={kind} options={SHUTTABLE.map((k) => ({ value: k, label: t(`sanction_${k}` as MessageKey) }))} onChange={setKind} />}
          {action === 'reset' && <Select<ResetKind> label={t('punishWhat')} value={what} options={RESET_KINDS.map((k) => ({ value: k, label: t(`reset_${k}` as MessageKey) }))} onChange={setWhat} />}
          {timed && <Select<string> label={t('punishTerm')} value={minutes} options={SANCTION_MINUTES.map((m) => ({ value: String(m), label: t(`term_${m}` as MessageKey) }))} onChange={setMinutes} />}
          <label className="field">
            <span>{t('banReason')}</span>
            <input className="input" value={reason} maxLength={300} autoFocus onChange={(e) => setReason(e.target.value)} />
          </label>
          <span className="tiny muted">{t(`punishHint_${action}` as MessageKey)}</span>
          {error && <Note tone="error">{t(error)}</Note>}
          <div className="row-wrap">
            <Button className="btn-quiet-danger" disabled={!reason.trim()} onClick={() => void run()}>
              {t('punishDo')}
            </Button>
            {props.active.map((k) => (
              <Button
                key={k}
                variant="ghost"
                onClick={async () => {
                  await app.adminApi()?.adminUnrestrict(props.user!.id, k).catch(() => {});
                  props.onDone();
                }}
              >
                {t('punishLift', { what: t(`sanction_${k}` as MessageKey) })}
              </Button>
            ))}
            <Button variant="ghost" onClick={props.onClose}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
