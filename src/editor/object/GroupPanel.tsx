import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { GameSession } from '../../game/GameSession';
import type { EditorUiState } from '../../game/GameStores';
import { useI18n, type MessageKey } from '../../i18n';
import { ruPlural } from '../../i18n/matia';
import { clampShift, duplicateGroup, groupMiddle, leaveGroupOf, makeGroup, moveGroupPoint, scaleGroup, shiftGroup, turnGroup, ungroupMembers } from '../../model/groups';
import { ancestors, byId, childrenOf, depthOf, descendants, lockedIn, nextGroupName, parentOf, thingsIn } from '../../model/tree';
import { phoneLand } from '../../game/input/touch';
import { LIMITS } from '../../model/schemas';
import { isGroup, type GroupObject, type SubspaceObject } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import { Button, NumberField, Section, Segmented, Slider, TextField, Toggle } from '../../ui/primitives/controls';
import { Icon } from '../../ui/icons';
import { debounce } from '../../utils/timing';
import { useCoordMarkers } from './useCoordMarkers';
import { askDelete } from './DeleteConfirm';
import { TagsField, withLock } from './ObjectTabs';
import { VariablesSection } from './VariablesSection';
import { RuleSummary } from './RuleBuilder';
import { openLogic } from './LogicWindow';
import { GroupField } from './ObjectTree';

/** How long to wait for the authority to confirm a regrouping before giving up on selecting the result. */
const CONFIRM_MS = 5000;
/** A group's new name reaches the room this long after the last keystroke. */
const RENAME_DEBOUNCE_MS = 300;

type Client = GameSession['session']['client'];

/** Runs `then` once the room satisfies `ready` (the authority confirms edits asynchronously). */
function whenReady(client: Client, ready: () => boolean, then: () => void): void {
  if (ready()) return then();
  const off = client.state.events.on('op', () => {
    if (!ready()) return;
    stop();
    then();
  });
  const timer = setTimeout(() => stop(), CONFIRM_MS);
  const stop = () => {
    off();
    clearTimeout(timer);
  };
}

/** Sends the objects that differ from what the room holds now — one step for Ctrl+Z. */
function sendChanged(client: Client, next: readonly SubspaceObject[]): void {
  client.history.together(() => {
    for (const o of next) {
      const now = client.state.getObject(o.id);
      if (now && JSON.stringify(now) !== JSON.stringify(o)) client.updateObject(o);
    }
  });
}

/**
 * Puts the picked objects (and groups) into a new group, made where the first of them stood in the
 * list, and opens it. False when the tree would grow past its depth.
 */
export function groupObjects(game: GameSession, ids: readonly string[], base: string): boolean {
  const client = game.session.client;
  const objects = client.state.subspace.objects;
  const picked = objects.filter((o) => ids.includes(o.id));
  if (!picked.length || objects.filter(isGroup).length >= LIMITS.maxGroups) return false;
  const made = makeGroup(picked, objects, nextGroupName(objects, base), client.state.subspace.room);
  if (!made) return false;
  const at = Math.min(...picked.map((o) => objects.indexOf(o)));
  const id = made.group.id;
  client.history.together(() => {
    client.createObject(made.group);
    for (const o of made.members) client.updateObject(o);
  });
  whenReady(
    client,
    () => made.members.every((m) => client.state.getObject(m.id)?.parent === id),
    () => {
      client.moveObject(id, at);
      game.selectGroup(id);
    },
  );
  return true;
}

/** Takes a group apart: what was in it goes up a level and stays picked together; the group goes. */
export function ungroupObjects(game: GameSession, group: GroupObject): void {
  const client = game.session.client;
  const objects = client.state.subspace.objects;
  const freed = ungroupMembers(group, objects);
  const ids = freed.map((o) => o.id);
  client.history.together(() => {
    for (const o of freed) client.updateObject(o);
    client.deleteObject(group.id);
  });
  whenReady(client, () => !client.state.getObject(group.id), () => game.pickMany(ids));
}

/** Takes one object out of its group (one level up); the object stays open. */
export function leaveGroup(game: GameSession, obj: SubspaceObject): void {
  const client = game.session.client;
  sendChanged(client, [leaveGroupOf(obj, client.state.subspace.objects)]);
}

/** These objects and, for a group, everything in it. */
function withInside(objects: readonly SubspaceObject[], ids: readonly string[]): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    out.add(id);
    const o = objects.find((x) => x.id === id);
    if (o && isGroup(o)) for (const d of descendants(o.id, objects)) out.add(d.id);
  }
  return [...out];
}

/** Deletes the objects (a group with all it holds) as one step back, asking first unless the player turned that off; `what` names them in the question. */
function deleteAll(game: GameSession, ids: readonly string[], what: string): void {
  askDelete(what, ids.length > 1, () => {
    const client = game.session.client;
    const objects = client.state.subspace.objects;
    const map = byId(objects);
    const depth = (id: string) => {
      const o = map.get(id);
      return o ? depthOf(o, map) : 0;
    };
    // The innermost first: nothing is ever left naming a group already gone (and undo makes the groups first).
    const all = withInside(objects, ids).sort((a, b) => depth(b) - depth(a));
    client.history.together(() => {
      for (const id of all) client.deleteObject(id);
    });
    game.select(null);
  });
}

function duplicateAll(game: GameSession, group: GroupObject): void {
  const client = game.session.client;
  const objects = client.state.subspace.objects;
  const copies = duplicateGroup(group, objects, client.state.subspace.room);
  // A group is made before what goes into it.
  const all = byId(copies);
  const ordered = [...copies].sort((a, b) => depthOf(a, all) - depthOf(b, all));
  client.history.together(() => {
    for (const c of ordered) client.createObject(c);
  });
  const id = copies[0]!.id;
  whenReady(client, () => copies.every((c) => !!client.state.getObject(c.id)), () => game.selectGroup(id));
}

/** Ctrl/⌘ (or Shift) + click in the list adds to what is picked; a plain click picks as in the room. */
export function pickFromList(game: GameSession, id: string, e: MouseEvent): void {
  if (e.ctrlKey || e.metaKey || e.shiftKey || game.stores.editor.get().multiMode) game.togglePicked(id);
  else game.select(id);
}

/** Whether a row of the object list shows as picked: alone, inside the open group, or among several. */
export function isPicked(editor: EditorUiState, o: SubspaceObject, objects: readonly SubspaceObject[]): boolean {
  if (o.id === editor.selectedId || o.id === editor.groupId) return true;
  if (editor.multi?.includes(o.id)) return true;
  const open = editor.groupId;
  return !!open && ancestors(o, byId(objects)).some((g) => g.id === open);
}

function countObjects(t: ReturnType<typeof useI18n>['t'], lang: string, n: number): string {
  return lang === 'ru' ? `${n} ${ruPlural(n, [t('objectWord1'), t('objectWord2'), t('objectWord5')])}` : `${n} ${n === 1 ? t('objectWord1') : t('objectWord2')}`;
}

/** Group, delete or let go of several objects picked together. */
export function MultiPanel(props: { game: GameSession; ids: readonly string[] }) {
  const { t, lang } = useI18n();
  const { game, ids } = props;
  const [deep, setDeep] = useState(false);
  return (
    <div className="stack-sm float-in">
      <hr className="divider" />
      <strong className="small">{t('pickedCount', { n: countObjects(t, lang, ids.length) })}</strong>
      <span className="tiny muted">{deep ? t('groupTooDeep') : t('groupWhy')}</span>
      <div className="row-wrap">
        <Button size="sm" variant="primary" title="Ctrl+G" onClick={() => setDeep(!groupObjects(game, ids, t('groupBaseName')))}>
          {t('groupMake')}
        </Button>
        <Button size="sm" onClick={() => game.select(null)}>
          {t('groupDeselect')}
        </Button>
        <Button size="sm" variant="ghost" className="btn-quiet-danger" title="Delete" onClick={() => deleteAll(game, ids, countObjects(t, lang, ids.length))}>
          {t('deletePicked')}
        </Button>
      </div>
    </div>
  );
}

/**
 * Above an object's form: «В группе» (which group it is in, «Без группы» takes it out) and, when it
 * is in one, the way back to that group.
 */
export function MemberNote(props: { game: GameSession; obj: SubspaceObject; objects: readonly SubspaceObject[]; onParent(parent: string | undefined): void }) {
  const { t } = useI18n();
  const group = parentOf(props.obj, byId(props.objects));
  return (
    <div className="row member-note">
      <div className="grow">
        <GroupField game={props.game} obj={props.obj} objects={props.objects} onChange={props.onParent} />
      </div>
      {group && (
        <Button size="sm" title={t('inGroup', { name: group.name })} onClick={() => props.game.selectGroup(group.id)}>
          {t('groupOpen')}
        </Button>
      )}
    </div>
  );
}

/** The tabs of a group's form: the simple editor leaves out «Ещё» (tags and variables), as for an object. */
export type GroupTab = 'place' | 'behavior' | 'more';
export const groupTabs = (full: boolean): GroupTab[] => (full ? ['place', 'behavior', 'more'] : ['place', 'behavior']);
const GROUP_TAB_LABEL: Record<GroupTab, MessageKey> = { place: 'tabPlace', behavior: 'tabBehavior', more: 'tabMore' };

/** How long the turn slider rests before the group turns (one turn per drag, from where it really is). */
const TURN_DEBOUNCE_MS = 200;

/**
 * A group's form, in the panel like an object's: its name and where its point stands, its turn and
 * size (everything in it turns and grows round the point), whether it shows, its rules (the «Логика»
 * window, full editor), its tags and variables — and what is right inside it, each openable alone.
 */
export function GroupView(props: { game: GameSession; group: GroupObject; full: boolean }) {
  const { t, lang } = useI18n();
  const { game, group, full } = props;
  const phone = useStore(phoneLand);
  const client = game.session.client;
  const editor = useStore(game.stores.editor);
  const objects = client.state.subspace.objects;
  const room = client.state.subspace.room;
  const at = group.position;
  const W = LIMITS.worldCoord;
  const placingHere = editor.placing && editor.pickId === 'group';
  const [tab, setTab] = useState<GroupTab>('place');
  const tabs = groupTabs(full);
  const shownTab = tabs.includes(tab) ? tab : 'place';
  const [name, setName] = useState(group.name);
  const typing = useRef(false);
  const things = thingsIn(group.id, objects);
  const inside = childrenOf(group.id, objects);
  const all = byId(objects);

  // The group's point: a ring on the floor, or a dot in the air.
  useCoordMarkers(game, [at.y > 0.05 ? { kind: 'space', x: at.x, y: at.y, z: at.z, label: group.name, tone: 'object' } : { kind: 'floor', x: at.x, z: at.z, label: group.name, tone: 'object' }]);

  // Someone else renamed it (or undo did): show that unless the field is being typed into.
  useEffect(() => {
    if (!typing.current) setName(group.name);
  }, [group.name]);

  const rename = useMemo(
    () =>
      debounce((id: string, next: string) => {
        typing.current = false;
        const now = client.state.getObject(id);
        if (now && isGroup(now)) sendChanged(client, [{ ...now, name: next }]);
      }, RENAME_DEBOUNCE_MS),
    [client],
  );
  useEffect(() => () => rename.flush(), [rename]);

  /** The group as the room holds it now (the form may be a render behind). */
  const latest = (): GroupObject | null => {
    const now = client.state.getObject(group.id);
    return now && isGroup(now) ? now : null;
  };
  /** Changes the group and what is in it as one step of Ctrl+Z. */
  const send = (list: readonly SubspaceObject[]) => sendChanged(client, list);
  const set = (next: SubspaceObject) => send([next]);

  /** Moves the group and all it holds by the same amount. */
  const shift = (d: { x: number; y: number; z: number }) => {
    const now = latest();
    if (now) send(shiftGroup(now, client.state.subspace.objects, d, client.state.subspace.room));
  };
  /** The field shows the spot rounded to millimetres: leaving it untouched must not nudge anything. */
  const moveAxis = (axis: 'x' | 'y' | 'z', v: number) => {
    const d = v - Number(at[axis].toFixed(3));
    if (Math.abs(d) < 0.0005) return;
    shift({ x: 0, y: 0, z: 0, [axis]: d });
  };
  const place = () =>
    game.setPlacing(
      (p) => {
        game.setPlacing(null);
        if (p.kind !== 'floor') return;
        const now = latest();
        if (now) shift({ x: p.x - now.position.x, y: 0, z: p.z - now.position.z });
      },
      { id: 'group', accept: (p) => p.kind === 'floor', what: 'floor' },
    );
  const toMiddle = () => {
    const now = latest();
    if (now) send([moveGroupPoint(now, groupMiddle(now, client.state.subspace.objects, client.state.subspace.room))]);
  };

  // The turn: the slider shows where it is dragged; the group turns once it rests, from where it really stands.
  const [turnDraft, setTurnDraft] = useState<number | null>(null);
  const turnTo = useMemo(
    () =>
      debounce((deg: number) => {
        setTurnDraft(null);
        const now = client.state.getObject(group.id);
        if (!now || !isGroup(now)) return;
        const d = deg - now.rotation;
        if (Math.abs(d) > 0.01) sendChanged(client, turnGroup(now, client.state.subspace.objects, d, client.state.subspace.room));
      }, TURN_DEBOUNCE_MS),
    [client, group.id],
  );
  useEffect(() => () => turnTo.flush(), [turnTo]);
  const resize = (scale: number) => {
    const now = latest();
    if (!now || scale <= 0) return;
    send(scaleGroup(now, client.state.subspace.objects, scale / now.scale, client.state.subspace.room).list);
  };

  // Stuck against a wall: tell why the numbers don't go further.
  const blocked = (axis: 'x' | 'y' | 'z', dir: 1 | -1) => things.length > 0 && Math.abs(clampShift(things, { x: 0, y: 0, z: 0, [axis]: dir * 0.01 }, room)[axis]) < 1e-6;
  const locked = lockedIn(group, all);

  return (
    <div className="stack-sm editor-view" data-editor-view="group" key={group.id}>
      <div className="row editor-view-head">
        <Button variant="ghost" className="btn-icon" onClick={() => game.select(null)} aria-label={t('backToList')} title={t('backToList')}>
          <Icon name="left" />
        </Button>
        <h2 className="h2 editor-view-title" title={group.name}>
          {group.name}
        </h2>
        <span className="object-kind" role="img" title={t('kind_group')} aria-label={t('kind_group')}>
          <Icon name="folder" />
        </span>
        {phone && (
          <span className="editor-view-acts">
            <Button variant="ghost" className="btn-icon" onClick={() => duplicateAll(game, group)} aria-label={t('duplicate')} title={t('duplicate')}>
              <Icon name="copy" />
            </Button>
            <Button variant="ghost" className="btn-icon btn-quiet-danger" onClick={() => deleteAll(game, [group.id], `«${group.name}»`)} aria-label={t('groupDelete')} title={t('groupDelete')}>
              <Icon name="trash" />
            </Button>
          </span>
        )}
      </div>
      <MemberNote
        game={game}
        obj={group}
        objects={objects}
        onParent={(parent) => {
          const next = { ...group };
          if (parent) next.parent = parent;
          else delete next.parent;
          set(next);
        }}
      />
      <div className="editor-tabs-row">
        <Segmented<GroupTab> value={shownTab} onChange={setTab} options={tabs.map((v) => ({ value: v, label: t(GROUP_TAB_LABEL[v]) }))} />
      </div>
      <div className="stack-sm scroll grow-scroll" key={shownTab}>
        {shownTab === 'place' && (
          <>
            <Section title={t('groupSection')} defaultOpen>
              <TextField
                label={t('groupName')}
                value={name}
                maxLength={40}
                onChange={(next) => {
                  typing.current = true;
                  setName(next);
                  rename(group.id, next);
                }}
              />
              <span className="tiny muted">{t('groupHint')}</span>
            </Section>
            <Section title={t('section_position')} defaultOpen>
              <fieldset className="locked-fields stack-sm" disabled={locked}>
                <div className="row-wrap">
                  <Button size="sm" variant={placingHere ? 'accent' : 'default'} onClick={() => (placingHere ? game.setPlacing(null) : place())}>
                    {placingHere ? t('placeHint') : t('placeByClick')}
                  </Button>
                  {things.length > 0 && (
                    <Button size="sm" onClick={toMiddle}>
                      {t('groupToMiddle')}
                    </Button>
                  )}
                </div>
                <div className="grid-3">
                  <NumberField label="X" value={at.x} min={-W} max={W} step={0.05} onChange={(v) => moveAxis('x', v)} />
                  <NumberField label="Y" value={at.y} min={-W} max={W} step={0.05} onChange={(v) => moveAxis('y', v)} />
                  <NumberField label="Z" value={at.z} min={-W} max={W} step={0.05} onChange={(v) => moveAxis('z', v)} />
                </div>
                <span className="tiny muted">{(['x', 'z'] as const).some((a) => blocked(a, 1) || blocked(a, -1)) ? t('groupMoveEdge') : t('groupMoveHint')}</span>
                <Slider
                  label={t('groupTurn')}
                  value={turnDraft ?? Math.round(group.rotation)}
                  min={-180}
                  max={180}
                  step={1}
                  format={(v) => `${v}°`}
                  onChange={(v) => {
                    setTurnDraft(v);
                    turnTo(v);
                  }}
                />
                <NumberField label={t('groupScale')} value={group.scale} min={0.05} max={20} step={0.1} onChange={resize} />
                <span className="tiny muted">{t('groupTurnHint')}</span>
              </fieldset>
            </Section>
            <Section title={t('groupMembers')} right={<span className="tiny muted">{countObjects(t, lang, things.length)}</span>} defaultOpen>
              {inside.map((o) => (
                <button key={o.id} type="button" className="object-list-item" onClick={() => game.select(o.id)}>
                  {isGroup(o) ? <span className="group-mark" aria-hidden /> : <span className="dot" style={{ background: o.visible ? 'var(--accent)' : 'var(--line-strong)' }} />}
                  <span className="grow">{o.name}</span>
                  <span className="tiny muted">{isGroup(o) ? countObjects(t, lang, thingsIn(o.id, objects).length) : t(`kind_${o.kind}`)}</span>
                </button>
              ))}
            </Section>
          </>
        )}
        {shownTab === 'behavior' && (
          <>
            <Section title={t('section_behavior')} defaultOpen>
              <Toggle label={t('visible')} help="visible" checked={group.visible} onChange={(visible) => set({ ...group, visible })} />
              <Toggle label={t('locked')} help="locked" checked={!!group.locked} onChange={(on) => set(withLock(group, on))} />
              {full && <Toggle label={t('enabled')} help="enabled" checked={group.enabled} onChange={(enabled) => set({ ...group, enabled })} />}
              <span className="tiny muted">{t('groupBehaviorHint')}</span>
            </Section>
            {full && (
              <Section title={t('section_interaction')} help="rules" defaultOpen>
                <RuleSummary
                  rules={group.rules}
                  game={game}
                  onOpen={(ruleId) => openLogic(ruleId)}
                />
              </Section>
            )}
          </>
        )}
        {shownTab === 'more' && full && (
          <>
            <TagsField obj={group} set={set} game={game} />
            <VariablesSection obj={group} set={set} game={game} />
          </>
        )}
      </div>
      <div className="row-wrap editor-view-foot group-foot">
        <Button size="sm" title="Ctrl+Shift+G" onClick={() => ungroupObjects(game, group)}>
          {t('groupUnmake')}
        </Button>
        {!phone && (
          <>
            <Button size="sm" title="Ctrl+D" onClick={() => duplicateAll(game, group)}>
              <Icon name="copy" /> {t('duplicate')}
            </Button>
            <span className="grow" />
            <Button size="sm" variant="ghost" className="btn-quiet-danger" title="Delete" onClick={() => deleteAll(game, [group.id], `«${group.name}»`)}>
              <Icon name="trash" /> {t('groupDelete')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Keys for groups: Ctrl+G groups what is picked, Ctrl+Shift+G takes the open group apart; Ctrl+D, Delete and Esc for a group or several objects. */
export function useGroupKeys(game: GameSession, active: boolean): void {
  const { t, lang } = useI18n();
  const base = useRef(t('groupBaseName'));
  base.current = t('groupBaseName');
  const countRef = useRef((n: number) => countObjects(t, lang, n));
  countRef.current = (n: number) => countObjects(t, lang, n);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || typingIn(e.target) || document.querySelector('.dialog-backdrop')) return;
      const editor = game.stores.editor.get();
      const objects = game.session.client.state.subspace.objects;
      const open = editor.groupId ? objects.find((o) => o.id === editor.groupId) : undefined;
      const group = open && isGroup(open) ? open : null;
      const multi = editor.multi ?? [];
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === 'KeyG') {
        e.preventDefault();
        if (e.repeat) return;
        if (e.shiftKey) {
          const one = editor.selectedId ? objects.find((o) => o.id === editor.selectedId) : undefined;
          const own = group ?? (one ? parentOf(one, byId(objects)) : null);
          if (own) ungroupObjects(game, own);
        } else {
          const ids = multi.length ? multi : editor.selectedId ? [editor.selectedId] : group ? [group.id] : [];
          if (ids.length) groupObjects(game, ids, base.current);
        }
        return;
      }
      if (!group && !multi.length) return;
      const ids = group ? [group.id] : multi;
      if (mod && e.code === 'KeyD' && group) {
        e.preventDefault();
        if (!e.repeat) duplicateAll(game, group);
      } else if (!mod && (e.code === 'Delete' || e.code === 'Backspace')) {
        e.preventDefault();
        // Locked objects stay: they go only by a «Удалить» button.
        const all = byId(objects);
        const loose = ids.filter((id) => {
          const o = all.get(id);
          return o && !lockedIn(o, all);
        });
        if (!e.repeat && loose.length) deleteAll(game, loose, group && loose.length === ids.length ? `«${group.name}»` : countRef.current(loose.length));
      } else if (!mod && e.code === 'Escape' && !editor.placing) {
        game.select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, active]);
}

/** Keys that belong to a field being typed into, not to the editor. */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color', 'file'].includes(target.type);
}
