import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { GameSession } from '../../game/GameSession';
import type { EditorUiState } from '../../game/GameStores';
import { useI18n } from '../../i18n';
import { ruPlural } from '../../i18n/matia';
import { ancestors, byId, canNest, childrenOf, shownIn, thingsIn } from '../../model/tree';
import { dropPlan, TREE_CHIPS, treeFilter, type DropAt, type TreeChip } from '../../model/treeView';
import { isGroup, isThing, type GroupObject, type SubspaceObject } from '../../types/subspace';
import { Icon, type IconName } from '../../ui/icons';
import { Button, Select } from '../../ui/primitives/controls';
import { isPicked, pickFromList } from './GroupPanel';
import { withLock } from './ObjectTabs';

/**
 * The room's objects as stacks of paper (the author's pick, «Стопки листков»): a group shut is a
 * little stack with how many objects it holds; open, it is a plate with what is inside. A row is
 * dragged by its grip: onto a stack it goes into that group, between rows it lands there (in that
 * row's group). The stacks each player opened are kept per room on this device.
 */

/** A press on a row becomes a drag once the mouse goes this far, px. */
const MOUSE_THRESHOLD = 5;
/** The middle of a group's row this tall (of its height) drops into the group; above or below, beside it. */
const INTO_BAND = 0.5;
/** Near the scroll box's top or bottom edge the list scrolls by itself while dragging, px. */
const EDGE = 36;
const EDGE_SPEED = 12;

const kindIcon = (o: SubspaceObject): IconName => (o.kind === 'wall' ? 'kindWall' : o.kind === 'npc' ? 'kindNpc' : o.kind === 'group' ? 'folder' : 'kindSpatial');

/** Which stacks a player opened in a room, kept on this device. */
function openKey(room: string): string {
  return `av.objectTree.open.${room}`;
}
function loadOpen(room: string): Set<string> {
  try {
    const raw = localStorage.getItem(openKey(room));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}
function saveOpen(room: string, open: ReadonlySet<string>): void {
  try {
    localStorage.setItem(openKey(room), JSON.stringify([...open]));
  } catch {
    // Private mode or full storage: the stacks just start shut next time.
  }
}

/** What was picked last: the list scrolls to its row when it comes back (its form had covered it). */
let lastPicked: string | null = null;

/**
 * Something picked (in the room or the list): the stacks around it open, so its row is there when
 * the list shows, even if the list was hidden behind the object's form meanwhile. True if any opened.
 */
export function revealInTree(room: string, objects: readonly SubspaceObject[], id: string): boolean {
  lastPicked = id;
  const all = byId(objects);
  const o = all.get(id);
  if (!o) return false;
  const open = loadOpen(room);
  const shut = ancestors(o, all).filter((g) => !open.has(g.id));
  if (!shut.length) return false;
  saveOpen(room, new Set([...open, ...shut.map((g) => g.id)]));
  return true;
}

/** A name with the words searched for marked. */
export function Marked(props: { text: string; query: string }) {
  const q = props.query.trim().toLowerCase();
  const i = q ? props.text.toLowerCase().indexOf(q) : -1;
  if (i < 0) return <>{props.text}</>;
  return (
    <>
      {props.text.slice(0, i)}
      <mark className="tree-mark">{props.text.slice(i, i + q.length)}</mark>
      {props.text.slice(i + q.length)}
    </>
  );
}

interface TreeDrag {
  id: string;
  dy: number;
  at: DropAt | null;
}

/** The drag of a row: the row follows the pointer, the spot it would land on is marked. */
function useTreeDrag(onDrop: (id: string, at: DropAt) => void, allowed: (id: string, at: DropAt) => boolean) {
  const [drag, setDrag] = useState<TreeDrag | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const suppressClick = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  const latest = useRef({ onDrop, allowed });
  latest.current = { onDrop, allowed };
  useEffect(() => () => stop.current?.(), []);

  const begin = (id: string, e: ReactPointerEvent, immediate: boolean) => {
    if (e.button !== 0 || stop.current || !box.current) return;
    const scroller = scrollParent(box.current);
    if (!scroller) return;
    const origin = () => scroller.getBoundingClientRect().top - scroller.scrollTop;
    // Every row's spot at the start, in the scroll box's content coordinates.
    const rows = [...box.current.querySelectorAll<HTMLElement>('[data-tree-row]')].map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.dataset.treeRow!, group: el.dataset.treeGroup !== undefined, top: r.top - origin(), h: r.height };
    });
    const start = e.clientY - origin();
    let pointerY = e.clientY;
    let started = immediate;
    let raf = 0;

    const spotAt = (y: number): DropAt | null => {
      const row = rows.find((r) => y >= r.top && y < r.top + r.h) ?? (y < (rows[0]?.top ?? 0) ? rows[0] : rows[rows.length - 1]);
      if (!row || row.id === id) return null;
      const f = (y - row.top) / row.h;
      const band = (1 - INTO_BAND) / 2;
      const at: DropAt = row.group && f >= band && f <= 1 - band ? { kind: 'into', id: row.id } : { kind: f < 0.5 ? 'before' : 'after', id: row.id };
      return latest.current.allowed(id, at) ? at : null;
    };
    const place = () => {
      const y = pointerY - origin();
      setDrag({ id, dy: y - start, at: spotAt(y) });
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const r = scroller.getBoundingClientRect();
      const push = pointerY < r.top + EDGE ? -(r.top + EDGE - pointerY) : pointerY > r.bottom - EDGE ? pointerY - (r.bottom - EDGE) : 0;
      if (!push) return;
      const before = scroller.scrollTop;
      scroller.scrollTop += Math.max(-EDGE_SPEED, Math.min(EDGE_SPEED, push / 3));
      if (scroller.scrollTop !== before) place();
    };
    const go = () => {
      started = true;
      document.body.dataset.dragSort = '';
      raf = requestAnimationFrame(tick);
      place();
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      pointerY = ev.clientY;
      if (!started) {
        if (Math.abs(ev.clientY - e.clientY) < MOUSE_THRESHOLD && Math.abs(ev.clientX - e.clientX) < MOUSE_THRESHOLD) return;
        go();
      }
      ev.preventDefault();
      place();
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const was = started;
      const at = spotAt(pointerY - origin());
      finish();
      if (!was) return;
      suppressClick.current = ev.type === 'pointerup';
      setTimeout(() => (suppressClick.current = false), 0);
      if (ev.type === 'pointerup' && at) latest.current.onDrop(id, at);
    };
    const finish = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      cancelAnimationFrame(raf);
      delete document.body.dataset.dragSort;
      stop.current = null;
      setDrag(null);
    };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    stop.current = finish;
    if (immediate) {
      e.preventDefault();
      go();
    }
  };

  /** On a row's own element: a mouse drags it after a few pixels; the click ending a drag is swallowed. */
  const rowProps = (id: string) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.pointerType === 'mouse') begin(id, e, false);
    },
    onClickCapture: (e: ReactMouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  });
  /** On a grip: a finger or pen drags from there at once. */
  const gripProps = (id: string) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      e.stopPropagation();
      begin(id, e, true);
    },
  });
  return { box, drag, rowProps, gripProps };
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll') return p;
  }
  return document.scrollingElement as HTMLElement | null;
}

function useCount() {
  const { t, lang } = useI18n();
  return (n: number) => (lang === 'ru' ? `${n} ${ruPlural(n, [t('objectWord1'), t('objectWord2'), t('objectWord5')])}` : `${n} ${n === 1 ? t('objectWord1') : t('objectWord2')}`);
}

export function ObjectTree(props: { game: GameSession; objects: readonly SubspaceObject[]; editor: EditorUiState; toggle(o: SubspaceObject): void }) {
  const { t } = useI18n();
  const count = useCount();
  const { game, objects, editor } = props;
  const client = game.session.client;
  const room = client.state.subspace.id;
  const [open, setOpen] = useState<Set<string>>(() => loadOpen(room));
  useEffect(() => setOpen(loadOpen(room)), [room]);
  const all = useMemo(() => byId(objects), [objects]);
  const groups = useMemo(() => objects.filter(isGroup), [objects]);
  const allOpen = groups.length > 0 && groups.every((g) => open.has(g.id));
  // Searching or filtered: only what passes shows, every group with something found in it open (not kept).
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<TreeChip | null>(null);
  const shown = useMemo(() => treeFilter(objects, query, chip), [objects, query, chip]);
  // While filtered a group is open when something of it shows; one with nothing shown inside is a stack.
  const isOpen = (id: string) => (shown ? childrenOf(id, objects).some((c) => shown.has(c.id)) : open.has(id));
  const { lang } = useI18n();
  const rulesText = (n: number) => (lang === 'ru' ? `${n} ${ruPlural(n, [t('ruleWord1'), t('ruleWord2'), t('ruleWord5')])}` : `${n} ${n === 1 ? 'rule' : 'rules'}`);

  const setStacks = (next: Set<string>) => {
    setOpen(next);
    saveOpen(room, next);
  };
  const flip = (id: string) => {
    const next = new Set(open);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setStacks(next);
  };

  // Something picked in the room inside shut stacks: they open down to it, and the list scrolls to its row.
  const picked = editor.selectedId ?? editor.groupId ?? null;
  const box = useRef<HTMLDivElement | null>(null);
  const scrollTo = (id: string) => requestAnimationFrame(() => box.current?.querySelector(`[data-tree-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  useEffect(() => {
    if (!picked) return;
    if (revealInTree(room, objects, picked)) setOpen(loadOpen(room));
    scrollTo(picked);
    // Only when the pick changes: the player may shut the stack again afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked]);
  // Back from an object's form: its row is where the list scrolls.
  useEffect(() => {
    if (lastPicked && !picked) scrollTo(lastPicked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drop = (id: string, at: DropAt) => {
    const moved = all.get(id);
    if (!moved) return;
    const plan = dropPlan(objects, moved, at);
    if (!plan) return;
    if ((moved.parent ?? undefined) !== plan.parent) {
      const next = { ...moved };
      if (plan.parent) next.parent = plan.parent;
      else delete next.parent;
      client.updateObject(next);
      // A stack something is dropped into opens, so it is seen where it went.
      if (plan.parent && !open.has(plan.parent)) setStacks(new Set([...open, plan.parent]));
    }
    client.moveObject(id, plan.index);
  };
  const allowed = (id: string, at: DropAt) => {
    const moved = all.get(id);
    return !!moved && dropPlan(objects, moved, at) !== null;
  };
  const tree = useTreeDrag(drop, allowed);

  const rowState = (o: SubspaceObject) => {
    const d = tree.drag;
    return {
      'data-tree-row': o.id,
      'data-tree-group': isGroup(o) ? '' : undefined,
      'data-picked': isPicked(editor, o, objects) || undefined,
      'data-tree-dragging': d?.id === o.id ? '' : undefined,
      'data-drop': d?.at?.id === o.id ? d.at.kind : undefined,
      style: d?.id === o.id ? { transform: `translateY(${d.dy}px)` } : undefined,
    };
  };

  const toggles = (o: SubspaceObject) => (
    <>
      {/* Like layers in a drawing app: faint while off, inked in while on. */}
      <button
        type="button"
        className="object-list-toggle"
        data-on={!o.visible || undefined}
        aria-pressed={!o.visible}
        aria-label={`${o.visible ? t('objectHide') : t('objectShow')}: ${o.name}`}
        title={o.visible ? t('objectHide') : t('objectShow')}
        onClick={() => props.toggle({ ...o, visible: !o.visible })}
      >
        <Icon name={o.visible ? 'eye' : 'eyeClosed'} />
      </button>
      <button
        type="button"
        className="object-list-toggle"
        data-on={o.locked || undefined}
        aria-pressed={!!o.locked}
        aria-label={`${o.locked ? t('objectUnlock') : t('objectLock')}: ${o.name}`}
        title={o.locked ? t('objectUnlock') : t('objectLock')}
        onClick={() => props.toggle(withLock(o, !o.locked))}
      >
        <Icon name={o.locked ? 'lock' : 'unlock'} />
      </button>
      <span className="object-list-grip" title={t('objectDragHint')} {...tree.gripProps(o.id)}>
        <Icon name="grip" />
      </span>
    </>
  );

  const chevron = (g: GroupObject) => (
    <button type="button" className="tree-chevron" disabled={!!shown} data-open={isOpen(g.id) || undefined} aria-expanded={isOpen(g.id)} aria-label={isOpen(g.id) ? t('treeCollapse') : t('treeExpand')} title={isOpen(g.id) ? t('treeCollapse') : t('treeExpand')} onClick={() => flip(g.id)}>
      <Icon name="chevron" />
    </button>
  );

  const rulePill = (o: SubspaceObject) =>
    o.rules.length > 0 && (
      <span className="tree-rules" title={rulesText(o.rules.length)}>
        {o.rules.length}
      </span>
    );

  const thingRow = (o: SubspaceObject) => (
    <div key={o.id} className="object-list-item object-list-row" {...rowState(o)} {...tree.rowProps(o.id)}>
      <button type="button" className="object-list-pick" aria-pressed={isPicked(editor, o, objects)} onClick={(e) => pickFromList(game, o.id, e)}>
        <span className="object-kind" role="img" title={t(`kind_${o.kind}`)} aria-label={t(`kind_${o.kind}`)} data-hidden={!shownIn(o, all) || undefined}>
          <Icon name={kindIcon(o)} />
        </span>
        <span className="grow">
          <Marked text={o.name} query={query} />
        </span>
        {rulePill(o)}
        {isThing(o) && o.temp && <span className="object-group-tag tiny">{t('copyTag')}</span>}
        {isThing(o) && o.link && !o.temp && (
          <span className="object-group-tag tiny" title={t('linkedHint')}>
            {t('linkedTag')}
          </span>
        )}
      </button>
      {toggles(o)}
    </div>
  );

  const groupBlock = (g: GroupObject): ReactNode => {
    const n = thingsIn(g.id, objects).length;
    const name = (
      <button type="button" className="object-list-pick" aria-pressed={isPicked(editor, g, objects)} onClick={(e) => pickFromList(game, g.id, e)}>
        <span className="grow tree-group-name" data-hidden={!shownIn(g, all) || undefined}>
          <Marked text={g.name} query={query} />
        </span>
        {rulePill(g)}
      </button>
    );
    if (!isOpen(g.id)) {
      return (
        <div key={g.id} className="stack" data-picked={isPicked(editor, g, objects) || undefined}>
          <span className="stack-sheet stack-sheet-2" aria-hidden />
          <span className="stack-sheet stack-sheet-1" aria-hidden />
          <div className="stack-card object-list-row" {...rowState(g)} {...tree.rowProps(g.id)}>
            {chevron(g)}
            {name}
            <span className="stack-count" title={count(n)}>
              {n}
            </span>
            {toggles(g)}
          </div>
        </div>
      );
    }
    return (
      <div key={g.id} className="stack-open" data-picked={isPicked(editor, g, objects) || undefined}>
        <div className="object-list-item object-list-row stack-open-head" {...rowState(g)} {...tree.rowProps(g.id)}>
          {chevron(g)}
          {name}
          <span className="stack-count" title={count(n)}>
            {n}
          </span>
          {toggles(g)}
        </div>
        <div className="stack-inner">{level(g.id)}</div>
      </div>
    );
  };

  const level = (parent: string | null): ReactNode =>
    childrenOf(parent, objects)
      .filter((o) => !shown || shown.has(o.id))
      .map((o) => (isGroup(o) ? groupBlock(o) : thingRow(o)));

  return (
    <div
      className="object-tree"
      ref={(el) => {
        box.current = el;
        tree.box.current = el;
      }}
    >
      {objects.length > 0 && (
        <>
          <label className="subs-search tree-search">
            <Icon name="search" size={15} />
            <input value={query} placeholder={t('treeSearch')} aria-label={t('treeSearch')} onChange={(e) => setQuery(e.target.value)} 
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || !query) return;
                e.stopPropagation();
                setQuery('');
              }}
            />
            {query && (
              <button type="button" className="tree-search-clear" aria-label={t('treeSearchClear')} title={t('treeSearchClear')} onClick={() => setQuery('')}>
                <Icon name="close" />
              </button>
            )}
          </label>
          <div className="tree-chips">
            {TREE_CHIPS.filter((c) => c !== 'groups' || groups.length > 0).map((c) => (
              <button key={c} type="button" className="chip tree-chip" aria-pressed={chip === c} onClick={() => setChip(chip === c ? null : c)}>
                {t(`treeChip_${c}`)}
              </button>
            ))}
          </div>
        </>
      )}
      {groups.length > 0 && !shown && (
        <div className="row tree-tools">
          <span className="tiny muted grow">{allOpen ? '' : t('treeShutHint')}</span>
          <Button size="sm" onClick={() => setStacks(allOpen ? new Set() : new Set(groups.map((g) => g.id)))}>
            <Icon name={allOpen ? 'collapse' : 'expand'} /> {allOpen ? t('treeCollapseAll') : t('treeExpandAll')}
          </Button>
        </div>
      )}
      {shown && shown.size === 0 ? <span className="small muted">{t('treeNothing')}</span> : level(null)}
    </div>
  );
}

/** «В группе»: which group the object is in, for a phone or anyone who doesn't drag (groups it can't go into are left out). */
export function GroupField(props: { game: GameSession; obj: SubspaceObject; objects: readonly SubspaceObject[]; onChange(parent: string | undefined): void }) {
  const { t } = useI18n();
  const { obj, objects } = props;
  const all = byId(objects);
  const options = objects.filter((g): g is GroupObject => isGroup(g) && g.id !== obj.id && canNest(obj, g, objects));
  const label = (g: GroupObject) => [...ancestors(g, all).reverse(), g].map((x) => x.name).join(' › ');
  if (!options.length && !obj.parent) return null;
  return <Select<string> label={t('inGroupField')} value={obj.parent ?? ''} options={[{ value: '', label: t('noGroup') }, ...options.map((g) => ({ value: g.id, label: label(g) }))]} onChange={(v) => props.onChange(v || undefined)} />;
}
