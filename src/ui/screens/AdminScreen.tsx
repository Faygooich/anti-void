import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { AdminPlace, AdminPlay, AdminStats, AdminSubspace, AdminUser } from '../../backend/ServerBackend';
import { useI18n, type MessageKey } from '../../i18n';
import { useStore } from '../hooks';
import { Button, Note, Segmented, Select, Toggle } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { UserLink } from '../profile/UserLink';
import { AtLink, MentionText } from '../links/AtLink';
import { AdminReports, type ReportPerson } from './AdminReports';
import { AdminStaff } from './AdminStaff';
import { AdminLog } from './AdminLog';
import { AdminBadges } from './AdminBadges';
import { AdminNotices } from './AdminNotices';
import { AdminSociology } from './AdminSociology';
import { PunishDialog } from './PunishDialog';
import { leftText } from '../timeLeft';
import type { StaffPerm } from '../../model/staffPerms';

type Tab = 'sociology' | 'users' | 'subspaces' | 'support' | 'complaints' | 'staff' | 'log' | 'badges' | 'notices';
/** Which players the list shows: everyone, those here now (playing or on the site), those playing. */
type Shown = 'all' | 'online' | 'playing';
type T = (k: MessageKey, p?: Record<string, string | number>) => string;

/** While the admin screen is open, who plays where is refreshed this often. */
const LIVE_REFRESH_MS = 15_000;

function placeText(p: AdminPlace, t: T): string {
  if (p.lower) return t('adminPlaceLower');
  if (p.deleted) return t('adminPlaceDeleted');
  if (p.hidden) return t('adminPlaceHidden');
  return `@${p.handle}`;
}

/** "1 ч 20 мин" / "5 мин". */
function durationText(ms: number, t: T): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  return min < 60 ? t('dur_min', { n: min }) : t('dur_hm', { h: Math.floor(min / 60), m: min % 60 });
}

function agoText(at: number, now: number, t: T): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return t('ago_now');
  if (min < 60) return t('ago_min', { n: min });
  if (min < 24 * 60) return t('ago_hour', { n: Math.floor(min / 60) });
  return t('ago_day', { n: Math.floor(min / (24 * 60)) });
}

/**
 * Someone not here now: when last on the site and when last in a subspace. Being in a subspace is
 * being on the site too, so the site is never earlier; when both are about the same moment only
 * the game is named (it says more).
 */
function lastSeenText(u: AdminUser, now: number, t: T): string {
  const game = u.lastPlayedAt;
  const site = Math.max(u.lastSiteAt ?? 0, game ?? 0) || null;
  if (site === null) return t('adminNeverPlayed');
  if (game === null) return t('adminLastSite', { ago: agoText(site, now, t) });
  if (site - game < 2 * 60_000) return t('adminLastPlayed', { ago: agoText(game, now, t) });
  return t('adminLastBoth', { site: agoText(site, now, t), game: agoText(game, now, t) });
}

const locale = (lang: 'ru' | 'en') => (lang === 'ru' ? 'ru-RU' : 'en-GB');

/** Where and when a player has been over the last 30 days, grouped by day. */
function HistoryDialog(props: { user: AdminUser | null; onClose(): void; onEnter(id: string): void }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const [plays, setPlays] = useState<AdminPlay[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setPlays(null);
    setFailed(false);
    const u = props.user;
    const api = app.adminApi();
    if (!u || !api) return;
    let alive = true;
    api.adminPlays(u.id).then(
      (p) => alive && setPlays(p),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [app, props.user]);
  const now = Date.now();
  const days = new Map<string, AdminPlay[]>();
  for (const p of plays ?? []) {
    const day = new Date(p.startedAt).toLocaleDateString(locale(lang), { weekday: 'short', day: 'numeric', month: 'long' });
    days.set(day, [...(days.get(day) ?? []), p]);
  }
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale(lang), { hour: '2-digit', minute: '2-digit' });
  const length = (p: AdminPlay) => (p.endedAt ?? now) - p.startedAt;
  return (
    <Dialog open={props.user !== null} onClose={props.onClose} label={t('adminHistory')}>
      {props.user && (
        <div className="stack">
          <h2 className="h2">{t('adminHistoryTitle', { name: `@${props.user.username}` })}</h2>
          <span className="tiny muted">{t('adminHistoryNote')}</span>
          {failed && <Note tone="error">{t('somethingWrong')}</Note>}
          {!plays && !failed && <span className="small muted">{t('loading')}</span>}
          {plays && plays.length === 0 && <span className="small muted">{t('adminHistoryEmpty')}</span>}
          <div className="stack-sm scroll" style={{ maxHeight: '55vh', gap: 10 }}>
            {[...days].map(([day, list]) => (
              <div key={day} className="stack-sm" style={{ gap: 2 }}>
                <strong className="small">
                  {day} · {durationText(list.reduce((sum, p) => sum + length(p), 0), t)}
                </strong>
                {list.map((p) => (
                  <span key={p.startedAt} className="row small" style={{ gap: 8 }}>
                    <span className="mono tiny muted" style={{ minWidth: 96 }}>
                      {time(p.startedAt)}-{p.endedAt === null ? t('adminNow') : time(p.endedAt)}
                    </span>
                    {p.endedAt === null && <span className="dot" data-status="online" />}
                    {p.place.id && !p.place.deleted ? (
                      <Button size="sm" variant="ghost" title={p.place.name ?? ''} onClick={() => props.onEnter(p.place.id!)}>
                        {placeText(p.place, t)}
                      </Button>
                    ) : (
                      <span className="muted">{placeText(p.place, t)}</span>
                    )}
                    <span className="tiny muted">{durationText(length(p), t)}</span>
                  </span>
                ))}
              </div>
            ))}
          </div>
          <Button variant="ghost" onClick={props.onClose}>
            {t('close')}
          </Button>
        </div>
      )}
    </Dialog>
  );
}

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

function BanDialog(props: { user: ReportPerson | null; onClose(): void; onBan(reason: string, minutes: number | null, ip: boolean): Promise<void> }) {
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

/** "Жалобы · 3": a shelf's name with how many wait on it. */
const waiting = (label: string, n: number | undefined) => (n ? `${label} · ${n}` : label);

/** Server staff: players (ban, unban, moderators) and every subspace (delete). */
export function AdminScreen() {
  const app = useApp();
  const { t, lang } = useI18n();
  const backend = useStore(app.backend);
  const [chosen, setTab] = useState<Tab>(() => (app.adminLanding.get() === 'donations' ? 'badges' : 'users'));
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [history, setHistory] = useState<AdminUser | null>(null);
  const [subspaces, setSubspaces] = useState<AdminSubspace[]>([]);
  const [banning, setBanning] = useState<ReportPerson | null>(null);
  const [punishing, setPunishing] = useState<AdminUser | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string; handle: string } | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [show, setShow] = useState<Shown>('all');
  const [error, setError] = useState<MessageKey | null>(null);
  const isAdmin = backend?.account.role === 'admin';
  const can = (perm: StaffPerm) => isAdmin || (backend?.account.perms ?? []).includes(perm);
  const seesUsers = can('usersView');
  const tabs: Tab[] = [
    ...(isAdmin ? (['sociology'] as const) : []),
    ...(can('usersView') ? (['users', 'subspaces'] as const) : []),
    ...(can('supportView') ? (['support'] as const) : []),
    ...(can('reportsView') ? (['complaints'] as const) : []),
    ...(isAdmin ? (['staff', 'log', 'badges', 'notices'] as const) : []),
  ];
  // A tab the staff member may not open is never shown, whatever was picked before.
  const tab: Tab = tabs.includes(chosen) ? chosen : (tabs[0] ?? 'users');

  const load = useCallback(async () => {
    const api = app.adminApi();
    if (!api) return;
    try {
      void api.adminStats().then(setStats, () => {});
      if (tab === 'users' && seesUsers) setUsers((await api.adminUsers(query)).users);
      else if (tab === 'subspaces' && seesUsers) setSubspaces(await api.adminSubspaces(query));
    } catch {
      setError('somethingWrong');
    }
  }, [app, tab, query, seesUsers]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 200);
    return () => clearTimeout(timer);
  }, [load]);
  // Who plays where changes all the time: keep it fresh while the screen is visible.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, LIVE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);
  const now = Date.now();
  const shownUsers =
    show === 'playing' ? users.filter((u) => u.playingIn.length > 0)
    : show === 'online' ? users.filter((u) => u.playingIn.length > 0 || u.onSite)
    : users;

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
      <div className="card stack worlds float-in" style={{ width: tab === 'sociology' ? 'min(1100px, 100%)' : 'min(760px, 100%)' }}>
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
            options={tabs.map((v) => ({
              value: v,
              label:
                v === 'sociology' ? t('soc_tab')
                : v === 'users' ? t('adminUsers')
                : v === 'subspaces' ? t('adminSubspaces')
                : v === 'support' ? waiting(t('adminSupport'), stats?.reports.support)
                : v === 'complaints' ? waiting(t('adminComplaints'), stats?.reports.complaints)
                : v === 'staff' ? t('adminStaff')
                : v === 'badges' ? t('adminBadges')
                : v === 'notices' ? t('notices')
                : t('adminLog'),
            }))}
          />
          {(tab === 'users' || tab === 'subspaces') && <input className="input grow" value={query} placeholder={t('adminSearch')} aria-label={t('adminSearch')} onChange={(e) => setQuery(e.target.value)} style={{ minWidth: 180 }} />}
        </div>
        {stats && (
          <div className="row-wrap" style={{ gap: 6 }}>
            <span className="chip tiny" title={t('adminPlayersOnlineHint')}>
              {stats.playersOnline > 0 && <span className="dot" data-status="online" />} {t('adminPlayersOnline', { count: stats.playersOnline })}
            </span>
            <span className="chip tiny" title={t('adminSiteOnlineHint')}>
              {stats.siteOnline > 0 && <span className="dot" data-status="online" />} {t('adminSiteOnline', { count: stats.siteOnline })}
            </span>
            <span className="chip tiny">{t('adminStatRooms', { count: stats.liveRooms })}</span>
            <span className="chip tiny">{t('adminStatActive', { count: stats.activeUsers })}</span>
            <span className="chip tiny">{t('adminStatNew', { count: stats.newUsers })}</span>
            <span className="chip tiny muted">{t('adminStatTotal', { users: stats.users, subspaces: stats.subspaces })}</span>
          </div>
        )}
        {tab === 'users' && (
          <Segmented<Shown>
            value={show}
            onChange={setShow}
            options={[
              { value: 'all', label: t('adminFilterAll') },
              { value: 'online', label: t('adminFilterOnline') },
              { value: 'playing', label: t('adminFilterPlaying') },
            ]}
          />
        )}
        {error && <Note tone="error">{t(error)}</Note>}
        {tabs.length === 0 && <span className="small muted">{t('adminLogCantSee')}</span>}
        {tab === 'sociology' && <AdminSociology />}
        {tab === 'staff' && <AdminStaff />}
        {tab === 'log' && <AdminLog />}
        {tab === 'badges' && <AdminBadges />}
        {tab === 'notices' && <AdminNotices />}

        {(tab === 'support' || tab === 'complaints') && (
          <AdminReports key={tab} group={tab} onBan={setBanning} onDeleteSubspace={setDeleting} onChanged={() => void load()} />
        )}
        {(tab === 'users' || tab === 'subspaces') && <div className="world-list scroll">
          {(tab === 'users' ? shownUsers : subspaces).length === 0 && <span className="small muted">{t('adminNothing')}</span>}
          {tab === 'users' &&
            shownUsers.map((u) => (
              <div key={u.id} className="world-row" style={{ cursor: 'default' }}>
                <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
                  <span className="row" style={{ gap: 8 }}>
                    <UserLink username={u.username} />
                    {u.role !== 'user' && <span className="chip tiny">{t(`staff_${u.role}` as MessageKey)}</span>}
                    {u.ban && <span className="chip tiny" style={{ color: 'var(--calm-error)' }}>{t('adminBanned')}</span>}
                    {u.sanctions.map((s) => (
                      <span key={s.kind} className="chip tiny" title={s.reason} style={{ color: 'var(--calm-error)' }}>
                        {t(`sanction_${s.kind}` as MessageKey)} · {leftText(s.until - now, t)}
                      </span>
                    ))}
                  </span>
                  <span className="tiny row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {u.playingIn.length > 0 ? (
                      <>
                        <span className="dot" data-status="online" />
                        <span><MentionText text={t('adminPlayingIn', { place: u.playingIn.map((p) => placeText(p, t)).join(', ') })} /></span>
                      </>
                    ) : u.onSite ? (
                      <>
                        <span className="dot" data-status="online" />
                        <span>{t('adminOnSite')}</span>
                      </>
                    ) : (
                      <span className="muted">{lastSeenText(u, now, t)}</span>
                    )}
                    {u.weekMs > 0 && <span className="muted">· {t('adminWeek', { time: durationText(u.weekMs, t) })}</span>}
                  </span>
                  <span className="tiny muted">
                    {[t('adminSubspacesCount', { count: u.subspaces }), t('adminJoined', { date: new Date(u.createdAt).toLocaleDateString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric' }) }), u.ban ? `${u.ban.reason} · ${banUntilText(u.ban.until, lang, t)}` : ''].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => setHistory(u)}>
                  {t('adminHistory')}
                </Button>
                {u.role !== 'admin' && u.id !== backend?.account.id && (isAdmin || can('kick') || can('ban') || can('punish')) && (
                  <span className="row-wrap" style={{ gap: 4 }}>
                    {isAdmin && (
                      <Button size="sm" variant="ghost" onClick={() => void act(() => app.adminApi()!.adminSetModerator(u.id, u.role !== 'moderator'))}>
                        {u.role === 'moderator' ? t('adminDemote') : t('adminPromote')}
                      </Button>
                    )}
                    {u.playingIn.length > 0 && can('kick') && (isAdmin || u.role === 'user') && (
                      <Button size="sm" variant="ghost" title={t('adminKickHint')} onClick={() => void act(() => app.adminApi()!.adminKick(u.id))}>
                        {t('adminKick')}
                      </Button>
                    )}
                    {can('punish') && (isAdmin || u.role === 'user') && (
                      <Button size="sm" variant="ghost" onClick={() => setPunishing(u)}>
                        {t('adminPunish')}
                      </Button>
                    )}
                    {can('ban') && u.ban ? (
                      <Button size="sm" onClick={() => void act(() => app.adminApi()!.adminUnban(u.id))}>
                        {t('unban')}
                      </Button>
                    ) : (
                      can('ban') && !u.ban && (isAdmin || u.role === 'user') && (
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
                    <span className="tiny muted"><AtLink name={s.handle} /></span>
                    {s.online > 0 && (
                      <span className="chip tiny" title={t('onlineNowHint', { count: s.online })}>
                        <span className="dot" data-status="online" /> {t('onlineNow', { count: s.online })}
                      </span>
                    )}
                  </span>
                  <span className="tiny muted">
                    <UserLink username={s.owner} /> · {t(`access_${s.access}` as MessageKey)}
                    {s.hasPassword ? ` · ${t('withPassword')}` : ''} · {t('objectsCount', { count: s.objectCount })} · {t('visitsCount', { count: s.visits })}
                  </span>
                  {s.online > 0 && (
                    <span className="tiny">{s.players ? <MentionText text={t('adminInside', { names: s.players.map((n) => `@${n}`).join(', ') })} /> : t('adminInsideHidden')}</span>
                  )}
                </span>
                <Button size="sm" variant="ghost" onClick={() => app.requestEnter(s.id, null)}>
                  {t('play')}
                </Button>
                {can('deleteSubspace') && (
                  <Button size="sm" className="btn-quiet-danger" onClick={() => setDeleting(s)}>
                    {t('deleteSubspace')}
                  </Button>
                )}
              </div>
            ))}
        </div>}
      </div>

      <HistoryDialog
        user={history}
        onClose={() => setHistory(null)}
        onEnter={(id) => {
          setHistory(null);
          app.requestEnter(id, null);
        }}
      />
      <PunishDialog
        user={punishing}
        active={punishing?.sanctions.map((s) => s.kind) ?? []}
        onClose={() => setPunishing(null)}
        onDone={() => {
          setPunishing(null);
          void load();
        }}
      />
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
