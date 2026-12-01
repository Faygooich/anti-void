import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { useApp } from '../../app/App';
import { ServerBackend } from '../../backend/ServerBackend';
import { demoNotices, markNoticesRead, notices, readNotices } from '../../notices/notices';
import { useStore } from '../hooks';
import { NoticeText } from './NoticeText';
import { usePresence } from '../motion/usePresence';
import { CornerPill } from '../tutorial/CornerPill';
import { NoticeIcon } from './NoticeIcon';
import { NOTICE_NEW_MESSAGE, NOTICES_OPEN_MESSAGE, pushOff, pushOn, pushState, pushStateNow, type PushState } from '../../notices/push';
import { Toggle } from '../primitives/controls';
import './notices.css';

/** «9+» past nine. */
const countLabel = (n: number) => (n > 9 ? '9+' : String(n));

/**
 * The admin's notifications on the home screen: a circle «#?!» in the top-left corner (right of the
 * tutorial's cap while that is there) with a black dot of the unread count; it opens the list.
 * The circle is there even with nothing in it: the list's last row turns this device's pushes of
 * the same notifications on or off.
 */
export function NoticeCorner(props: { accountId: string }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const all = useStore(notices);
  const [read, setRead] = useState(() => readNotices(props.accountId));
  const [open, setOpen] = useState(false);
  // What was new when the window opened: those keep their dot (and stay, if read-once) until it closes.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(Date.now);
  /** Paid orders still waiting for the author's badge (the admin only; 0 for everyone else). */
  const [waiting, setWaiting] = useState(0);

  // From the server on the home screen, again every two minutes and when the tab comes back.
  useEffect(() => {
    const demo = demoNotices();
    if (demo) {
      notices.set(demo);
      setRead(readNotices(props.accountId));
      return;
    }
    let live = true;
    const load = () => {
      const b = app.backend.get();
      if (b instanceof ServerBackend && b.account.id === props.accountId)
        void b.notices().then(
          (list) => live && notices.set(list),
          () => undefined,
        );
      // The admin: how many paid for «Поддержать игру» and wait for «Благодарность».
      const admin = app.adminApi();
      if (admin && admin.account.role === 'admin' && admin.account.id === props.accountId)
        void admin.adminSupport().then(
          (r) => live && setWaiting(r.waiting),
          () => undefined,
        );
    };
    load();
    const id = setInterval(load, 120_000);
    const back = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', back);
    // A push came to this device: the list is out of date.
    const came = (e: MessageEvent) => (e.data as { type?: string } | null)?.type === NOTICE_NEW_MESSAGE && load();
    navigator.serviceWorker?.addEventListener('message', came);
    return () => {
      live = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', back);
      navigator.serviceWorker?.removeEventListener('message', came);
    };
  }, [app, props.accountId]);
  // Expired ones leave on their own, a minute at most after their time.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const live = useMemo(() => all.filter((n) => n.expiresAt > now && !(n.dismissOnRead && read.has(n.id) && !fresh.has(n.id))), [all, now, read, fresh]);
  // Those waiting for the badge count as unread until they are answered.
  const unread = live.filter((n) => !read.has(n.id)).length + waiting;

  const show = useCallback(() => {
    const ids = live.filter((n) => !read.has(n.id)).map((n) => n.id);
    setFresh(new Set(ids));
    markNoticesRead(props.accountId, ids);
    setRead(readNotices(props.accountId));
    setOpen(true);
  }, [live, read, props.accountId]);

  // Pushes on this device: the row under the list.
  const [push, setPush] = useState<PushState>(() => pushStateNow(props.accountId));
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void pushState(props.accountId).then((s) => alive && setPush(s));
    return () => {
      alive = false;
    };
  }, [props.accountId, open]);
  const turnPush = async (on: boolean) => {
    const b = app.backend.get();
    if (!(b instanceof ServerBackend) || pushBusy) return;
    setPushBusy(true);
    try {
      setPush(await (on ? pushOn(b, props.accountId) : pushOff(b, props.accountId)));
    } catch (e) {
      console.warn('[push]', e);
      setPush(await pushState(props.accountId));
    } finally {
      setPushBusy(false);
    }
  };

  // A click on a push: the list opens (once the notifications are here).
  const wantOpen = useRef(new URLSearchParams(location.search).get('notices') === 'open');
  useEffect(() => {
    if (wantOpen.current) {
      const u = new URL(location.href);
      u.searchParams.delete('notices');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    }
    if (!('serviceWorker' in navigator)) return;
    const on = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === NOTICES_OPEN_MESSAGE) wantOpen.current = true;
      setNow(Date.now());
    };
    navigator.serviceWorker.addEventListener('message', on);
    return () => navigator.serviceWorker.removeEventListener('message', on);
  }, []);
  useEffect(() => {
    if (!wantOpen.current || !all.length) return;
    wantOpen.current = false;
    if (!open) show();
  }, [all, now, open, show]);
  const close = () => {
    setOpen(false);
    setFresh(new Set());
  };
  const presence = usePresence(open);
  const anchor = useRef<HTMLSpanElement>(null);

  // A press anywhere else closes the list, so does Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!anchor.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);

  const date = (ms: number) => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);

  return (
    <span ref={anchor} className="notice-anchor">
      <CornerPill
        className="notice-circle float-in"
        icon={<NoticeIcon width={22} />}
        label={t('notices')}
        pressed={open}
        onClick={() => (open ? close() : show())}
        badge={
          unread > 0 && (
            <span className="notice-count" aria-label={String(unread)}>
              {countLabel(unread)}
            </span>
          )
        }
      />
      {presence.mounted && (
        <div className={`card menu-pop notice-pop ${presence.className}`} role="dialog" aria-label={t('notices')}>
          <div className="notice-list scroll">
            {waiting > 0 && (
              <button
                type="button"
                className="notice-row notice-row-action"
                data-new
                onClick={() => {
                  close();
                  app.openAdmin('donations');
                }}
              >
                <span className="notice-dot" aria-hidden />
                <span className="notice-text grow">{t('noticesSupportWaiting', { n: waiting })}</span>
              </button>
            )}
            {live.map((n) => (
              <div key={n.id} className="notice-row" data-new={fresh.has(n.id) || undefined}>
                <span className="notice-dot" aria-hidden />
                <div className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
                  <span className="notice-text">
                    <NoticeText text={n.text} />
                  </span>
                  <span className="tiny muted">{date(n.createdAt)}</span>
                </div>
              </div>
            ))}
            {live.length === 0 && waiting === 0 && <span className="notice-empty small muted">{t('noticesEmpty')}</span>}
          </div>
          {(push === 'on' || push === 'off' || push === 'denied') && (
            <div className="notice-push">
              <Toggle label={t('noticesPush')} checked={push === 'on'} disabled={pushBusy || push === 'denied'} onChange={(v) => void turnPush(v)} />
              {push === 'denied' && <span className="tiny muted">{t('noticesPushDenied')}</span>}
            </div>
          )}
          {push === 'ios' && (
            <div className="notice-push">
              <span className="small muted">{t('noticesPushIos')}</span>
            </div>
          )}
        </div>
      )}
    </span>
  );
}
