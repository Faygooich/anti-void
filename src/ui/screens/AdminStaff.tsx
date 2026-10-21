import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { AdminModerator } from '../../backend/ServerBackend';
import { MODERATOR_PERMS, STAFF_PERMS, type StaffPerm } from '../../model/staffPerms';
import { useI18n, type MessageKey } from '../../i18n';
import { Button, Note, Toggle } from '../primitives/controls';
import { UserLink } from '../profile/UserLink';

const sameSet = (a: readonly StaffPerm[], b: readonly StaffPerm[]) => a.length === b.length && a.every((p) => b.includes(p));

/** Admin only: each moderator with their rights as switches. Appointing is still done in the player list. */
export function AdminStaff() {
  const app = useApp();
  const { t } = useI18n();
  const [staff, setStaff] = useState<AdminModerator[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  const load = useCallback(async () => {
    const api = app.adminApi();
    if (!api) return;
    try {
      setStaff(await api.adminStaff());
    } catch {
      setError('somethingWrong');
    }
  }, [app]);
  useEffect(() => void load(), [load]);

  const save = async (m: AdminModerator, perms: StaffPerm[] | null) => {
    setError(null);
    try {
      await app.adminApi()!.adminSetPerms(m.id, perms);
    } catch {
      setError('adminForbidden');
    }
    await load();
  };

  return (
    <div className="stack">
      <span className="tiny muted">{t('adminStaffNote')}</span>
      {error && <Note tone="error">{t(error)}</Note>}
      {staff && staff.length === 0 && <span className="small muted">{t('adminStaffNone')}</span>}
      <div className="world-list scroll">
        {staff?.map((m) => (
          <div key={m.id} className="world-row" style={{ cursor: 'default', alignItems: 'flex-start' }}>
            <span className="stack-sm grow" style={{ gap: 4, minWidth: 0 }}>
              <span className="row" style={{ gap: 8 }}>
                <UserLink username={m.username} />
                {sameSet(m.perms, MODERATOR_PERMS) && <span className="chip tiny">{t('adminStaffDefault')}</span>}
              </span>
              {STAFF_PERMS.map((p) => (
                <Toggle key={p} label={t(`perm_${p}` as MessageKey)} checked={m.perms.includes(p)} onChange={(on) => void save(m, STAFF_PERMS.filter((q) => (q === p ? on : m.perms.includes(q))))} />
              ))}
              <span className="row">
                <Button size="sm" variant="ghost" disabled={sameSet(m.perms, MODERATOR_PERMS)} onClick={() => void save(m, null)}>
                  {t('adminStaffReset')}
                </Button>
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
