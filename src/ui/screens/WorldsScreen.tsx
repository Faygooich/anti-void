import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/App';
import type { SubspaceSummary } from '../../backend/types';
import { HEAVY_ROOM_BYTES, roomWeightMb } from '../../config/heavyRoom';
import { IS_PAGES } from '../../config/target';
import { useI18n, type MessageKey } from '../../i18n';
import { normalizeHandle, suggestHandle } from '../../model/handle';
import { sortSubspaces, type SubspaceSort } from '../../model/ranking';
import { pickFile } from '../../utils/download';
import { DropOverlay, useWindowFileDrop } from '../dnd';
import { useStore } from '../hooks';
import { Button, Note, Segmented } from '../primitives/controls';
import { InfoTip } from '../primitives/InfoTip';
import { Dialog } from '../primitives/Dialog';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { UserLink } from '../profile/UserLink';
import { Icon } from '../icons';
import { EmptyDoodle } from '../sketch/EmptyDoodle';

type Tab = 'mine' | 'shared' | 'public';
const TABS: readonly Tab[] = ['mine', 'shared', 'public'];
const REFRESH_MS = 15_000;
/** No order by name or date on purpose. Nobody else plays in the browser-only build, so no "playing now" there. */
const SORTS: readonly SubspaceSort[] = IS_PAGES ? ['value', 'visits'] : ['value', 'visits', 'online'];

function when(iso: string, lang: 'ru' | 'en'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Name + @id form for a new (or imported) subspace, with a live availability check. */
function CreateDialog(props: { open: boolean; initialName: string; importing: boolean; onClose(): void; onCreate(name: string, handle: string): Promise<MessageKey | null> }) {
  const app = useApp();
  const { t } = useI18n();
  const busy = useStore(app.busy);
  const [name, setName] = useState(props.initialName);
  const [handle, setHandle] = useState('');
  const [touched, setTouched] = useState(false);
  const [free, setFree] = useState<boolean | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  /** Suffix for the suggested @id when the plain one is already taken (_2, _3…). */
  const [attempt, setAttempt] = useState(1);

  useEffect(() => {
    if (!props.open) return;
    setName(props.initialName);
    setTouched(false);
    setError(null);
    setAttempt(1);
  }, [props.open, props.initialName]);

  // Until the user types an @id themselves, it follows the name (and steps past taken ones).
  useEffect(() => {
    if (touched) return;
    const base = suggestHandle(name || t('defaultMatiaName'));
    setHandle(attempt > 1 ? `${base.slice(0, 28)}_${attempt}` : base);
  }, [name, touched, t, attempt]);
  useEffect(() => setAttempt(1), [name]);

  const normalized = normalizeHandle(handle);
  useEffect(() => {
    setFree(null);
    if (!normalized) return;
    let alive = true;
    const timer = setTimeout(
      () =>
        void app.isHandleFree(normalized).then((ok) => {
          if (!alive) return;
          setFree(ok);
          if (!ok && !touched && attempt < 50) setAttempt((a) => a + 1);
        }),
      250,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [app, normalized, touched, attempt]);

  const submit = async () => setError(await props.onCreate(name, handle));

  return (
    <Dialog open={props.open} onClose={props.onClose} label={t('createSubspaceTitle')} width={440}>
      <div className="stack">
        <h2 className="h2">{props.importing ? t('importSubspaceTitle') : t('createSubspaceTitle')}</h2>
        <label className="field">
          <span>{t('subspaceName')}</span>
          <input className="input" value={name} maxLength={64} autoFocus onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('roomHandle')}</span>
          <div className="row">
            <span className="muted">@</span>
            <input
              className="input mono grow"
              value={handle}
              maxLength={32}
              onChange={(e) => {
                setTouched(true);
                setHandle(e.target.value.replace(/^@+/, ''));
              }}
            />
          </div>
        </label>
        <span className={`tiny ${normalized && free === false ? '' : 'muted'}`} style={normalized && free === false ? { color: 'var(--calm-error)' } : undefined}>
          {!normalized ? t('handleRules') : free === false ? t('backend_handleTaken') : free ? t('handleFree') : t('handleRules')}
        </span>
        {error && <Note tone="error">{t(error)}</Note>}
        <div className="row-wrap">
          <Button variant="primary" disabled={busy || !normalized || free === false || !name.trim()} onClick={() => void submit()}>
            {props.importing ? t('importAndEnter') : t('createAndEnter')}
          </Button>
          <Button variant="ghost" onClick={props.onClose}>
            {t('cancel')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * "Сабспейсы": your permanent subspaces as a list, like worlds in a game launcher — pick one and
 * play, create, import, export, delete. On a server also the ones shared with you and public ones.
 */
export function WorldsScreen() {
  const app = useApp();
  const { t, lang } = useI18n();
  const lists = useStore(app.subspaces);
  const storedSort = useStore(app.subspaceSort);
  const sort = SORTS.includes(storedSort) ? storedSort : 'value';
  const pendingImport = useStore(app.pendingImport);
  const [tab, setTab] = useState<Tab>('mine');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<SubspaceSummary | null>(null);

  // Sorted here too, so a new order shows at once; the server's answer then brings the best public ones.
  const sorted = useMemo(() => {
    const by = (k: Tab) => sortSubspaces(lists?.[k] ?? [], sort);
    return { mine: by('mine'), shared: by('shared'), public: by('public') };
  }, [lists, sort]);
  const rows = sorted[tab];
  // Keep who's online and who's home fresh while the list is open — not in a hidden tab, which
  // catches up once it is shown again.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) void app.refreshSubspaces();
    }, REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) void app.refreshSubspaces();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [app]);
  const current = rows.find((r) => r.id === selected) ?? null;
  const empty = !!lists && rows.length === 0;
  useEffect(() => {
    if (!current && rows[0]) setSelected(rows[0].id);
  }, [rows, current]);

  const play = (s: SubspaceSummary) => app.requestEnter(s.id, null, s.handle ? `@${s.handle}` : s.name);
  const importFile = async () => {
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.pickImport(file);
  };
  const dropping = useWindowFileDrop({ kinds: ['subspace'], onFiles: ([f]) => void app.pickImport(f!), onReject: () => app.notify('dropWrongKind', undefined, 'error') });
  const accessLabel = (s: SubspaceSummary) => `${t(`access_${s.access}` as MessageKey)}${s.hasPassword ? ` · ${t('withPassword')}` : ''}`;

  return (
    <div className="screen">
      <DropOverlay active={dropping} hint={t('dropWorld')} />
      <div className="card stack worlds float-in" style={{ width: 'min(680px, 100%)' }}>
        <div className="row">
          <Button size="sm" variant="ghost" onClick={() => app.home()}>
            {t('back')}
          </Button>
          <h2 className="h2 grow">{t('subspacesTitle')}</h2>
          <Button size="sm" variant="ghost" onClick={() => void app.refreshSubspaces()}>
            {t('refresh')}
          </Button>
        </div>
        <div className="row world-bar">
          {!IS_PAGES && (
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: 'mine', label: t('tab_mine') },
                { value: 'shared', label: t('tab_shared') },
                { value: 'public', label: t('tab_public') },
              ]}
            />
          )}
          {!IS_PAGES && <InfoTip id="subspaceTabs" />}
          <select className="input world-sort" value={sort} aria-label={t('sortBy')} title={t('sortBy')} onChange={(e) => app.setSubspaceSort(e.target.value as SubspaceSort)}>
            {SORTS.map((v) => (
              <option key={v} value={v}>
                {t(`sort_${v}` as MessageKey)}
              </option>
            ))}
          </select>
        </div>

        <div className="world-list scroll">
          {!lists && <span className="small muted">{t('loading')}</span>}
          {empty && <EmptyDoodle kind="room">{t(`empty_${tab}` as MessageKey)}</EmptyDoodle>}
          {/* All three lists stay built, the other two hidden: building a list's rows (and their drawn
              outlines) anew on every switch stalled the tabs' plate on its way over. */}
          {TABS.map((list) => (
            <div key={list} style={{ display: list === tab ? 'contents' : 'none' }}>
              {sorted[list].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="world-row"
                  aria-pressed={s.id === selected}
                  onClick={() => setSelected(s.id)}
                  onDoubleClick={() => play(s)}
                >
                  <WorldIcon name={s.name} cover={s.cover ?? null} />
                  <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
                    <span className="row" style={{ gap: '0 8px', flexWrap: 'wrap' }}>
                      <strong className="ellipsis" style={{ fontWeight: 600 }}>
                        {s.name}
                      </strong>
                      <span className="mono tiny muted">@{s.handle}</span>
                      {s.owner && list !== 'mine' && <UserLink username={s.owner} nested />}
                    </span>
                    <span className="tiny muted">
                      {[t('visitsCount', { count: s.visits }), t('objectsCount', { count: s.objectCount }), accessLabel(s), when(s.modifiedAt, lang)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {s.weight != null && s.weight >= HEAVY_ROOM_BYTES && (
                    <span className="chip tiny" title={t('heavyRoomTagHint', { mb: roomWeightMb(s.weight) })}>
                      {t('heavyRoomTag', { mb: roomWeightMb(s.weight) })}
                    </span>
                  )}
                  {s.online > 0 && (
                    <span className="chip tiny online-mark" title={t('onlineNowHint', { count: s.online })} aria-label={t('onlineNow', { count: s.online })}>
                      <span className="dot" data-status="online" /> {s.online}
                    </span>
                  )}
                  {s.role === 'editor' && <span className="chip tiny">{t('role_editor')}</span>}
                  {s.role === 'owner' && list !== 'mine' && <span className="chip tiny">{t('yours')}</span>}
                  {!IS_PAGES && !s.openWhenAway && !s.ownerOnline && s.role === 'guest' && <span className="chip tiny muted">{t('ownerAwayChip')}</span>}
                  {/* «Ценность» is always the rightmost mark. */}
                  <span className="chip tiny world-worth" title={t('drawingsCount', { count: s.drawings })} aria-label={t('drawingsCount', { count: s.drawings })} data-zero={s.drawings === 0 || undefined}>
                    <Icon name="drawing" size={13} /> {s.drawings}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>

        {/* With nothing to play, the next step is to make one: «Создать новый» takes the ink. */}
        <div className="world-actions">
          <Button variant={empty ? undefined : 'primary'} size="big" disabled={!current} onClick={() => current && play(current)}>
            {t('play')}
          </Button>
          <Button variant={empty ? 'primary' : undefined} size="big" onClick={() => setCreating(true)}>
            {t('createNewSubspace')}
          </Button>
        </div>
        <div className="row-wrap" style={{ justifyContent: 'center' }}>
          <Button size="sm" variant="ghost" onClick={() => void importFile()}>
            {t('importSubspace')}
          </Button>
          <Button size="sm" variant="ghost" disabled={!current || current.role === 'guest'} onClick={() => current && void app.exportSubspace(current)}>
            {t('exportSubspace')}
          </Button>
          <Button size="sm" variant="ghost" className="btn-quiet-danger" disabled={!current || current.role !== 'owner'} onClick={() => setDeleting(current)}>
            {t('deleteSubspace')}
          </Button>
        </div>
      </div>

      <CreateDialog
        open={creating || pendingImport !== null}
        initialName={pendingImport?.name ?? ''}
        importing={pendingImport !== null}
        onClose={() => {
          setCreating(false);
          app.pendingImport.set(null);
        }}
        onCreate={(name, handle) => app.createSubspace(name, handle, pendingImport?.data ?? null)}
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
                  void app.deleteSubspace(deleting.id);
                  setDeleting(null);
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

/** A subspace's cover in the list, or the first letter of its name. */
export function WorldIcon(props: { name: string; cover: string | null }) {
  const app = useApp();
  const url = useAssetUrl(app.persistence.assets, props.cover);
  return (
    <span className="world-icon" data-cover={url ? '' : undefined} aria-hidden>
      {url ? <img src={url} alt="" /> : props.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
