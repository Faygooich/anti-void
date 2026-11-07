import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n, type MessageKey } from '../../i18n';
import { resolveProfile } from '../../model/profiles';
import type { CharacterData } from '../../types/character';
import { pickFile } from '../../utils/download';
import { DropOverlay, useWindowFileDrop } from '../dnd';
import { useStore } from '../hooks';
import { Icon } from '../icons';
import { MatiaAvatar } from '../MatiaAvatar';
import { useMatiaShot } from '../matiaShot';
import { Button } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { InfoTip } from '../primitives/InfoTip';
import { EmptyDoodle } from '../sketch/EmptyDoodle';
import { ShowcaseMatia } from '../home/ShowcaseMatia';
import { useGridSort } from '../useGridSort';
import { bringIn, ColsGlyph, highlight, loadPref, PickMenu, pressKeys, savePref, usePopup } from './menuKit';

/*
 * «Мои Матии», the «Полка»: the Матии as a grid of cards (as «Сабспейсы» shows rooms), each standing on
 * her card; on the right the showcase, where the chosen one is alive as on the home screen, with her
 * temperament, her parts, her dates and everything to do with her. «Мелкие» cards show heads only;
 * «Список» is the rows of the menu before. A phone has no showcase: a bar under the grid instead.
 */

/** In the order of the list: «Мелкие», «Средние», «Крупные», «Список». */
const COLS = [6, 5, 4, 'list'] as const;
type Cols = (typeof COLS)[number];
const SORTS = ['mod', 'made', 'name', 'tmp', 'hand'] as const;
type Sort = (typeof SORTS)[number];
/** Kept in this browser, like the view of «Сабспейсы». */
const COLS_KEY = 'anti-void.matiaCols';
const SORT_KEY = 'anti-void.matiaSort';
/** «Ручная расстановка»: the ids in the order the player put them. */
const ORDER_KEY = 'anti-void.matiaOrder';

const loadCols = () => loadPref<Cols>(COLS_KEY, (v) => (v === 'list' ? 'list' : (COLS as readonly unknown[]).includes(Number(v)) ? (Number(v) as Cols) : undefined), 4);
const loadSort = () => loadPref<Sort>(SORT_KEY, (v) => ((SORTS as readonly string[]).includes(v) ? (v as Sort) : undefined), 'mod');
const loadOrder = () =>
  loadPref<string[]>(ORDER_KEY, (v) => {
    const a: unknown = JSON.parse(v);
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : undefined;
  }, []);

/** A computer's window (the showcase is there); a phone has the bar instead, and no live Матия to run for nothing. */
const WIDE = '(min-width: 641px)';
function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof matchMedia !== 'function' || matchMedia(WIDE).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

function day(iso: string, lang: 'ru' | 'en'): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short' }).replace('.', '');
}

/** «⋯» of a Матия (the phone's bar): duplicate, download and delete. */
function MatiaMore(props: { big?: boolean; onDuplicate(): void; onExport(): void; onDelete(): void }) {
  const { t } = useI18n();
  const { open, setOpen, presence, root, run } = usePopup<HTMLSpanElement>();
  return (
    <span ref={root} className="sub-more">
      <Button size={props.big ? 'big' : 'sm'} className="btn-icon" aria-label={t('moreActions')} title={t('moreActions')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="more" size={16} />
      </Button>
      {presence.mounted && (
        <div className={`card menu-pop sub-more-pop ${presence.className}`} role="menu">
          <Button size="sm" variant="ghost" role="menuitem" onClick={run(props.onDuplicate)}>
            {t('duplicate')}
          </Button>
          <Button size="sm" variant="ghost" role="menuitem" onClick={run(props.onExport)}>
            {t('exportMatia')}
          </Button>
          <Button size="sm" variant="ghost" role="menuitem" className="btn-quiet-danger" onClick={run(props.onDelete)}>
            {t('remove')}
          </Button>
        </div>
      )}
    </span>
  );
}

/** The six dots to drag a card by (a finger needs them; a mouse can take the whole card). */
function Grip(props: Record<string, unknown>) {
  const { t } = useI18n();
  return (
    <span className="mats-grip" title={t('matiaDragHint')} aria-hidden {...props}>
      <Icon name="grip" size={16} />
    </span>
  );
}

/** A Матия standing on her card: the game's own picture of her, or her face while it is drawn. */
function Standing(props: { character: CharacterData }) {
  const app = useApp();
  const url = useMatiaShot(props.character, app.persistence.assets);
  return url ? <img className="mats-shot" src={url} alt="" draggable={false} /> : <MatiaAvatar className="mats-head mats-wait" character={props.character} assets={app.persistence.assets} />;
}

/** "Мои Матии": the player's library — pick who you play as, edit, copy, export, import. */
export function MatiasScreen() {
  const app = useApp();
  const { t, lang } = useI18n();
  const list = useStore(app.matias);
  const active = useStore(app.character);
  const [selected, setSelected] = useState<string | null>(active?.id ?? null);
  const [deleting, setDeleting] = useState<CharacterData | null>(null);
  const [query, setQuery] = useState('');
  const [cols, setCols] = useState<Cols>(loadCols);
  const [sort, setSort] = useState<Sort>(loadSort);
  const [order, setOrder] = useState<string[]>(loadOrder);
  const search = useRef<HTMLInputElement>(null);
  const wide = useWide();
  const asList = cols === 'list';
  const heads = cols === 6;

  const q = query.trim().toLowerCase();
  const tname = (m: CharacterData) => resolveProfile(m).name[lang];
  const sorted = useMemo(() => {
    const by = [...list];
    if (sort === 'hand') {
      // New ones (not placed yet) first, then the player's order.
      const at = new Map(order.map((id, i) => [id, i]));
      return by.sort((a, b) => (at.get(a.id) ?? -1) - (at.get(b.id) ?? -1));
    }
    const name = (a: CharacterData, b: CharacterData) => a.name.localeCompare(b.name, lang);
    if (sort === 'name') return by.sort(name);
    if (sort === 'tmp') return by.sort((a, b) => resolveProfile(a).name[lang].localeCompare(resolveProfile(b).name[lang], lang) || name(a, b));
    if (sort === 'made') return by.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return by.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  }, [list, sort, order, lang]);
  const rows = useMemo(() => sorted.filter((m) => !q || m.name.toLowerCase().includes(q) || resolveProfile(m).name[lang].toLowerCase().includes(q)), [sorted, q, lang]);
  const current = rows.find((m) => m.id === selected) ?? rows[0] ?? null;
  useEffect(() => {
    if (current && current.id !== selected) setSelected(current.id);
  }, [current, selected]);

  // «Ручная расстановка»: drag a card where it should stand (not while searching: half the Матии are hidden then).
  const byHand = sort === 'hand' && !q;
  const sorter = useGridSort(
    rows.length,
    (from, to) => {
      const ids = rows.map((m) => m.id);
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved!);
      setOrder(ids);
      savePref(ORDER_KEY, JSON.stringify(ids));
    },
    byHand,
  );

  // «/» puts the cursor into the search, as in «Сабспейсы».
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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

  const empty = list.length === 0;
  const importFile = async () => {
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.importMatiaFile(file);
  };
  const dropping = useWindowFileDrop({ kinds: ['subspace'], onFiles: ([f]) => void app.importMatiaFile(f!), onReject: () => app.notify('dropWrongKind', undefined, 'error') });
  const play = (m: CharacterData) => void app.chooseMatia(m.id);
  const isActive = (m: CharacterData) => m.id === active?.id;
  const parts = (m: CharacterData) => {
    const on = Object.values(m.parts).filter((p) => p.enabled).length;
    return { n: on, total: Object.keys(m.parts).length };
  };
  const playBtn = (m: CharacterData, big = false) =>
    isActive(m) ? (
      <Button size={big ? 'big' : undefined} disabled className="mats-play">
        {t('activeMatia')}
      </Button>
    ) : (
      <Button variant="primary" size={big ? 'big' : undefined} className="mats-play" onClick={() => play(m)}>
        <Icon name="play" size={12} /> {t('playAsHer')}
      </Button>
    );
  const pick = (m: CharacterData, el: HTMLElement) => {
    setSelected(m.id);
    bringIn(el);
  };

  const createCard = asList ? (
    <div className="world-row sub-row sub-new" role="button" tabIndex={0} onClick={() => app.createMatia()} onKeyDown={pressKeys(() => app.createMatia())}>
      <span className="world-icon sub-row-sign">
        <Icon name="plus" size={18} />
      </span>
      <strong className="grow mats-name">{t('newMatia')}</strong>
      <Button
        size="sm"
        variant="ghost"
        onClick={(e) => {
          e.stopPropagation();
          void importFile();
        }}
      >
        {t('importMatia')}
      </Button>
    </div>
  ) : (
    <div className="sub-card sub-new mats-card" role="button" tabIndex={0} onClick={() => app.createMatia()} onKeyDown={pressKeys(() => app.createMatia())}>
      <span className="sub-name ellipsis">{t('newMatia')}</span>
      <span className="sub-cover sub-cover-new mats-cover">
        <Icon name="plus" size={30} />
        {!heads && (
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              void importFile();
            }}
          >
            {t('importMatia')}
          </Button>
        )}
      </span>
    </div>
  );

  return (
    <div className="screen subs-screen">
      <DropOverlay active={dropping} hint={t('dropMatia')} />
      {empty ? (
        // No Матии yet: the Матия drawn but not coloured in, her line and the two ways to get one.
        <div className="card worlds float-in mats-empty-card">
          <div className="subs-top">
            <Button size="sm" variant="ghost" onClick={() => app.home()}>
              {t('back')}
            </Button>
            <span className="subs-title-row">
              <h2 className="h2">{t('myMatias')}</h2>
              <InfoTip id="myMatias" title={t('myMatias')} />
            </span>
          </div>
          <div className="subs-empty">
            <EmptyDoodle kind="matia">{t('noMatiasYet')}</EmptyDoodle>
            <span className="subs-empty-actions">
              <Button variant="primary" onClick={() => app.createMatia()}>
                <Icon name="plus" size={14} /> {t('newMatia')}
              </Button>
              <Button variant="ghost" onClick={() => void importFile()}>
                {t('importMatia')}
              </Button>
            </span>
          </div>
        </div>
      ) : (
        <div className={`card worlds subs mats float-in${asList ? ' subs-as-list' : ''}`}>
          <div className="subs-top">
            <Button size="sm" variant="ghost" onClick={() => app.home()}>
              {t('back')}
            </Button>
            <span className="subs-title-row">
              <h2 className="h2">{t('myMatias')}</h2>
              <InfoTip id="myMatias" title={t('myMatias')} />
            </span>
            <label className="subs-search">
              <Icon name="search" size={15} />
              <input
                ref={search}
                value={query}
                placeholder={t('matiaSearch')}
                aria-label={t('matiaSearch')}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.stopPropagation();
                    setQuery('');
                  } else if (e.key === 'Enter' && current) play(current);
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
            <span className="mats-tools">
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
                onChange={(n) => (setCols(n), savePref(COLS_KEY, String(n)))}
              />
              <PickMenu
                className="subs-sort"
                label={t('sortBy')}
                value={sort}
                options={SORTS.map((v) => ({ value: v, label: t(`matiaSort_${v}` as MessageKey) }))}
                button={t(`matiaSort_${sort}` as MessageKey)}
                onChange={(v) => (setSort(v), savePref(SORT_KEY, v))}
              />
            </span>
          </div>

          <div className="mats-body">
            <div className="subs-grid scroll mats-grid" data-cols={cols} data-hand={byHand || undefined} style={asList ? undefined : { ['--subs-cols' as string]: cols }}>
              {createCard}
              {rows.map((m, i) => {
                const on = m.id === current?.id;
                const sp = sorter.rowProps(i);
                const grip = byHand && <Grip {...sorter.handleProps(i)} />;
                const p = parts(m);
                const common = {
                  ...sp,
                  'data-matia': m.id,
                  role: 'button',
                  tabIndex: 0,
                  'aria-pressed': on,
                  onClick: (e: { currentTarget: HTMLElement }) => pick(m, e.currentTarget),
                  onDoubleClick: () => play(m),
                  onKeyDown: pressKeys(() => (on ? play(m) : setSelected(m.id))),
                };
                if (asList)
                  return (
                    <div key={m.id} {...common} className="world-row sub-row mats-row">
                      <MatiaAvatar character={m} assets={app.persistence.assets} />
                      <span className="stack-sm grow" style={{ gap: 2, minWidth: 0 }}>
                        <strong className="ellipsis mats-name">{highlight(m.name, q)}</strong>
                        <span className="tiny muted ellipsis">
                          {highlight(tname(m), q)} · {t('matiaParts', p)} · {t('matiaEdited', { date: day(m.modifiedAt, lang) })}
                        </span>
                      </span>
                      {isActive(m) && <span className="chip tiny">{t('activeMatia')}</span>}
                      {grip}
                    </div>
                  );
                return (
                  <div key={m.id} {...common} className="sub-card mats-card">
                    <span className="sub-name ellipsis">{highlight(m.name, q)}</span>
                    {grip}
                    <span className="sub-cover mats-cover">
                      {heads ? <MatiaAvatar className="mats-head" character={m} assets={app.persistence.assets} /> : <Standing character={m} />}
                      {isActive(m) &&
                        (cols === 6 || cols === 5 ? (
                          // «Мелкие» and «Средние»: a dot, the words would cover most of her.
                          <span className="mats-on-dot" title={t('activeMatia')} aria-label={t('activeMatia')} />
                        ) : (
                          <span className="sub-tags">
                            <span className="chip tiny">{t('activeMatia')}</span>
                          </span>
                        ))}
                    </span>
                    {!heads && <span className="sub-meta ellipsis">{t('matiaEdited', { date: day(m.modifiedAt, lang) })}</span>}
                  </div>
                );
              })}
              {rows.length === 0 && <span className="small muted subs-none">{t('matiaSearchEmpty')}</span>}
            </div>

            {/* The showcase: the chosen one alive, as on the home screen, and all there is about her. */}
            <aside className="mats-pv">
              {current && wide ? (
                <>
                  <ShowcaseMatia className="mats-stage" character={current} assets={app.persistence.assets} />
                  <div className="mats-pv-body">
                    <h3 className="mats-pv-name ellipsis">{current.name}</h3>
                    <span className="mats-pv-chips">
                      <span className="chip tiny">{tname(current)}</span>
                      <span className="chip tiny" title={t('matiaPartsHint', parts(current))}>
                        {t('matiaParts', parts(current))}
                      </span>
                      {isActive(current) && <span className="chip tiny" data-active="true">{t('activeMatia')}</span>}
                    </span>
                    <span className="tiny muted">{t('matiaDates', { made: day(current.createdAt, lang), edited: day(current.modifiedAt, lang) })}</span>
                    <span className="mats-pv-act">
                      {playBtn(current)}
                      <Button onClick={() => app.editMatia(current.id)}>
                        <Icon name="edit" size={13} /> {t('editThisMatia')}
                      </Button>
                    </span>
                    <span className="mats-pv-more">
                      <Button size="sm" variant="ghost" onClick={() => void app.duplicateMatia(current.id)}>
                        {t('duplicate')}
                      </Button>
                      <Button size="sm" variant="ghost" title={t('exportMatia')} onClick={() => void app.downloadMatia(current)}>
                        {t('matiaDownloadShort')}
                      </Button>
                      <Button size="sm" variant="ghost" className="btn-quiet-danger" onClick={() => setDeleting(current)}>
                        {t('remove')}
                      </Button>
                    </span>
                  </div>
                </>
              ) : (
                <span className="small muted mats-pv-none">{t('matiaSearchEmpty')}</span>
              )}
            </aside>
          </div>

          {/* A phone: no showcase, the chosen one's bar under the grid. */}
          {current && (
            <div className="subs-phone-bar">
              <span className="subs-phone-name">
                <strong className="ellipsis">{current.name}</strong>
                <span className="tiny muted ellipsis">
                  {tname(current)} · {t('matiaParts', parts(current))}
                </span>
              </span>
              {playBtn(current, true)}
              <Button size="big" className="btn-icon" aria-label={t('editThisMatia')} title={t('editThisMatia')} onClick={() => app.editMatia(current.id)}>
                <Icon name="edit" size={16} />
              </Button>
              <MatiaMore big onDuplicate={() => void app.duplicateMatia(current.id)} onExport={() => void app.downloadMatia(current)} onDelete={() => setDeleting(current)} />
            </div>
          )}
        </div>
      )}

      <Dialog open={deleting !== null} onClose={() => setDeleting(null)} label={t('deleteMatiaTitle')}>
        {deleting && (
          <div className="stack">
            <h2 className="h2">{t('deleteMatiaTitle')}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {t('deleteMatiaText', { name: deleting.name })}
            </p>
            <div className="row-wrap">
              <Button
                className="btn-quiet-danger"
                onClick={() => {
                  void app.deleteMatia(deleting.id);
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
