import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n, type MessageKey } from '../../i18n';
import type { ReportGroup, ReportItem } from '../../model/reports';
import type { StaffPerm } from '../../model/staffPerms';
import { useStore } from '../hooks';
import { Button, Note, Toggle } from '../primitives/controls';
import { UserLink } from '../profile/UserLink';
import { AtLink } from '../links/AtLink';

/** How often the open inbox looks for new messages. */
const REFRESH_MS = 15_000;

/** Who a staff member may act on from a report: the person behind the content. */
export interface ReportPerson {
  id: string;
  username: string;
}

/** What a report is about, written out, with the content itself as it was when it was sent. */
function Subject(props: { item: ReportItem }) {
  const app = useApp();
  const { t } = useI18n();
  const target = props.item.target;
  const drawing = useAssetUrl(app.persistence!.assets, target.kind === 'guestbook' ? target.drawing : null);
  const where = (handle: string | null, home: boolean) => (handle ? t('adminReportIn', { handle }) : home ? t('adminReportHome') : t('adminReportElsewhere'));
  if (target.kind === 'support') return null;
  if (target.kind === 'guestbook') {
    return (
      <div className="stack-sm" style={{ gap: 4 }}>
        <span className="small">
          <strong>{t('adminReportGuestbook', { where: where(target.roomHandle, target.book === 'home') })}</strong> · <UserLink username={target.username} />
        </span>
        {target.text && <p className="gb-text small" style={{ margin: 0 }}>{target.text}</p>}
        {drawing && <img className="gb-drawing" src={drawing} alt="" />}
      </div>
    );
  }
  if (target.kind === 'chat') {
    return (
      <div className="stack-sm" style={{ gap: 4 }}>
        <span className="small">
          <strong>{t('adminReportChat', { where: where(target.roomHandle, false) })}</strong> · <UserLink username={target.username} />
        </span>
        <p className="small" style={{ margin: 0 }}>{target.text}</p>
        {target.confirmed === false && <span className="small muted">{t('adminReportUnconfirmed')}</span>}
      </div>
    );
  }
  if (target.kind === 'matia') {
    return (
      <span className="small">
        <strong>{target.matiaName ? t('adminReportMatia', { name: target.matiaName, user: target.username }) : t('reportAbout_matia', { name: target.username })}</strong> · <UserLink username={target.username} />
      </span>
    );
  }
  return (
    <span className="small">
      <strong>{t('adminReportSubspace', { name: target.name, user: target.owner })}</strong> · <AtLink name={target.handle} />
    </span>
  );
}

/** The person a report's content belongs to, when there is one to act on. */
function personOf(item: ReportItem): ReportPerson | null {
  const t = item.target;
  if (t.kind === 'guestbook' || t.kind === 'chat') return { id: t.authorId, username: t.username };
  if (t.kind === 'matia') return { id: t.userId, username: t.username };
  if (t.kind === 'subspace') return { id: t.ownerId, username: t.owner };
  return null;
}

/**
 * One shelf of the staff's inbox: what players wrote to «Поддержка», or the complaints about
 * content. Administrators and moderators both read it; a complaint comes with what it is about
 * and the ways to deal with it.
 */
export function AdminReports(props: { group: ReportGroup; onBan(person: ReportPerson): void; onDeleteSubspace(s: { id: string; name: string; handle: string }): void; onChanged(): void }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const backend = useStore(app.backend);
  const can = (perm: StaffPerm) => backend?.account.role === 'admin' || (backend?.account.perms ?? []).includes(perm);
  const [done, setDone] = useState(false);
  const [items, setItems] = useState<ReportItem[] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const { group, onChanged } = props;

  const load = useCallback(async () => {
    const api = app.adminApi();
    if (!api) return;
    try {
      setItems((await api.adminReports(group, done)).reports);
    } catch {
      setError('somethingWrong');
    }
  }, [app, group, done]);

  useEffect(() => {
    setItems(null);
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const act = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch {
      setError('adminForbidden');
    }
    await load();
    onChanged();
  };
  const when = (ms: number) => new Date(ms).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <>
      <Toggle label={t('adminReportsDone')} checked={done} onChange={setDone} />
      {error && <Note tone="error">{t(error)}</Note>}
      <div className="world-list scroll">
        {items && items.length === 0 && <span className="small muted">{t('adminReportsEmpty')}</span>}
        {items?.map((item) => {
          const person = personOf(item);
          const target = item.target;
          return (
            <div key={item.id} className="world-row" style={{ cursor: 'default', alignItems: 'flex-start' }}>
              <span className="stack-sm grow" style={{ gap: 6, minWidth: 0 }}>
                <Subject item={item} />
                <span className="small" style={{ overflowWrap: 'anywhere' }}>{item.text || <span className="muted">{t('adminReportNoText')}</span>}</span>
                <span className="tiny muted">
                  {t('adminReportFrom', { name: item.from.username })} · {when(item.createdAt)}
                  {item.done ? ` · ${t('adminReportDoneBy', { name: item.done.by })}` : ''}
                </span>
              </span>
              <span className="row-wrap" style={{ gap: 4, justifyContent: 'flex-end' }}>
                {!item.done && target.kind === 'guestbook' && can('guestbook') && (
                  <Button size="sm" className="btn-quiet-danger" onClick={() => void act(() => app.adminApi()!.adminReportRemove(item.id))}>
                    {t('adminReportRemove')}
                  </Button>
                )}
                {!item.done && target.kind === 'subspace' && can('deleteSubspace') && (
                  <Button size="sm" className="btn-quiet-danger" onClick={() => props.onDeleteSubspace(target)}>
                    {t('deleteSubspace')}
                  </Button>
                )}
                {!item.done && person && can('ban') && (
                  <Button size="sm" className="btn-quiet-danger" onClick={() => props.onBan(person)}>
                    {t('adminBan')}
                  </Button>
                )}
                {can(props.group === 'support' ? 'supportView' : 'reportsHandle') && <Button size="sm" variant={item.done ? 'ghost' : undefined} onClick={() => void act(() => app.adminApi()!.adminReportDone(item.id, !item.done))}>
                  {item.done ? t('adminReportReopen') : t('adminReportDone')}
                </Button>}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}
