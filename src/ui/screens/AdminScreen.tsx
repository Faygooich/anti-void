import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { AdminUser } from '../../backend/ServerBackend';
import type { SubspaceSummary } from '../../backend/types';
import { useI18n, type MessageKey } from '../../i18n';
import { useStore } from '../hooks';
import { Button, Note, Segmented, Select, Toggle } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';

type Tab = 'users' | 'subspaces';

/** Ban lengths offered to staff, in minutes (null = forever). */
const DURATIONS: { value: string; minutes: number | null; label: MessageKey }[] = [
  { value: 'h', minutes: 60, label: 'ban_hour' },
  { value: 'd', minutes: 60 * 24, label: 'ban_day' },
  { value: 'w', minutes: 60 * 24 * 7, label: 'ban_week' },
  { value: 'm', minutes: 60 * 24 * 30, label: 'ban_month' },
  { value: 'f', minutes: null, label: 'ban_forever' },
];

export function banUntilText(until: number | null, lang: 'ru' | 'en', t: (k: MessageKey, p?: Record<string, string>) => string): string {
  if (until === null) return t('ban_forever');
  return t('banUntil', { date: new Date(until).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) });
}

function BanDialog(props: { user: AdminUser | null; onClose(): void; onBan(reason: string, minutes: number | null, ip: boolean): Promise<void> }) {
  const { t } = useI18n();
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState('f');
  const [ip, setIp] = useState(false);
  useEffect(() => {
    setReason('');
    setDuration('f');
    setIp(false);
  }, [props.user]);
  return (
    <Dialog open={props.user !== null} onClose={props.onClose} label={t('adminBan')}>
      {props.user && (
        <div className="stack">
          <h2 className="h2">{t('adminBanTitle', { name: `@${props.user.username}` })}</h2>
          <label className="field">
            <span>{t('banReason')}</span>
            <input className="input" value={reason} maxLength={300} autoFocus onChange={(e) => setReason(e.target.value)} />
          </label>
          <Select<string> label={t('banDuration')} value={duration} options={DURATIONS.map((d) => ({ value: d.value, label: t(d.label) }))} onChange={setDuration} />
          <Toggle label={t('banIp')} checked={ip} onChange={setIp} />
          <span className="tiny muted">{t('banIpHint')}</span>
          <div className="row-wrap">
            <Button className="btn-quiet-danger" onClick={() => void props.onBan(reason, DURATIONS.find((d) => d.value === duration)!.minutes, ip)}>
              {t('adminBan')}
            </Button>
            <Button variant="ghost" onClick={props.onClose}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Server staff: players (ban, unban, moderators) and every subspace (delete). */
export function AdminScreen() {
  const app = useApp();
  const { t, lang } = useI18n();
  const backend = useStore(app.backend);
  const [tab, setTab] = useState<Tab>('users');
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [subspaces, setSubspaces] = useState<SubspaceSummary[]>([]);
  const [banning, setBanning] = useState<AdminUser | null>(null);
  const [deleting, setDeleting] = useState<SubspaceSummary | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const isAdmin = backend?.account.role === 'admin';

  const load = useCallback(async () => {
    const api = app.adminApi();
    if (!api) return;
    try {
      if (tab === 'users') setUsers(await api.adminUsers(query));
      else setSubspaces(await api.adminSubspaces(query));
    } catch {
      setError('somethingWrong');
    }
  }, [app, tab, query]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);

  const act = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch {
      setError('adminForbidden');
    }
    await load();
  };

  return (
    <div className="screen">
      <div className="card stack worlds float-in" style={{ width: 'min(760px, 100%)' }}>
        <div className="row">
          <h2 className="h2 grow">{t('admin')}</h2>
          <Button size="sm" variant="ghost" onClick={() => app.home()}>
            {t('back')}
          </Button>
        </div>
        <div className="row-wrap">
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'users', label: t('adminUsers') },
              { value: 'subspaces', label: t('adminSubspaces') },
            ]}
          />
          <input className="input grow" value={query} placeholder={t('adminSearch')} onChange={(e) => setQuery(e.target.value)} style={{ minWidth: 180 }} />
        </div>
        {error && <Note tone="error">{t(error)}</Note>}

        <div className="world-list scroll">
          {(tab === 'users' ? users : subspaces).length === 0 && <span className="small muted">{t('adminNothing')}</span>}
          {tab === 'users' &&
            users.map((u) => (
              <div key={u.id} className="world-row" style={{ cursor: 'default' }}>
                <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
                  <span className="row" style={{ gap: 8 }}>
                    <strong>@{u.username}</strong>
                    {u.role !== 'user' && <span className="chip tiny">{t(`staff_${u.role}` as MessageKey)}</span>}
                    {u.ban && <span className="chip tiny" style={{ color: 'var(--calm-error)' }}>{t('adminBanned')}</span>}
                  </span>
                  <span className="tiny muted">
                    {[t('adminSubspacesCount', { count: u.subspaces }), u.ban ? `${u.ban.reason} · ${banUntilText(u.ban.until, lang, t)}` : ''].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {u.role !== 'admin' && u.id !== backend?.account.id && (
                  <span className="row-wrap" style={{ gap: 4 }}>
                    {isAdmin && (
                      <Button size="sm" variant="ghost" onClick={() => void act(() => app.adminApi()!.adminSetModerator(u.id, u.role !== 'moderator'))}>
                        {u.role === 'moderator' ? t('adminDemote') : t('adminPromote')}
                      </Button>
                    )}
                    {u.ban ? (
                      <Button size="sm" onClick={() => void act(() => app.adminApi()!.adminUnban(u.id))}>
                        {t('unban')}
                      </Button>
                    ) : (
                      (isAdmin || u.role === 'user') && (
                        <Button size="sm" className="btn-quiet-danger" onClick={() => setBanning(u)}>
                          {t('adminBan')}
                        </Button>
                      )
                    )}
                  </span>
                )}
              </div>
            ))}
          {tab === 'subspaces' &&
            subspaces.map((s) => (
              <div key={s.id} className="world-row" style={{ cursor: 'default' }}>
                <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
                  <span className="row" style={{ gap: 8 }}>
                    <strong className="ellipsis">{s.name}</strong>
                    <span className="mono tiny muted">@{s.handle}</span>
                  </span>
                  <span className="tiny muted">
                    @{s.owner} · {t(`access_${s.access}` as MessageKey)} · {t('objectsCount', { count: s.objectCount })}
                  </span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => app.requestEnter(s.id, null)}>
                  {t('play')}
                </Button>
                <Button size="sm" className="btn-quiet-danger" onClick={() => setDeleting(s)}>
                  {t('deleteSubspace')}
                </Button>
              </div>
            ))}
        </div>
      </div>

      <BanDialog
        user={banning}
        onClose={() => setBanning(null)}
        onBan={async (reason, minutes, ip) => {
          const u = banning!;
          setBanning(null);
          await act(() => app.adminApi()!.adminBan(u.id, reason, minutes, ip));
        }}
      />
      <Dialog open={deleting !== null} onClose={() => setDeleting(null)} label={t('deleteSubspace')}>
        {deleting && (
          <div className="stack">
            <h2 className="h2">{t('deleteSubspaceTitle', { name: deleting.name })}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {t('deleteSubspaceText', { handle: `@${deleting.handle}` })}
            </p>
            <div className="row-wrap">
              <Button
                className="btn-quiet-danger"
                onClick={() => {
                  const s = deleting;
                  setDeleting(null);
                  void act(() => app.adminDeleteSubspace(s.id));
                }}
              >
                {t('deleteForever')}
              </Button>
              <Button variant="ghost" onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
