import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { ancestors, byId, childrenOf, thingsIn } from '../../model/tree';
import { nameHits, treeFilter } from '../../model/treeView';
import { isGroup, type GroupObject, type SubspaceObject } from '../../types/subspace';
import { Icon, type IconName } from '../../ui/icons';
import { usePresence } from '../../ui/motion/usePresence';
import { Marked } from './ObjectTree';

const kindIcon = (o: SubspaceObject): IconName => (o.kind === 'wall' ? 'kindWall' : o.kind === 'npc' ? 'kindNpc' : o.kind === 'group' ? 'folder' : 'kindSpatial');

/** «Столики › Столик у окна»: the groups an object is in, the outermost first. */
export function groupPath(o: SubspaceObject, objects: readonly SubspaceObject[]): string {
  return [...ancestors(o, byId(objects))]
    .reverse()
    .map((g) => g.name)
    .join(' › ');
}

/**
 * Picking one object of the room from a list (a rule's «Кому», a copy's template, an NPC's seat): a
 * button showing what is picked and the groups it is in; it opens the room's objects as the stacks of
 * «Объекты», with a search on top (name and tags). `groups`: a group can be picked too (a step then
 * acts on it whole). `allow` leaves objects out (a copy is never a template).
 */
export function ObjectPicker(props: {
  objects: readonly SubspaceObject[];
  value: string | null;
  onChange(id: string): void;
  label?: string;
  /** The rule's own object: shown with «(этот объект)». */
  self?: string;
  groups?: boolean;
  allow?(o: SubspaceObject): boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const presence = usePresence(open);
  const box = useRef<HTMLDivElement>(null);
  const { objects } = props;
  const all = useMemo(() => byId(objects), [objects]);
  const current = props.value ? all.get(props.value) : undefined;
  const allow = (o: SubspaceObject) => (isGroup(o) ? !!props.groups || thingsIn(o.id, objects).some((x) => !props.allow || props.allow(x)) : !props.allow || props.allow(o));
  // The stacks open in the picker: down to what is picked when it opens; searching opens what has hits.
  const [stacks, setStacks] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setStacks(new Set(current ? ancestors(current, all).map((g) => g.id) : []));
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const shown = useMemo(() => {
    const found = treeFilter(objects, query, null);
    if (!found) return null;
    // Only what may be picked counts as found (and the groups around it).
    const keep = new Set<string>();
    for (const o of objects) {
      if (!found.has(o.id) || !allow(o)) continue;
      if (isGroup(o) && !props.groups && !nameHits(o, query.trim().toLowerCase())) continue;
      keep.add(o.id);
      for (const g of ancestors(o, all)) keep.add(g.id);
    }
    return keep;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [objects, query, props.groups]);
  const firstHit = shown ? objects.find((o) => shown.has(o.id) && (!isGroup(o) || props.groups) && allow(o) && nameHits(o, query.trim().toLowerCase())) : undefined;

  const pick = (id: string) => {
    setOpen(false);
    setQuery('');
    if (id !== props.value) props.onChange(id);
  };
  const isOpen = (g: GroupObject) => (shown ? childrenOf(g.id, objects).some((c) => shown.has(c.id)) : stacks.has(g.id));
  const flip = (id: string) => {
    const next = new Set(stacks);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setStacks(next);
  };
  const name = (o: SubspaceObject) => (o.id === props.self ? `${o.name} (${t('target_self')})` : o.name);

  const thingRow = (o: SubspaceObject) => (
    <button key={o.id} type="button" className="object-list-item pick-row" aria-pressed={o.id === props.value} onClick={() => pick(o.id)}>
      <span className="object-kind" aria-hidden>
        <Icon name={kindIcon(o)} />
      </span>
      <span className="grow">
        <Marked text={name(o)} query={query} />
      </span>
    </button>
  );
  const groupBlock = (g: GroupObject): ReactNode => {
    const opened = isOpen(g);
    const head = (
      <div className={`pick-group-head ${opened ? '' : 'stack-card'}`} aria-pressed={g.id === props.value}>
        <button type="button" className="tree-chevron" data-open={opened || undefined} disabled={!!shown} aria-expanded={opened} aria-label={opened ? t('treeCollapse') : t('treeExpand')} onClick={() => flip(g.id)}>
          <Icon name="chevron" />
        </button>
        {props.groups ? (
          <button type="button" className="pick-group-name" title={t('pickWholeGroup')} onClick={() => pick(g.id)}>
            <Marked text={name(g)} query={query} />
          </button>
        ) : (
          <button type="button" className="pick-group-name" disabled={!!shown} onClick={() => flip(g.id)}>
            <Marked text={g.name} query={query} />
          </button>
        )}
        <span className="stack-count">{thingsIn(g.id, objects).length}</span>
      </div>
    );
    if (!opened) {
      return (
        <div key={g.id} className="stack" data-picked={g.id === props.value || undefined}>
          <span className="stack-sheet stack-sheet-2" aria-hidden />
          <span className="stack-sheet stack-sheet-1" aria-hidden />
          {head}
        </div>
      );
    }
    return (
      <div key={g.id} className="stack-open" data-picked={g.id === props.value || undefined}>
        {head}
        <div className="stack-inner">{level(g.id)}</div>
      </div>
    );
  };
  const level = (parent: string | null): ReactNode =>
    childrenOf(parent, objects)
      .filter((o) => (shown ? shown.has(o.id) : allow(o)))
      .map((o) => (isGroup(o) ? groupBlock(o) : thingRow(o)));

  const path = current ? groupPath(current, objects) : '';
  return (
    <div className="field action-picker object-picker" ref={box}>
      {props.label ? <span>{props.label}</span> : null}
      <button type="button" className="input action-picker-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="grow pick-value">{current ? name(current) : t('noTargetObject')}</span>
        {path && <span className="tiny muted pick-path">{path}</span>}
        <Icon name="chevron" />
      </button>
      {presence.mounted && (
        <div className={`action-picker-menu card ${presence.className}`}>
          <label className="subs-search tree-search">
            <Icon name="search" size={15} />
            <input
              autoFocus
              value={query}
              placeholder={t('treeSearch')}
              aria-label={t('treeSearch')}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  if (query) setQuery('');
                  else setOpen(false);
                }
                if (e.key === 'Enter' && firstHit) pick(firstHit.id);
              }}
            />
          </label>
          <div className="action-picker-list object-tree">{shown && shown.size === 0 ? <span className="small muted">{t('treeNothing')}</span> : level(null)}</div>
          {props.groups && <span className="tiny muted">{t('pickGroupHint')}</span>}
        </div>
      )}
    </div>
  );
}
