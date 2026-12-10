import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import type { SubspaceSummary } from '../../backend/types';
import { ServerBackend } from '../../backend/ServerBackend';
import { HEAVY_ROOM_BYTES, roomWeightMb } from '../../config/heavyRoom';
import { IS_PAGES } from '../../config/target';
import { useI18n, type MessageKey } from '../../i18n';
import { normalizeHandle, suggestHandle } from '../../model/handle';
import { sortSubspaces, type SubspaceSort } from '../../model/ranking';
import { pickFile } from '../../utils/download';
import { DropOverlay, useWindowFileDrop } from '../dnd';
import { useStore } from '../hooks';
import { Button, Note } from '../primitives/controls';
import { InfoTip } from '../primitives/InfoTip';
import { Dialog } from '../primitives/Dialog';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { UserLink } from '../profile/UserLink';
import { Icon } from '../icons';
import { EmptyDoodle } from '../sketch/EmptyDoodle';
import { penStroke } from '../sketch/handDrawn';
import { bringIn, ColsGlyph, highlight, PickMenu, pressKeys, usePopup } from './menuKit';
import { phoneLand, phoneUI } from '../../game/input/touch';
import { helpText } from '../../i18n/help';

type Tab = 'mine' | 'shared' | 'public';
/** «Все» is the three lists at once: the search looks through all of them. */
type Filter = 'all' | Tab;
const FILTERS: readonly Filter[] = ['all', 'mine', 'shared', 'public'];
const REFRESH_MS = 15_000;
/** No order by name or date on purpose. Nobody else plays in the browser-only build, so no "playing now" there. */
const SORTS: readonly SubspaceSort[] = IS_PAGES ? ['value', 'visits'] : ['value', 'visits', 'online'];
/** «Всего» and «Онлайн» under the title count the whole site (/api/info), not only what the lists show. */
type SiteCount = { subspaces: number; online: number | null };
async function fetchSiteCount(url: string): Promise<SiteCount | null> {
  try {
    const res = await fetch(`${url}/api/info`, { cache: 'no-store' });
    if (!res.ok) return null;
    const info = (await res.json()) as { subspaces?: unknown; online?: unknown };
    if (typeof info.subspaces !== 'number') return null;
    return { subspaces: info.subspaces, online: typeof info.online === 'number' ? info.online : null };
  } catch {
    return null;
  }
}

/** «Недавние»: the last @ids entered from this menu, kept in this browser only. */
const RECENT_KEY = 'anti-void.recentSubspaces';
const RECENT_MAX = 3;

function when(iso: string, lang: 'ru' | 'en'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function loadRecent(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}
function saveRecent(list: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // A private window: the menu works without it.
  }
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
 * How the rooms are shown, kept in this browser: 4 (big) to 6 (small) cards in a row on a computer (a
 * phone always has 2), or «Список», the rows the menu had before the cards.
 */
const COLS_KEY = 'anti-void.subspaceCols';
/** In the order of the list: «Мелкие», «Средние», «Крупные», «Список». */
const COLS = [6, 5, 4, 'list'] as const;
type Cols = (typeof COLS)[number];
function loadCols(): Cols {
  try {
    const v = localStorage.getItem(COLS_KEY);
    if (v === 'list') return 'list';
    const n = Number(v);
    return (COLS as readonly unknown[]).includes(n) ? (n as Cols) : 4;
  } catch {
    return 4;
  }
}
function saveCols(n: Cols): void {
  try {
    localStorage.setItem(COLS_KEY, String(n));
  } catch {
    // A private window: the grid stays as it is for this visit.
  }
}

/** «⋯» of a subspace: import, export and delete, in a small menu over the card. */
function MoreMenu(props: { current: SubspaceSummary; up?: boolean; big?: boolean; onSettings(): void; onImport(): void; onExport(): void; onDelete(): void }) {
  const { t } = useI18n();
  const { open, setOpen, presence, root, run } = usePopup<HTMLSpanElement>();
  const c = props.current;
  return (
    <span ref={root} className="sub-more" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <Button size={props.big ? 'big' : 'sm'} className="btn-icon" aria-label={t('moreActions')} title={t('moreActions')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="more" size={16} />
      </Button>
      {presence.mounted && (
        <div className={`card menu-pop sub-more-pop ${props.up ? '' : 'sub-more-down'} ${presence.className}`} role="menu">
          <Button size="sm" variant="ghost" role="menuitem" disabled={c.role !== 'owner'} onClick={run(props.onSettings)}>
            {t('roomSettings')}
          </Button>
          <Button size="sm" variant="ghost" role="menuitem" onClick={run(props.onImport)}>
            {t('importSubspace')}
          </Button>
          <Button size="sm" variant="ghost" role="menuitem" disabled={c.role === 'guest'} onClick={run(props.onExport)}>
            {t('exportSubspace')}
          </Button>
          <Button size="sm" variant="ghost" role="menuitem" className="btn-quiet-danger" disabled={c.role !== 'owner'} onClick={run(props.onDelete)}>
            {t('deleteSubspace')}
          </Button>
        </div>
      )}
    </span>
  );
}

/** «Вид ▾» of a phone held upright: how the list looks, its order, and «Обновить». */
function ViewMenu(props: { cols: Cols; sort: SubspaceSort; onCols(n: Cols): void; onSort(v: SubspaceSort): void; onRefresh(): void }) {
  const { t } = useI18n();
  const { open, setOpen, presence, root, run } = usePopup<HTMLDivElement>();
  const row = (key: string | number, label: string, on: boolean, pick: () => void) => (
    <Button key={key} variant="ghost" className="subs-view-row" role="menuitemradio" aria-checked={on} onClick={run(pick)}>
      {label}
    </Button>
  );
  return (
    <div ref={root} className="subs-view">
      <Button variant="ghost" className="subs-view-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('subsView')}
        <Icon name="chevronDown" size={12} />
      </Button>
      {presence.mounted && (
        <div className={`card menu-pop sub-more-pop subs-view-pop ${presence.className}`} role="menu" aria-label={t('subsView')}>
          <span className="subs-view-head muted">{t('subspaceGrid')}</span>
          {COLS.map((n) => row(n, t(`subspaceGrid_${n}` as MessageKey), n === props.cols, () => props.onCols(n)))}
          <hr className="divider" />
          <span className="subs-view-head muted">{t('sortBy')}</span>
          {SORTS.map((v) => row(v, t(`sort_${v}` as MessageKey), v === props.sort, () => props.onSort(v)))}
          <hr className="divider" />
          <Button variant="ghost" className="subs-view-row" role="menuitem" onClick={run(props.onRefresh)}>
            {t('refresh')}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * "Сабспейсы": every subspace you can go to, as a grid of covers. A search over all lists on top
 * (name, @id or owner; an @id that is in no list becomes «Войти в @…»), the lists as tabs with «Все»
 * first, «Создать новый» as the first card. Everything about a subspace is on its card; the chosen one
 * gets «Играть» and «⋯» in its bottom row. On a phone «Играть» is on a bar under the grid.
 */
export function WorldsScreen() {
  const app = useApp();
  const { t, lang } = useI18n();
  const lists = useStore(app.subspaces);
  const backend = useStore(app.backend);
  const [site, setSite] = useState<SiteCount | null>(null);
  const storedSort = useStore(app.subspaceSort);
  const sort = SORTS.includes(storedSort) ? storedSort : 'value';
  const pendingImport = useStore(app.pendingImport);
  const [filter, setFilter] = useState<Filter>(IS_PAGES ? 'mine' : 'all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<SubspaceSummary | null>(null);
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const [cols, setCols] = useState<Cols>(loadCols);
  const asList = cols === 'list';
  // A phone held upright: two lines of head, the view and the order under «Вид», «Играть» on the card.
  const small = useStore(phoneUI);
  const land = useStore(phoneLand);
  const upright = small && !land;
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  /** A card chosen from «Недавние»: scrolled into view once it is drawn. */
  const reveal = useRef<string | null>(null);

  const q = query.trim().replace(/^@+/, '').toLowerCase();
  // «Все» is the three lists without repeats (your public room is in «Мои» and in «Публичные»).
  const all = useMemo(() => {
    const seen = new Map<string, SubspaceSummary>();
    for (const k of ['mine', 'shared', 'public'] as const) for (const s of lists?.[k] ?? []) if (!seen.has(s.id)) seen.set(s.id, s);
    return [...seen.values()];
  }, [lists]);
  const counts = { all: all.length, mine: lists?.mine.length ?? 0, shared: lists?.shared.length ?? 0, public: lists?.public.length ?? 0 };
  // Sorted here too, so a new order shows at once; the server's answer then brings the best public ones.
  const rows = useMemo(() => {
    const pool = filter === 'all' ? all : (lists?.[filter] ?? []);
    const hit = (s: SubspaceSummary) => !q || [s.name, s.handle, s.owner].some((x) => x.toLowerCase().includes(q));
    return sortSubspaces(pool, sort).filter(hit);
  }, [all, lists, filter, sort, q]);
  /** An @id typed in full that no list has: it may still be open to whoever knows it («Войти по @id»). */
  const goHandle = q && normalizeHandle(q) === q && !all.some((s) => s.handle === q) ? q : null;
  const online = all.reduce((n, s) => n + s.online, 0);
  /** «Мои» with nothing in it: no «Создать новый» card there, a button under the drawing instead. */
  const emptyMine = !!lists && filter === 'mine' && !q && rows.length === 0;

  // Keep who's online and who's home fresh while the list is open — not in a hidden tab, which
  // catches up once it is shown again.
  useEffect(() => {
    const url = backend instanceof ServerBackend ? backend.url : null;
    const count = () => url && void fetchSiteCount(url).then((c) => c && setSite(c));
    count();
    const timer = setInterval(() => {
      if (!document.hidden) {
        void app.refreshSubspaces();
        count();
      }
    }, REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) {
        void app.refreshSubspaces();
        count();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [app, backend]);
  const current = rows.find((r) => r.id === selected) ?? rows[0] ?? null;
  useEffect(() => {
    if (current && current.id !== selected) setSelected(current.id);
  }, [current, selected]);
  useEffect(() => {
    const id = reveal.current;
    if (!id || !grid.current) return;
    reveal.current = null;
    const card = grid.current.querySelector<HTMLElement>(`[data-sub="${CSS.escape(id)}"]`);
    if (!card) return;
    const g = grid.current.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    if (c.top < g.top || c.bottom > g.bottom) grid.current.scrollTo({ top: grid.current.scrollTop + c.top - g.top - 8, behavior: 'smooth' });
  });
  // «/» puts the cursor into the search, as on many sites (not while typing somewhere else).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      search.current?.focus();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const remember = (handle: string) => {
    const next = [handle, ...recent.filter((h) => h !== handle)].slice(0, RECENT_MAX);
    setRecent(next);
    saveRecent(next);
  };
  const play = (s: SubspaceSummary) => {
    if (s.handle) remember(s.handle);
    app.requestEnter(s.id, null, s.handle ? `@${s.handle}` : s.name);
  };
  const go = (handle: string) => {
    remember(handle);
    app.requestEnter(`@${handle}`, null, `@${handle}`);
  };
  const pickRecent = (handle: string) => {
    const s = all.find((r) => r.handle === handle);
    if (!s) return go(handle);
    setQuery('');
    if (filter !== 'all' && !(lists?.[filter] ?? []).some((r) => r.id === s.id)) setFilter('all');
    setSelected(s.id);
    reveal.current = s.id;
  };
  const importFile = async () => {
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.pickImport(file);
  };
  const dropping = useWindowFileDrop({ kinds: ['subspace'], onFiles: ([f]) => void app.pickImport(f!), onReject: () => app.notify('dropWrongKind', undefined, 'error') });
  const accessLabel = (s: SubspaceSummary) => `${t(`access_${s.access}` as MessageKey)}${s.hasPassword ? ` · ${t('withPassword')}` : ''}`;
  // «⋯» is for your own rooms only: in someone else's there is nothing of yours to export or delete.
  const more = (s: SubspaceSummary, up: boolean, big = false) =>
    s.role === 'owner' && (
    <MoreMenu current={s} up={up} big={big} onSettings={() => (app.openSettingsOnEnter.set(true), play(s))} onImport={() => void importFile()} onExport={() => void app.exportSubspace(s)} onDelete={() => setDeleting(s)} />
  );
  const tabUnderline = useMemo(() => penStroke([[2, 3], [98, 3.4]], 'subs-tab'), []);

  return (
    <div className="screen subs-screen">
      <DropOverlay active={dropping} hint={t('dropWorld')} />
      <div className={`card worlds subs float-in${asList ? ' subs-as-list' : ''}`}>
        <div className="subs-top">
          {upright ? (
            <Button variant="ghost" className="btn-icon subs-back" onClick={() => app.home()} aria-label={t('back')} title={t('back')}>
              <Icon name="left" />
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => app.home()}>
              {t('back')}
            </Button>
          )}
          <div className="subs-title">
            <span className="subs-title-row">
              <h2 className="h2">{t('subspacesTitle')}</h2>
              {/* A phone upright has one «i» for the whole head. */}
              <InfoTip id="subspacesMenu" more={upright ? (['subspaceFind', 'subspaceTabs', 'subspaceView'] as const).map((id) => helpText(lang, id).text) : undefined} />
            </span>
            {lists && (
              <span className="tiny muted">
                {IS_PAGES ? t('subspacesSummaryLocal', { count: all.length }) : t('subspacesSummary', { count: site?.subspaces ?? all.length, online: site?.online ?? online })}
              </span>
            )}
          </div>
          <label className="subs-search">
            <span aria-hidden>@</span>
            <input
              ref={search}
              value={query}
              placeholder={t('subspaceSearch')}
              aria-label={t('subspaceSearch')}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                } else if (e.key === 'Enter') {
                  if (current) play(current);
                  else if (goHandle) go(goHandle);
                }
              }}
            />
            {query ? (
              <button type="button" className="subs-clear" aria-label={t('clearSearch')} title={t('clearSearch')} onClick={() => (setQuery(''), search.current?.focus())}>
                <Icon name="close" size={12} />
              </button>
            ) : (
              <kbd aria-hidden>/</kbd>
            )}
          </label>
          {upright ? (
            <ViewMenu
              cols={cols}
              sort={sort}
              onCols={(n) => (setCols(n), saveCols(n))}
              onSort={(v) => app.setSubspaceSort(v)}
              onRefresh={() => void app.refreshSubspaces()}
            />
          ) : (
            <>
              <InfoTip id="subspaceFind" className="subs-find-tip" />
              <Button size="sm" variant="ghost" onClick={() => void app.refreshSubspaces()}>
                {t('refresh')}
              </Button>
            </>
          )}
        </div>

        <div className="subs-bar">
          {!IS_PAGES && (
            <div className="subs-tabs" role="group" aria-label={t('subspacesTitle')}>
              {FILTERS.map((f) => (
                <button key={f} type="button" className="subs-tab" aria-pressed={f === filter} onClick={() => setFilter(f)}>
                  {t(`tab_${f}` as MessageKey)} <span className="n">{counts[f]}</span>
                  {f === filter && (
                    <svg className="subs-tab-line" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden>
                      <path d={tabUnderline} />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          )}
          {!IS_PAGES && !upright && <InfoTip id="subspaceTabs" />}
          {/* Not in the narrow «Список»: the tabs, the view and the order keep one line there. */}
          {recent.length > 0 && !q && !asList && (
            <span className="subs-recent">
              {t('recentSubspaces')}
              {recent.map((h) => (
                <button key={h} type="button" className="chip" onClick={() => pickRecent(h)}>
                  @{h}
                </button>
              ))}
            </span>
          )}
          {!upright && (
            <>
              <PickMenu
                className="subs-cols"
                label={t('subspaceGrid')}
                value={cols}
                options={COLS.map((n) => ({ value: n, label: t(`subspaceGrid_${n}` as MessageKey) }))}
                button={
                  <>
                    <ColsGlyph list={asList} /> {t(`subspaceGrid_${cols}` as MessageKey)}
                  </>
                }
                onChange={(n) => (setCols(n), saveCols(n))}
              />
              <PickMenu
                className="subs-sort"
                label={t('sortBy')}
                value={sort}
                options={SORTS.map((v) => ({ value: v, label: t(`sort_${v}` as MessageKey) }))}
                button={t(`sort_${sort}` as MessageKey)}
                onChange={(v) => app.setSubspaceSort(v)}
              />
              <InfoTip id="subspaceView" />
            </>
          )}
        </div>

        <div ref={grid} className="subs-grid scroll" data-cols={cols} style={asList ? undefined : { ['--subs-cols' as string]: cols }}>
          {!lists && <span className="small muted subs-loading">{t('loading')}</span>}
          {lists && filter !== 'shared' && !emptyMine && asList && (
            <div className="world-row sub-row sub-new" role="button" tabIndex={0} onClick={() => setCreating(true)} onKeyDown={pressKeys(() => setCreating(true))}>
              <span className="world-icon sub-row-sign">
                <Icon name="plus" size={18} />
              </span>
              <strong className="grow">{t('createNewSubspace')}</strong>
              <Button
                size="sm"
                variant="ghost"
                onClick={(e) => {
                  e.stopPropagation();
                  void importFile();
                }}
              >
                {t('importSubspace')}
              </Button>
            </div>
          )}
          {goHandle && asList && (
            <div className="world-row sub-row sub-new sub-go" role="button" tabIndex={0} onClick={() => go(goHandle)} onKeyDown={pressKeys(() => go(goHandle))}>
              <span className="world-icon sub-row-sign">
                <Icon name="right" size={18} />
              </span>
              <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
                <strong>{t('enterHandleCard', { handle: goHandle })}</strong>
                <span className="tiny muted">{t('enterHandleHint')}</span>
              </span>
            </div>
          )}
          {lists && filter !== 'shared' && !emptyMine && !asList && (
            <div className="sub-card sub-new" role="button" tabIndex={0} onClick={() => setCreating(true)} onKeyDown={pressKeys(() => setCreating(true))}>
              <span className="sub-name">{t('createNewSubspace')}</span>
              <span className="sub-cover sub-cover-new">
                <Icon name="plus" size={30} />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => {
                    e.stopPropagation();
                    void importFile();
                  }}
                >
                  {t('importSubspace')}
                </Button>
              </span>
            </div>
          )}
          {goHandle && !asList && (
            <div className="sub-card sub-new sub-go" role="button" tabIndex={0} onClick={() => go(goHandle)} onKeyDown={pressKeys(() => go(goHandle))}>
              <span className="sub-name">{t('enterHandleCard', { handle: goHandle })}</span>
              <span className="sub-cover sub-cover-new">
                <Icon name="right" size={30} />
              </span>
              <span className="sub-meta sub-hint">{t('enterHandleHint')}</span>
            </div>
          )}
          {rows.map((s, i) => {
            const on = s.id === current?.id;
            const stats = (
              <span className="sub-stats">
                <span title={t('visitsCount', { count: s.visits })}>
                  <Icon name="eye" size={13} /> {s.visits}
                </span>
                <span title={t('objectsCount', { count: s.objectCount })}>
                  <Icon name="cube" size={13} /> {s.objectCount}
                </span>
              </span>
            );
            const playBtn = (
              <Button
                variant="primary"
                size="sm"
                className="sub-play"
                aria-label={t('play')}
                onClick={(e) => {
                  e.stopPropagation();
                  play(s);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <Icon name="play" size={12} /> <span className="sub-play-label">{t('play')}</span>
              </Button>
            );
            const worth = (
              // «Ценность» is always the rightmost mark.
              <span className="chip tiny world-worth" title={t('drawingsCount', { count: s.drawings })} aria-label={t('drawingsCount', { count: s.drawings })} data-zero={s.drawings === 0 || undefined}>
                <Icon name="drawing" size={13} /> {s.drawings}
              </span>
            );
            const marks = (
              <>
                {s.online > 0 && (
                  <span className="chip tiny online-mark" title={t('onlineNowHint', { count: s.online })} aria-label={t('onlineNow', { count: s.online })}>
                    <span className="dot" data-status="online" /> {s.online}
                  </span>
                )}
                {s.weight != null && s.weight >= HEAVY_ROOM_BYTES && (
                  <span className="chip tiny" title={t('heavyRoomTagHint', { mb: roomWeightMb(s.weight) })}>
                    {t('heavyRoomTag', { mb: roomWeightMb(s.weight) })}
                  </span>
                )}
                {s.role === 'editor' && <span className="chip tiny">{t('role_editor')}</span>}
                {s.role === 'owner' && filter !== 'mine' && <span className="chip tiny">{t('yours')}</span>}
                {!IS_PAGES && !s.openWhenAway && !s.ownerOnline && s.role === 'guest' && <span className="chip tiny muted">{t('ownerAwayChip')}</span>}
              </>
            );
            // «Список»: the row the menu had before the cards; the chosen one gets «Играть» and «⋯» at its end.
            if (asList)
              return (
                <div
                  key={s.id}
                  data-sub={s.id}
                  className="world-row sub-row"
                  role="button"
                  tabIndex={0}
                  aria-pressed={on}
                  onClick={(e) => {
                  setSelected(s.id);
                  bringIn(e.currentTarget);
                }}
                  onDoubleClick={() => play(s)}
                  onKeyDown={pressKeys(() => (on ? play(s) : setSelected(s.id)))}
                >
                  <WorldIcon name={s.name} cover={s.cover ?? null} />
                  <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
                    <span className="row" style={{ gap: '0 8px', flexWrap: 'wrap' }}>
                      <strong className="ellipsis" style={{ fontWeight: 600 }}>
                        {highlight(s.name, q)}
                      </strong>
                      <span className="mono tiny muted">@{highlight(s.handle, q)}</span>
                      {s.owner && filter !== 'mine' && <UserLink username={s.owner} nested />}
                    </span>
                    <span className="tiny muted">{[t('visitsCount', { count: s.visits }), t('objectsCount', { count: s.objectCount }), accessLabel(s), when(s.modifiedAt, lang)].filter(Boolean).join(' · ')}</span>
                  </span>
                  {/* «Играть» first, then the marks («в игре» and the rest), the worth last. */}
                  {on && (
                    <span className="sub-play-row">
                      {playBtn}
                      {/* Up over the rows above, but not from the first rows (nothing above them in the scroll). */}
                      {more(s, i >= 2)}
                    </span>
                  )}
                  {marks}
                  {worth}
                </div>
              );
            return (
              <div
                key={s.id}
                data-sub={s.id}
                className="sub-card"
                role="button"
                tabIndex={0}
                aria-pressed={on}
                onClick={(e) => {
                  setSelected(s.id);
                  bringIn(e.currentTarget);
                }}
                onDoubleClick={() => play(s)}
                onKeyDown={pressKeys(() => (on ? play(s) : setSelected(s.id)))}
              >
                <span className="sub-name ellipsis">{highlight(s.name, q)}</span>
                <span className="sub-cover">
                  <Cover name={s.name} cover={s.cover ?? null} />
                  <span className="sub-tags">
                    {marks}
                    {on && <span className="chip tiny sub-tag-stats">{stats}</span>}
                  </span>
                </span>
                <span className="sub-meta ellipsis">
                  <span className="mono">@{highlight(s.handle, q)}</span>
                  {s.owner && (
                    <>
                      {' · '}
                      <UserLink username={s.owner} nested />
                    </>
                  )}
                </span>
                <span className="sub-meta ellipsis">
                  {accessLabel(s)} · {when(s.modifiedAt, lang)}
                </span>
                <span className="sub-foot">
                  {on ? (
                    <>
                      <span className="sub-play-row">
                        {playBtn}
                        {more(s, true)}
                      </span>
                      <span className="sub-phone-stats">{stats}</span>
                    </>
                  ) : (
                    stats
                  )}
                  <span className="grow" />
                  {worth}
                </span>
              </div>
            );
          })}
          {/* No rooms of your own yet: the drawing, a line and the two ways to get one, instead of a card. */}
          {emptyMine && (
            <div className="subs-empty">
              <EmptyDoodle kind="room">{t('empty_mine')}</EmptyDoodle>
              <span className="subs-empty-actions">
                <Button variant="primary" onClick={() => setCreating(true)}>
                  <Icon name="plus" size={14} /> {t('createNewSubspace')}
                </Button>
                <Button variant="ghost" onClick={() => void importFile()}>
                  {t('importSubspace')}
                </Button>
              </span>
            </div>
          )}
          {lists && rows.length === 0 && !goHandle && !emptyMine && (q ? <span className="small muted subs-none">{t('subspaceSearchEmpty')}</span> : <EmptyDoodle kind="room">{t(`empty_${filter}` as MessageKey)}</EmptyDoodle>)}
        </div>

        {/* A phone: the cards are small, «Играть» is a bar under them. */}
        {!upright && (current || goHandle) && (
        <div className="subs-phone-bar">
          {current ? (
            <>
              <span className="subs-phone-name">
                <strong className="ellipsis">{current.name}</strong>
                <span className="tiny muted ellipsis">
                  @{current.handle} · {t('visitsCount', { count: current.visits })}
                </span>
              </span>
              <Button variant="primary" size="big" onClick={() => play(current)}>
                {t('play')}
              </Button>
              {more(current, true, true)}
            </>
          ) : goHandle ? (
            <Button variant="primary" size="big" onClick={() => go(goHandle)}>
              {t('enterHandleCard', { handle: goHandle })}
            </Button>
          ) : null}
        </div>
        )}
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

/** A subspace's cover on its card, or the first letter of its name on lavender. */
function Cover(props: { name: string; cover: string | null }) {
  const app = useApp();
  const url = useAssetUrl(app.persistence.assets, props.cover);
  return url ? <img className="sub-cover-img" src={url} alt="" draggable={false} /> : <span className="sub-cover-letter">{props.name.slice(0, 1).toUpperCase()}</span>;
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
