import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { GameSession } from '../../game/GameSession';
import type { EditorUiState } from '../../game/GameStores';
import { useI18n } from '../../i18n';
import { ruPlural } from '../../i18n/matia';
import { clampShift, duplicateGroup, groupAnchor, groupOf, grouped, groupsOf, nextGroupName, shiftMembers, ungrouped, type GroupInfo } from '../../model/groups';
import { LIMITS } from '../../model/schemas';
import type { SubspaceObject } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import { Button, NumberField, Section, TextField, Toggle } from '../../ui/primitives/controls';
import { debounce } from '../../utils/timing';
import { useCoordMarkers } from './useCoordMarkers';
import { askDelete } from './DeleteConfirm';
import { withLock } from './ObjectTabs';

/** How long to wait for the authority to confirm a regrouping before giving up on selecting the result. */
const CONFIRM_MS = 5000;
/** A group's new name reaches its members this long after the last keystroke (one update per member). */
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
 * The marks to take off when `leaving` objects go out of their groups: theirs, and that of the
 * one member any such group would be left with (a group of one is no group).
 */
function leftovers(objects: readonly SubspaceObject[], leaving: ReadonlySet<string>): SubspaceObject[] {
  const out: SubspaceObject[] = [];
  for (const g of groupsOf(objects).values()) {
    const staying = g.members.filter((o) => !leaving.has(o.id));
    if (staying.length === 1) out.push(ungrouped(staying[0]!));
  }
  return out;
}

/** Groups the picked objects (whole groups among them join too) and opens the new group. */
export function groupObjects(game: GameSession, ids: readonly string[], base: string): void {
  const client = game.session.client;
  const objects = client.state.subspace.objects;
  const members = objects.filter((o) => ids.includes(o.id));
  if (members.length < 2) return;
  const made = grouped(members, nextGroupName(objects, base));
  const groupId = made[0]!.group!.id;
  sendChanged(client, [...leftovers(objects, new Set(ids)), ...made]);
  whenReady(client, () => groupsOf(client.state.subspace.objects).get(groupId)?.members.length === made.length, () => game.selectGroup(groupId));
}

/** Takes a group apart; its former members stay picked together. */
export function ungroupObjects(game: GameSession, group: GroupInfo): void {
  const client = game.session.client;
  const ids = group.members.map((o) => o.id);
  sendChanged(client, group.members.map(ungrouped));
  whenReady(client, () => ids.every((id) => client.state.getObject(id)?.group?.id !== group.id), () => game.pickMany(ids));
}

/** Takes one object out of its group; the object stays open. */
export function leaveGroup(game: GameSession, obj: SubspaceObject): void {
  const client = game.session.client;
  sendChanged(client, [ungrouped(obj), ...leftovers(client.state.subspace.objects, new Set([obj.id]))]);
}

/** Deletes the objects (as one step back), asking first unless the player turned that off; `what` names them in the question. */
function deleteAll(game: GameSession, ids: readonly string[], what: string): void {
  askDelete(what, ids.length > 1, () => {
    const client = game.session.client;
    client.history.together(() => {
      for (const id of ids) client.deleteObject(id);
    });
    game.select(null);
  });
}

function duplicateAll(game: GameSession, group: GroupInfo): void {
  const client = game.session.client;
  const copies = duplicateGroup(group.members, client.state.subspace.room);
  client.history.together(() => {
    for (const c of copies) client.createObject(c);
  });
  const groupId = copies[0]?.group?.id;
  if (groupId) whenReady(client, () => groupsOf(client.state.subspace.objects).get(groupId)?.members.length === copies.length, () => game.selectGroup(groupId));
}

/** Ctrl/⌘ (or Shift) + click in the list adds to what is picked; a plain click picks as in the room. */
export function pickFromList(game: GameSession, id: string, e: MouseEvent): void {
  if (e.ctrlKey || e.metaKey || e.shiftKey || game.stores.editor.get().multiMode) game.togglePicked(id);
  else game.select(id);
}

/** Whether a row of the object list shows as picked: alone, as a group's member, or among several. */
export function isPicked(editor: EditorUiState, o: SubspaceObject): boolean {
  if (o.id === editor.selectedId) return true;
  if (editor.multi?.includes(o.id)) return true;
  return !!editor.groupId && o.group?.id === editor.groupId;
}

function countObjects(t: ReturnType<typeof useI18n>['t'], lang: string, n: number): string {
  return lang === 'ru' ? `${n} ${ruPlural(n, [t('objectWord1'), t('objectWord2'), t('objectWord5')])}` : `${n} ${n === 1 ? t('objectWord1') : t('objectWord2')}`;
}

/** The room's groups, above the object list: a click opens one (Ctrl+click adds it to what is picked). */
export function GroupRows(props: { game: GameSession; objects: readonly SubspaceObject[] }) {
  const { t, lang } = useI18n();
  const editor = useStore(props.game.stores.editor);
  const groups = useMemo(() => [...groupsOf(props.objects).values()], [props.objects]);
  if (!groups.length) return null;
  return (
    <div className="stack-sm">
      <span className="tiny muted">{t('groupsList')}</span>
      {groups.map((g) => (
        <button
          key={g.id}
          type="button"
          className="object-list-item object-group-row"
          aria-pressed={editor.groupId === g.id}
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || editor.multiMode) props.game.togglePicked(g.members[0]!.id);
            else props.game.selectGroup(g.id);
          }}
        >
          <span className="group-mark" aria-hidden />
          <span className="grow">{g.name}</span>
          <span className="tiny muted">{countObjects(t, lang, g.members.length)}</span>
        </button>
      ))}
    </div>
  );
}

/** Group, delete or let go of several objects picked together. */
export function MultiPanel(props: { game: GameSession; ids: readonly string[] }) {
  const { t, lang } = useI18n();
  const { game, ids } = props;
  return (
    <div className="stack-sm float-in">
      <hr className="divider" />
      <strong className="small">{t('pickedCount', { n: countObjects(t, lang, ids.length) })}</strong>
      {ids.length > 1 && <span className="tiny muted">{t('groupWhy')}</span>}
      <div className="row-wrap">
        {ids.length > 1 && (
          <Button size="sm" variant="primary" title="Ctrl+G" onClick={() => groupObjects(game, ids, t('groupBaseName'))}>
            {t('groupMake')}
          </Button>
        )}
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

/** Above an object's form when it is in a group: back to the group, or out of it. */
export function MemberNote(props: { game: GameSession; obj: SubspaceObject; objects: readonly SubspaceObject[] }) {
  const { t } = useI18n();
  const group = groupOf(props.objects, props.obj);
  if (!group) return null;
  return (
    <div className="group-note stack-sm">
      <span className="small">{t('inGroup', { name: group.name })}</span>
      <div className="row-wrap">
        <Button size="sm" onClick={() => props.game.selectGroup(group.id)}>
          {t('groupOpen')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => leaveGroup(props.game, props.obj)}>
          {t('groupLeave')}
        </Button>
      </div>
    </div>
  );
}

/** A group's form: its name, where it stands, whether it shows — and its members, each openable alone. */
export function GroupForm(props: { game: GameSession; group: GroupInfo }) {
  const { t, lang } = useI18n();
  const { game, group } = props;
  const client = game.session.client;
  const editor = useStore(game.stores.editor);
  const room = client.state.subspace.room;
  const at = groupAnchor(group.members, room);
  const W = LIMITS.worldCoord;
  const placingHere = editor.placing && editor.pickId === 'group';
  const [name, setName] = useState(group.name);
  const typing = useRef(false);

  // Where the group stands (the spot its X/Y/Z show): a ring on the floor, or a dot in the air.
  useCoordMarkers(game, [
    at.y > 0.05 ? { kind: 'space', x: at.x, y: at.y, z: at.z, label: group.name, tone: 'object' } : { kind: 'floor', x: at.x, z: at.z, label: group.name, tone: 'object' },
  ]);

  // Someone else renamed it (or undo did): show that unless the field is being typed into.
  useEffect(() => {
    if (!typing.current) setName(group.name);
  }, [group.name]);

  const rename = useMemo(
    () =>
      debounce((id: string, next: string) => {
        typing.current = false;
        const members = groupsOf(client.state.subspace.objects).get(id)?.members ?? [];
        sendChanged(client, members.map((o) => ({ ...o, group: { id, name: next } })));
      }, RENAME_DEBOUNCE_MS),
    [client],
  );
  useEffect(() => () => rename.flush(), [rename]);

  /** Moves every member by the same amount; the room's latest objects, not the ones this render saw. */
  const shift = (d: { x: number; y: number; z: number }) => {
    const members = groupsOf(client.state.subspace.objects).get(group.id)?.members;
    if (members) sendChanged(client, shiftMembers(members, d, client.state.subspace.room));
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
        const members = groupsOf(client.state.subspace.objects).get(group.id)?.members;
        if (!members) return;
        const now = groupAnchor(members, client.state.subspace.room);
        shift({ x: p.x - now.x, y: 0, z: p.z - now.z });
      },
      { id: 'group', accept: (p) => p.kind === 'floor', what: 'floor' },
    );

  // Stuck against a wall: tell why the numbers don't go further.
  const blocked = (axis: 'x' | 'y' | 'z', dir: 1 | -1) => Math.abs(clampShift(group.members, { x: 0, y: 0, z: 0, [axis]: dir * 0.01 }, room)[axis]) < 1e-6;
  const allVisible = group.members.every((o) => o.visible);
  const allLocked = group.members.every((o) => o.locked);

  return (
    <div className="stack-sm float-in" key={group.id}>
      <hr className="divider" />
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
        <fieldset className="locked-fields stack-sm" disabled={allLocked}>
          <Button size="sm" variant={placingHere ? 'accent' : 'default'} onClick={() => (placingHere ? game.setPlacing(null) : place())}>
            {placingHere ? t('placeHint') : t('placeByClick')}
          </Button>
          <div className="grid-3">
            <NumberField label="X" value={at.x} min={-W} max={W} step={0.05} onChange={(v) => moveAxis('x', v)} />
            <NumberField label="Y" value={at.y} min={-W} max={W} step={0.05} onChange={(v) => moveAxis('y', v)} />
            <NumberField label="Z" value={at.z} min={-W} max={W} step={0.05} onChange={(v) => moveAxis('z', v)} />
          </div>
          <span className="tiny muted">{(['x', 'y', 'z'] as const).some((a) => blocked(a, 1) || blocked(a, -1)) ? t('groupMoveEdge') : t('groupMoveHint')}</span>
        </fieldset>
      </Section>
      <Section title={t('section_behavior')}>
        <Toggle label={t('visible')} checked={allVisible} onChange={(visible) => sendChanged(client, group.members.map((o) => ({ ...o, visible })))} />
        <Toggle label={t('locked')} help="locked" checked={allLocked} onChange={(on) => sendChanged(client, group.members.map((o) => withLock(o, on)))} />
      </Section>
      <Section title={t('groupMembers')} right={<span className="tiny muted">{countObjects(t, lang, group.members.length)}</span>} defaultOpen>
        {group.members.map((o) => (
          <button key={o.id} type="button" className="object-list-item" onClick={() => game.select(o.id)}>
            <span className="dot" style={{ background: o.visible ? 'var(--accent)' : 'var(--line-strong)' }} />
            <span className="grow">{o.name}</span>
            <span className="tiny muted">{t(`kind_${o.kind}`)}</span>
          </button>
        ))}
      </Section>
      <div className="row-wrap">
        <Button size="sm" title="Ctrl+Shift+G" onClick={() => ungroupObjects(game, group)}>
          {t('groupUnmake')}
        </Button>
        <Button size="sm" title="Ctrl+D" onClick={() => duplicateAll(game, group)}>
          {t('duplicate')}
        </Button>
        <Button size="sm" variant="ghost" className="btn-quiet-danger" title="Delete" onClick={() => deleteAll(game, group.members.map((o) => o.id), `«${group.name}»`)}>
          {t('groupDelete')}
        </Button>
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
      const group = editor.groupId ? (groupsOf(objects).get(editor.groupId) ?? null) : null;
      const multi = editor.multi ?? [];
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === 'KeyG') {
        e.preventDefault();
        if (e.repeat) return;
        if (e.shiftKey) {
          const own = group ?? (editor.selectedId ? groupOf(objects, objects.find((o) => o.id === editor.selectedId)!) : null);
          if (own) ungroupObjects(game, own);
        } else if (multi.length > 1) groupObjects(game, multi, base.current);
        return;
      }
      if (!group && !multi.length) return;
      const ids = group ? group.members.map((o) => o.id) : multi;
      if (mod && e.code === 'KeyD' && group) {
        e.preventDefault();
        if (!e.repeat) duplicateAll(game, group);
      } else if (!mod && (e.code === 'Delete' || e.code === 'Backspace')) {
        e.preventDefault();
        // Locked objects stay: they go only by a «Удалить» button.
        const loose = ids.filter((id) => !objects.find((o) => o.id === id)?.locked);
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
