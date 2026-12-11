import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { logicLogOpen } from './LogicLogPanel';
import { varsDialogOpen } from './VarsUI';
import { achievementsDialogOpen } from './AchievementsUI';
import { windowLookDialog } from './WindowLookUI';
import { useApp } from '../../app/App';
import type { CharacterData } from '../../types/character';
import type { GameSession, Placement } from '../../game/GameSession';
import { accentVars, editorColors } from '../../game/editor/editorColors';
import { editorGrid, toggleEditorGrid } from '../../game/editor/editorGrid';
import { isActionKey, keybinds, primaryLabel } from '../../game/input/keybinds';
import { phoneLand, touchUI } from '../../game/input/touch';
import { useI18n, type MessageKey } from '../../i18n';
import { anotherLinked } from '../../model/linked';
import { createBoardObject, createBlinkieObject, createGuestbookObject, createLampObject, createNpcObject, createSpatialObject, createWallObject, createWindowObject, duplicateObject, npcCount } from '../../model/subspace';
import { LIMITS } from '../../model/schemas';
import type { AssetStore } from '../../storage/AssetStore';
import { isGroup, type SubspaceObject, type ThingObject, type WallObject } from '../../types/subspace';
import { ancestors, byId } from '../../model/tree';
import { GroupView, MemberNote, MultiPanel, useGroupKeys } from './GroupPanel';
import { ObjectTree, revealInTree } from './ObjectTree';
import { Icon } from '../../ui/icons';
import { MatiaAvatar } from '../../ui/MatiaAvatar';
import { useStore } from '../../ui/hooks';
import { Button, Segmented } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { debounce } from '../../utils/timing';
import { inspectImage } from '../imageValidation';
import { DeleteConfirm, askDelete } from './DeleteConfirm';
import { EditorColorsMenu } from './EditorColorsMenu';
import { computeAutoRects, isAnimatedGif } from './hitboxCompute';
import { LAMP_SPRITE, lampSprite } from './lampSprite';
import { RoomAmbienceForm, RoomCameraForm } from './RoomAmbienceForm';
import { RoomSurfacesForm } from './RoomSurfacesForm';
import { RoomSizePanel } from './RoomSizePanel';
import { LogicWindow, logicWindowOpen, openLogic } from './LogicWindow';
import { npcLogicTab, NpcLogicWindow } from './npc/NpcLogicWindow';
import { NpcSimpleActivity } from './npc/NpcSheets';
import { RuleBuilder, RuleTools } from './RuleBuilder';
import { RecordBar, recording, startRecording } from './RecordBar';
import { followLinked, linkedWith, sameLinked } from '../../model/linked';
import { collectVars } from '../../model/varUsage';
import { SpawnSection, useSpawn } from './SpawnSection';
import { editorMode, setEditorMode, type EditorMode } from './editorMode';
import { intoRoom, objectTabs, ObjectTabs, type ObjectTab, type ObjectUpdate } from './ObjectTabs';
import { ColliderOverlay } from './ColliderOverlay';
import { ColliderGizmo } from './ColliderGizmo';
import { gizmoTarget } from './colliderTarget';
import { colliderEdit, colliderView, setColliderEdit, setColliderViewAll } from './colliderView';
import { HeightHandle } from './HeightHandle';
import { TransformGizmo } from './TransformGizmo';
import { setTransformMode, setTransformOn, transformTool } from './transformTool';
import type { TransformMode } from '../../model/transform';

/** A new poster on the stretch of wall the spot is on (a room drawn from cells may have several on one side). */
function withPart(o: WallObject, part: number | undefined): WallObject {
  return part ? { ...o, part } : o;
}

export type { ObjectUpdate } from './ObjectTabs';

/** Owner edits are streamed to the authority at most this often while dragging sliders. */
const SEND_DEBOUNCE_MS = 90;
/** Remote echoes of our own edits are ignored for this long so inputs don't jump. */
const LOCAL_EDIT_GRACE_MS = 600;

/** Ctrl+C in the editor: an object to paste, here or in another room (for as long as the tab is open). */
let copied: ThingObject | null = null;

/** Keys that go to a field being typed into (its own Ctrl+Z, Backspace…), not to the editor. */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color', 'file'].includes(target.type);
}

/**
 * A new object made from a dropped picture: a poster when it lands on a wall, a standing object
 * on the floor. Keeps the default height, takes the width from the picture. Returns its id.
 */
export async function createObjectFromImage(game: GameSession, assets: AssetStore, file: File, at: Placement | null): Promise<string | 'unreadable' | 'tooBig'> {
  const info = await inspectImage(file);
  if (!info.ok) return info.reason === 'tooBig' ? 'tooBig' : 'unreadable';
  const meta = await assets.importFile(file, file.name, 'image');
  const animated = await isAnimatedGif(assets, meta.id);
  const p = at ?? game.suggestPlacement('spatial');
  const name = file.name.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 40) || meta.id.slice(0, 8);
  const base: ThingObject = p.kind === 'wall' ? withPart(createWallObject(name, p.wallId, p.x, p.y), p.part) : createSpatialObject(name, p.x, p.z);
  const sprite = { ...base.sprite, assetId: meta.id, frameWidth: info.width, frameHeight: info.height, frameCount: 1 };
  const size = { w: Number(((base.size.h * info.width) / info.height).toFixed(3)), h: base.size.h };
  const rects = await computeAutoRects(assets, sprite);
  const obj = { ...base, sprite, size, animation: animated ? { ...base.animation, playing: true } : base.animation, hitbox: { mode: 'auto', rects } } as ThingObject;
  game.session.client.createObject(obj);
  return obj.id;
}

type NewKind = 'wall' | 'spatial' | 'window' | 'lamp' | 'guestbook' | 'blinkie' | 'npc' | 'board';

/** What «+ Новый объект» offers: the simple editor keeps the kinds that need no variables. */
const NEW_KINDS: Record<EditorMode, NewKind[]> = {
  simple: ['wall', 'spatial', 'window', 'lamp', 'guestbook', 'npc', 'blinkie'],
  full: ['wall', 'spatial', 'window', 'lamp', 'guestbook', 'npc', 'board', 'blinkie'],
};

const KIND_TEXT: Record<NewKind, [MessageKey, MessageKey]> = {
  wall: ['kind_wall', 'kind_wallHint'],
  spatial: ['kind_spatial', 'kind_spatialHint'],
  window: ['windowObject', 'windowObjectHint'],
  lamp: ['lampObject', 'lampObjectHint'],
  guestbook: ['guestbookObject', 'guestbookObjectHint'],
  blinkie: ['blinkieObject', 'blinkieObjectHint'],
  npc: ['npcObject', 'npcObjectHint'],
  board: ['boardObject', 'boardObjectHint'],
};

const kindIcon = (kind: SubspaceObject['kind']) => (kind === 'wall' ? 'kindWall' : kind === 'npc' ? 'kindNpc' : kind === 'group' ? 'folder' : 'kindSpatial');

const TAB_LABEL: Record<ObjectTab, MessageKey> = { look: 'tabLook', place: 'tabPlace', behavior: 'tabBehavior', more: 'tabMore', npc: 'tabNpc' };

/** «Комната»'s own tabs: how it looks (spawn, surfaces), its atmosphere, its size and floor plan. */
type RoomTab = 'look' | 'air' | 'camera' | 'size';
/** The one last open, kept while the page lives (the editor opens again where it was left). */
let lastRoomTab: RoomTab = 'look';

/**
 * Object editor mode: the camera has pulled back, Матия stays in the world. One panel on the
 * right with three views: the room's objects (or the room itself), a new object's kind, and the
 * picked object's card in tabs. «Простой | Полный» decides how much of it shows.
 */
export function ObjectEditorPanel(props: { game: GameSession; assets: AssetStore; startWith: 'choose' | 'list'; onDone(): void }) {
  const { t, lang } = useI18n();
  const touch = useStore(touchUI);
  const phone = useStore(phoneLand);
  const [folded, setFolded] = useState(false);
  const { game } = props;
  const grid = useStore(editorGrid);
  const binds = useStore(keybinds);
  const gridKey = touch ? null : primaryLabel('editorGrid', lang, binds);
  const client = game.session.client;
  const editor = useStore(game.stores.editor);
  const cameraLocked = useStore(game.stores.cameraLocked);
  const accent = useStore(editorColors).accent;
  const mode = useStore(editorMode);
  const full = mode === 'full';
  const transform = useStore(transformTool);
  const colliders = useStore(colliderView);
  const colliderPick = useStore(colliderEdit);
  const [colorsOpen, setColorsOpen] = useState(false);
  const logOpen = useStore(logicLogOpen);
  const logicOpen = useStore(logicWindowOpen);
  const rec = useStore(recording);
  const [choosing, setChoosing] = useState(props.startWith === 'choose');
  const [npcPicking, setNpcPicking] = useState(false);
  const matias = useStore(useApp().matias);
  const [tab, setTab] = useState<'objects' | 'room'>('objects');
  const [roomTab, setRoomTab] = useState<RoomTab>(lastRoomTab);
  const [objTab, setObjTab] = useState<ObjectTab>('look');
  const [draft, setDraft] = useState<ThingObject | null>(null);
  const [objects, setObjects] = useState(() => client.state.subspace.objects);
  const depth = useStore(client.history.depth);
  const spawn = useSpawn(game);
  const openFound = editor.groupId ? objects.find((o) => o.id === editor.groupId) : undefined;
  const openGroup = openFound && isGroup(openFound) ? openFound : null;
  const multi = editor.multi ?? [];
  useGroupKeys(game, !choosing && tab === 'objects');
  const lastLocalEdit = useRef(0);
  const tabs = objectTabs(mode, draft?.kind);
  const shownTab = tabs.includes(objTab) ? objTab : tabs[0]!;
  // An edit to a linked object goes to its copies too, as one step of Ctrl+Z.
  const push = useMemo(
    () => (o: SubspaceObject) => {
      const copies =
        o.kind === 'group'
          ? []
          : linkedWith(client.state.subspace.objects, o)
              .filter((c) => !c.temp && !sameLinked(c, o))
              .map((c) => followLinked(c, o))
              .filter((c): c is ThingObject => c !== null);
      if (!copies.length) return client.updateObject(o);
      client.history.together(() => {
        client.updateObject(o);
        for (const c of copies) client.updateObject(c);
      });
    },
    [client],
  );
  const send = useMemo(() => debounce(push, SEND_DEBOUNCE_MS), [push]);
  /** The eye and the lock in the list: sent at once, after any slider edit still in flight. */
  const toggleInList = (o: SubspaceObject) => {
    send.flush();
    push(o);
  };

  useEffect(() => {
    const sync = () => setObjects(client.state.subspace.objects);
    const a = client.state.events.on('op', sync);
    const b = client.state.events.on('reset', sync);
    // Before an undo: send the slider still in flight, then show whatever the object becomes.
    const c = client.history.events.on('flush', () => {
      send.flush();
      lastLocalEdit.current = 0;
    });
    return () => {
      a();
      b();
      c();
      send.flush();
    };
  }, [client, send]);

  // Whatever is picked, the list's stacks open down to it (even while its form hides the list).
  useEffect(() => {
    const id = editor.selectedId ?? editor.groupId;
    if (id) revealInTree(client.state.subspace.id, client.state.subspace.objects, id);
  }, [editor.selectedId, editor.groupId, client]);

  // Picking an object in the world brings its card back from the room tab or the kind list.
  useEffect(() => {
    if (!editor.selectedId) return;
    setTab('objects');
    setChoosing(false);
  }, [editor.selectedId]);

  // Selection (from a click in the world or the list) loads the object into the form.
  useEffect(() => {
    const id = editor.selectedId;
    if (!id) return setDraft(null);
    const current = client.state.getObject(id);
    if (!current || current.kind === 'group') return setDraft(null);
    if (draft?.id === id && Date.now() - lastLocalEdit.current < LOCAL_EDIT_GRACE_MS) return;
    setDraft(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.selectedId, objects, client]);

  const draftRef = useRef<ThingObject | null>(null);
  draftRef.current = draft;
  const set = (o: ThingObject) => {
    lastLocalEdit.current = Date.now();
    draftRef.current = o;
    setDraft(o);
    send(o);
  };

  const update: ObjectUpdate = (id, fn) => {
    const current = draftRef.current?.id === id ? draftRef.current : null;
    if (current) return set(fn(current));
    // The form moved on to another object meanwhile: still finish this one's change.
    const stored = client.state.getObject(id);
    if (stored && stored.kind !== 'group') client.updateObject(fn(stored));
  };

  /** A leaderboard, ranking by the first player variable the room uses (picked again in its form). */
  const createBoard = () => {
    const p = game.suggestPlacement('spatial');
    const at = p.kind === 'floor' ? p : { x: 0, z: 0 };
    const first = [...collectVars(client.state.subspace).values()].find((u) => u.scope === 'player');
    const obj = createBoardObject(t('boardObject'), at.x, at.z, first?.name ?? '');
    client.createObject(obj);
    setChoosing(false);
    selectWhenMade(obj.id);
  };

  const create = async (kind: 'wall' | 'spatial' | 'guestbook' | 'blinkie' | 'window' | 'lamp') => {
    const p = game.suggestPlacement(kind === 'wall' || kind === 'window' ? 'wall' : 'spatial');
    // The lamp comes with a picture of its own, drawn here and stored like any upload.
    const lamp = kind === 'lamp' && p.kind === 'floor' ? await lampSprite(props.assets).catch(() => null) : null;
    const obj =
      kind === 'lamp' && p.kind === 'floor'
        ? createLampObject(t('lampObject'), p.x, p.z, { assetId: lamp, ...LAMP_SPRITE })
        : p.kind === 'wall'
        ? kind === 'window'
          ? withPart(createWindowObject(t('windowObject'), p.wallId, p.x, p.y), p.part)
          : withPart(createWallObject(t('newPoster'), p.wallId, p.x, p.y), p.part)
        : kind === 'guestbook'
          ? createGuestbookObject(t('guestbookObject'), p.x, p.z)
          : kind === 'blinkie'
            ? createBlinkieObject(t('blinkieObject'), p.x, p.z)
            : createSpatialObject(t('newObject'), p.x, p.z);
    client.createObject(obj);
    setChoosing(false);
    selectWhenMade(obj.id);
  };

  /** An NPC: one of your Матии living in the room, walking its gait. */
  const npcsFull = npcCount(objects) >= LIMITS.maxNpcs;
  const createNpc = (m: CharacterData) => {
    if (npcsFull) return;
    const p = game.suggestPlacement('spatial');
    const at = p.kind === 'floor' ? p : { x: 0, z: 0 };
    const obj = createNpcObject(m, at.x, at.z);
    client.createObject(obj);
    setChoosing(false);
    setNpcPicking(false);
    selectWhenMade(obj.id);
  };

  const pickKind = (kind: NewKind) => {
    if (kind === 'npc') return setNpcPicking(!npcPicking);
    if (kind === 'board') return createBoard();
    void create(kind);
  };

  /** The authority confirms asynchronously; select as soon as the object exists. */
  const selectWhenMade = (id: string) => {
    const off = client.state.events.on('op', ({ op }) => {
      if (op.op === 'objectCreate' && op.object.id === id) {
        off();
        game.select(id);
      }
    });
  };

  const duplicate = (o: ThingObject) => {
    // A template (linked) object goes on as «Поставить ещё»: one more linked copy.
    const copy = o.link && !o.temp ? anotherLinked(o) : duplicateObject(o);
    client.createObject(copy);
    selectWhenMade(copy.id);
  };

  const remove = (o: SubspaceObject) =>
    askDelete(`«${o.name}»`, false, () => {
      client.deleteObject(o.id);
      game.select(null);
    });

  const replay = (redo: boolean) => {
    const done = redo ? client.history.redo() : client.history.undo();
    if (!done) return;
    setChoosing(false);
    if (!done.objectId) setTab('room');
    else if (done.exists) {
      // A step over several objects (a turn of a group, a resize of a picked set) leaves them picked as they were.
      const e = game.stores.editor.get();
      const touched = client.state.getObject(done.objectId);
      const inOpen = !!e.groupId && !!touched && (touched.id === e.groupId || ancestors(touched, byId(client.state.subspace.objects)).some((g) => g.id === e.groupId));
      const stays = e.multi?.includes(done.objectId) || inOpen;
      if (!stays) game.select(done.objectId);
    }
    else if (game.stores.editor.get().selectedId === done.objectId) game.select(null);
  };

  // The editor's keys: Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z), Ctrl+C / Ctrl+V, Ctrl+D, Delete, Esc.
  const keyState = useRef({ choosing, tab });
  keyState.current = { choosing, tab };
  const keyActions = useRef({ duplicate, remove, replay, selectWhenMade });
  keyActions.current = { duplicate, remove, replay, selectWhenMade };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The grid's key (H) is a game key too, so the game's keyboard has already prevented its default.
      if (isActionKey(e, 'editorGrid') && !typingIn(e.target) && !document.querySelector('.dialog-backdrop')) {
        if (!e.repeat) toggleEditorGrid();
        return;
      }
      if (e.defaultPrevented || e.altKey || typingIn(e.target) || document.querySelector('.dialog-backdrop')) return;
      const mod = e.ctrlKey || e.metaKey;
      const act = keyActions.current;
      const { choosing, tab } = keyState.current;
      const selected = !choosing && tab === 'objects' ? draftRef.current : null;
      const code = e.code;
      if (mod && (code === 'KeyZ' || code === 'KeyY')) {
        e.preventDefault();
        act.replay(code === 'KeyY' || e.shiftKey);
      } else if (mod && code === 'KeyD' && selected) {
        e.preventDefault();
        if (!e.repeat) act.duplicate(selected);
      } else if (mod && code === 'KeyC' && selected && !window.getSelection()?.toString()) {
        e.preventDefault();
        copied = structuredClone(selected);
      } else if (mod && code === 'KeyV' && copied) {
        e.preventDefault();
        if (e.repeat) return;
        // A template still in this room is pasted as «Поставить ещё», a linked copy.
        const src = copied;
        const stillHere = !!src.link && !src.temp && client.state.subspace.objects.some((o) => o.kind !== 'group' && o.link === src.link);
        const next = stillHere ? anotherLinked(src) : duplicateObject(src);
        const pasted = next.unbounded ? next : intoRoom(next, client.state.subspace.room);
        // Pasting again puts the next copy a step further, not on top of this one.
        copied = pasted;
        client.createObject(pasted);
        setChoosing(false);
        setTab('objects');
        act.selectWhenMade(pasted.id);
      } else if (!mod && (code === 'Delete' || code === 'Backspace') && selected) {
        e.preventDefault();
        // A locked object goes only by its «Удалить» button, never by a stray key.
        if (!e.repeat && !selected.locked) act.remove(selected);
      } else if (!mod && code === 'Escape' && game.stores.editor.get().selectedId) {
        game.select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [client, game]);

  // The simple editor has no logic window, log or variables: switching to it closes them.
  const switchMode = (next: EditorMode) => {
    setEditorMode(next);
    if (next === 'simple') {
      logicWindowOpen.set(false);
      logicLogOpen.set(false);
    }
  };

  const showLogic = full && logicOpen && !!draft && !choosing && tab === 'objects' && !rec;
  const view = choosing ? 'add' : tab === 'room' ? 'room' : draft ? 'object' : openGroup && !multi.length ? 'group' : 'list';
  // A group's rules open in the same «Логика» window as an object's.
  const showGroupLogic = full && logicOpen && view === 'group' && !!openGroup && !rec;

  // A phone on its side: the head and the tools float over the scene, the panel folds into a rail (and stays
  // one while the logic window needs the room).
  const rail = phone && ((folded && !colorsOpen) || showLogic || showGroupLogic);
  const openPanel = (then?: () => void) => {
    setFolded(false);
    logicWindowOpen.set(false);
    then?.();
  };
  const showTab = (next: 'objects' | 'room') => {
    setChoosing(false);
    game.select(null);
    setTab(next);
  };
  const modeSwitch = (
    <span className="editor-mode">
      <Segmented<EditorMode>
        value={mode}
        onChange={switchMode}
        options={[
          { value: 'simple', label: t('editorModeSimple') },
          { value: 'full', label: t('editorModeFull') },
        ]}
      />
    </span>
  );
  const tools = (
    <div className="row editor-tools">
      <Button variant="ghost" className="btn-icon" disabled={!depth.undo} onClick={() => replay(false)} aria-label={t('editorUndo')} title={t('editorUndo')}>
        <Icon name="undo" />
      </Button>
      <Button variant="ghost" className="btn-icon" disabled={!depth.redo} onClick={() => replay(true)} aria-label={t('editorRedo')} title={t('editorRedo')}>
        <Icon name="redo" />
      </Button>
      <span className="editor-tools-gap" aria-hidden />
      <Button
        variant={grid.shown ? 'accent' : 'ghost'}
        className="btn-icon"
        aria-pressed={grid.shown}
        onClick={toggleEditorGrid}
        aria-label={t('editorGrid')}
        title={gridKey ? `${t('editorGrid')} (${gridKey})` : t('editorGrid')}
      >
        <Icon name="grid" />
      </Button>
      <Button
        variant={colorsOpen ? 'accent' : 'ghost'}
        className="btn-icon"
        data-editor-colors-toggle
        aria-pressed={colorsOpen}
        onClick={() => setColorsOpen(!colorsOpen)}
        aria-label={t('editorColors')}
        title={t('editorColors')}
      >
        <Icon name="palette" />
      </Button>
      <Button
        variant={cameraLocked ? 'accent' : 'ghost'}
        className="btn-icon"
        aria-pressed={cameraLocked}
        onClick={() => game.setCameraLocked(!cameraLocked)}
        aria-label={cameraLocked ? t('cameraUnlock') : t('cameraLock')}
        title={`${cameraLocked ? t('cameraLocked') : t('cameraFreeze')}. ${cameraLocked ? t('cameraLockedHint') : t(touch ? 'cameraPanHintTouch' : 'cameraPanHint')}`}
      >
        <Icon name="pin" />
      </Button>
      <Button
        variant={colliders.all ? 'accent' : 'ghost'}
        className="btn-icon"
        aria-pressed={colliders.all}
        onClick={() => setColliderViewAll(!colliders.all)}
        aria-label={t('colliderView')}
        title={t('colliderViewHint')}
      >
        <Icon name="collider" />
      </Button>
      {/* A mouse tool: a phone has no handles to aim at so finely, nor G, R, T. */}
      {!touch && (
        <Button
          variant={transform.on ? 'accent' : 'ghost'}
          className="btn-icon"
          aria-pressed={transform.on}
          onClick={() => {
            setColliderEdit(false);
            setTransformOn(!transform.on);
          }}
          aria-label={t('transformTool')}
          title={`${t('transformTool')} (G, R, T)`}
        >
          <Icon name="transform" />
        </Button>
      )}
      {full && (
        <>
          <Button variant={logOpen ? 'accent' : 'ghost'} className="btn-icon" aria-pressed={logOpen} onClick={() => logicLogOpen.set(!logOpen)} aria-label={t('logTitle')} title={t('logTitle')}>
            <Icon name="list" />
          </Button>
          <Button variant="ghost" className="btn-icon" onClick={() => varsDialogOpen.set(true)} aria-label={t('varsWindow')} title={t('varsWindow')}>
            <span className="var-icon" aria-hidden>
              {'{x}'}
            </span>
          </Button>
          <Button variant="ghost" className="btn-icon" onClick={() => achievementsDialogOpen.set(true)} aria-label={t('achWindow')} title={t('achWindow')}>
            <Icon name="crown" />
          </Button>
          <Button variant="ghost" className="btn-icon" onClick={() => windowLookDialog.set({ kind: 'room' })} aria-label={t('wlWindow')} title={t('wlWindow')}>
            <Icon name="chat" />
          </Button>
        </>
      )}
      <InfoTip id="editorTools" />
      <span className="grow" />
      {/* In the full editor the tools fill the line: the guest button keeps only its sign. */}
      <Button
        size="sm"
        className={full || phone ? 'btn-icon' : undefined}
        aria-label={t('playAsGuest')}
        title={t('playAsGuest')}
        onClick={() => {
          client.setAsGuest(true);
          props.onDone();
        }}
      >
        <Icon name="play" />
        {!full && !phone && ` ${t('playAsGuest')}`}
      </Button>
    </div>
  );

  return (
    <>
    {showLogic && draft?.kind === 'npc' && (
      <NpcLogicWindow
        obj={draft}
        game={game}
        assets={props.assets}
        set={set}
        onRules={(rules) => set({ ...draftRef.current!, rules })}
        onRecord={(ruleId, branch) => startRecording(game, draft.id, ruleId, branch)}
      />
    )}
    {showLogic && draft && draft.kind !== 'npc' && (
      <LogicWindow
        obj={draft}
        game={game}
        assets={props.assets}
        onRules={(rules) => set({ ...draftRef.current!, rules })}
        onRecord={(ruleId, branch) => startRecording(game, draft.id, ruleId, branch)}
      />
    )}
    {showGroupLogic && openGroup && (
      <LogicWindow
        obj={openGroup}
        game={game}
        assets={props.assets}
        onRules={(rules) => {
          const now = client.state.getObject(openGroup.id);
          if (now && isGroup(now)) client.updateObject({ ...now, rules });
        }}
        onRecord={(ruleId, branch) => startRecording(game, openGroup.id, ruleId, branch)}
      />
    )}
    <RecordBar game={game} update={update} />
    <ColliderOverlay game={game} />
    {!touch && <ColliderGizmo game={game} target={draft ? gizmoTarget(draft, colliderPick.zone, game.session.client.state.subspace.room) : null} />}
    {!touch && <TransformGizmo game={game} editorMode={mode} />}
    {!touch && <HeightHandle game={game} />}
    {phone && (
      <div className="editor-bar">
        {modeSwitch}
        {tools}
        <Button variant="primary" onClick={props.onDone}>
          {t('done')}
        </Button>
      </div>
    )}
    {phone && !rail && (
      <Button size="sm" className="editor-handle" onClick={() => setFolded(true)} aria-label={t('panelCollapse')} title={t('panelCollapse')}>
        <Icon name="chevron" />
      </Button>
    )}
    <aside data-rail={rail || undefined} className="object-panel card float-in" style={accentVars(accent) as CSSProperties} data-beside-logic={showLogic || undefined} data-editor-mode={mode}>
      {phone ? (
        <>
          {rail && (
            <div className="editor-rail">
              <Button variant="ghost" className="btn-icon" onClick={() => openPanel()} aria-label={t('panelExpand')} title={t('panelExpand')}>
                <Icon name="chevron" />
              </Button>
              <Button variant="ghost" className="btn-icon" onClick={() => openPanel(() => setChoosing(true))} aria-label={t('addObject')} title={t('addObject')}>
                +
              </Button>
              <Button variant="ghost" className="btn-icon" onClick={() => openPanel(() => showTab('objects'))} aria-label={t('tabObjects')} title={t('tabObjects')}>
                <Icon name="list" />
              </Button>
              <Button variant="ghost" className="btn-icon" onClick={() => openPanel(() => showTab('room'))} aria-label={t('tabRoom')} title={t('tabRoom')}>
                <Icon name="grid" />
              </Button>
              <span className="grow" />
              <Button variant="primary" className="btn-icon" onClick={props.onDone} aria-label={t('done')} title={t('done')}>
                <Icon name="check" />
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="row editor-head">
            {modeSwitch}
            <InfoTip id="editorMode" />
            <Button variant="primary" onClick={props.onDone}>
              {t('done')}
            </Button>
          </div>
          {tools}
        </>
      )}
      {colorsOpen && <EditorColorsMenu onClose={() => setColorsOpen(false)} />}
      <DeleteConfirm />
      {transform.on && !touch && (
        <div className="stack-sm editor-transform float-in">
          <div className="row">
            <span className="grow">
              <Segmented<TransformMode>
                value={transform.mode}
                onChange={setTransformMode}
                options={[
                  { value: 'move', label: t('transformMove') },
                  { value: 'rotate', label: t('transformRotate') },
                  { value: 'scale', label: t('transformScale') },
                ]}
              />
            </span>
            <InfoTip id="transform" title={t('transformTool')} />
          </div>
        </div>
      )}

      {view === 'add' ? (
        <div className="stack-sm editor-view" data-editor-view="add">
          <div className="row editor-view-head">
            {objects.length > 0 && (
              <Button variant="ghost" className="btn-icon" onClick={() => setChoosing(false)} aria-label={t('back')} title={t('back')}>
                <Icon name="left" />
              </Button>
            )}
            <h2 className="h2 editor-view-title">{t('chooseObjectKind')}</h2>
            <InfoTip id="newObject" />
          </div>
          <div className="stack-sm stagger scroll grow-scroll">
            {NEW_KINDS[mode].map((k) => (
              <div key={k} className="stack-sm">
                <button type="button" className="profile-card" aria-pressed={k === 'npc' ? npcPicking : undefined} onClick={() => pickKind(k)}>
                  <strong>{t(KIND_TEXT[k][0])}</strong>
                  <span className="small muted">{t(KIND_TEXT[k][1])}</span>
                </button>
                {k === 'npc' && npcPicking && (
                  <div className="stack-sm">
                    {npcsFull ? (
                      <span className="tiny muted">{t('npcLimit', { n: LIMITS.maxNpcs })}</span>
                    ) : (
                      <>
                        {matias.length === 0 && <span className="tiny muted">{t('npcNoMatias')}</span>}
                        {matias.map((m) => (
                          <button key={m.id} type="button" className="object-list-item npc-pick" onClick={() => createNpc(m)}>
                            <MatiaAvatar character={m} assets={props.assets} className="npc-pick-avatar" />
                            <span className="grow matia-name">{m.name}</span>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : view === 'object' && draft ? (
        <div className="stack-sm editor-view" data-editor-view="object" key={draft.id}>
          <div className="row editor-view-head">
            <Button variant="ghost" className="btn-icon" onClick={() => game.select(null)} aria-label={t('backToList')} title={t('backToList')}>
              <Icon name="left" />
            </Button>
            <h2 className="h2 editor-view-title" title={draft.name}>{draft.name || t('newObject')}</h2>
            <InfoTip id="objectCard" />
            <span className="object-kind" role="img" title={t(`kind_${draft.kind}`)} aria-label={t(`kind_${draft.kind}`)}>
              <Icon name={kindIcon(draft.kind)} />
            </span>
            {phone && (
              <span className="editor-view-acts">
                <Button variant="ghost" className="btn-icon" onClick={() => duplicate(draft)} aria-label={t('duplicate')} title={t('duplicate')}>
                  <Icon name="copy" />
                </Button>
                <Button variant="ghost" className="btn-icon btn-quiet-danger" onClick={() => remove(draft)} aria-label={t('deleteObject')} title={t('deleteObject')}>
                  <Icon name="trash" />
                </Button>
              </span>
            )}
          </div>
          <MemberNote
            game={game}
            obj={draft}
            objects={objects}
            onParent={(parent) => {
              const next = { ...draft };
              if (parent) next.parent = parent;
              else delete next.parent;
              set(next);
              send.flush();
            }}
          />
          <div className="editor-tabs-row">
            <Segmented<ObjectTab> value={shownTab} onChange={setObjTab} options={tabs.map((v) => ({ value: v, label: t(TAB_LABEL[v]) }))} />
          </div>
          <div className="stack-sm scroll grow-scroll" key={shownTab}>
            <ObjectTabs
              obj={draft}
              tab={shownTab}
              mode={mode}
              objects={objects}
              set={set}
              update={update}
              place={(o) => {
                client.createObject(o);
                selectWhenMade(o.id);
              }}
              game={game}
              assets={props.assets}
              rules={
                full ? undefined : draft.kind === 'npc' ? (
                  <NpcSimpleActivity
                    obj={draft}
                    set={set}
                    game={game}
                    openFull={() => {
                      switchMode('full');
                      npcLogicTab.set('states');
                      openLogic(null);
                    }}
                  />
                ) : (
                  <div className="stack-sm simple-rules">
                    <RuleBuilder
                      rules={draft.rules}
                      onChange={(rules) => set({ ...draftRef.current!, rules })}
                      assets={props.assets}
                      game={game}
                      obj={draft}
                      simple={{
                        onOpenFull: (ruleId) => {
                          switchMode('full');
                          openLogic(ruleId);
                        },
                      }}
                    />
                    <RuleTools rules={draft.rules} onChange={(rules) => set({ ...draftRef.current!, rules })} />
                  </div>
                )
              }
            />
          </div>
          {!phone && (
            <div className="row editor-view-foot">
              <Button size="sm" title="Ctrl+D" onClick={() => duplicate(draft)}>
                <Icon name="copy" /> {t('duplicate')}
              </Button>
              <span className="grow" />
              <Button size="sm" variant="ghost" className="btn-quiet-danger" title="Delete" onClick={() => remove(draft)}>
                <Icon name="trash" /> {t('deleteObject')}
              </Button>
            </div>
          )}
        </div>
      ) : view === 'group' && openGroup ? (
        <GroupView game={game} group={openGroup} full={full} />
      ) : (
        <div className="stack-sm editor-view" data-editor-view={view}>
          <div className="row editor-tabs">
            <Segmented<'objects' | 'room'>
              value={tab}
              onChange={setTab}
              options={[
                { value: 'objects', label: t('tabObjects') },
                { value: 'room', label: t('tabRoom') },
              ]}
            />
          </div>
          {view === 'room' ? (
            <>
              <div className="editor-tabs-row">
                <Segmented<RoomTab>
                  value={roomTab}
                  onChange={(v) => {
                    lastRoomTab = v;
                    setRoomTab(v);
                  }}
                  options={[
                    { value: 'look', label: t('roomTabLook') },
                    { value: 'air', label: t('roomTabAir') },
                    { value: 'camera', label: t('roomTabCamera') },
                    { value: 'size', label: t('roomTabSize') },
                  ]}
                />
              </div>
              <div className="stack scroll grow-scroll" key={roomTab}>
                {roomTab === 'look' && (
                  <>
                    <SpawnSection game={game} edit={spawn} />
                    <hr className="divider" />
                    <RoomSurfacesForm game={game} assets={props.assets} />
                  </>
                )}
                {roomTab === 'air' && <RoomAmbienceForm game={game} assets={props.assets} />}
                {roomTab === 'camera' && <RoomCameraForm game={game} />}
                {roomTab === 'size' && <RoomSizePanel game={game} />}
              </div>
            </>
          ) : (
            <div className="stack scroll grow-scroll">
              <div className="row-wrap">
                <Button size="sm" variant="primary" onClick={() => setChoosing(true)}>
                  + {t('addObject')}
                </Button>
                {objects.length > 1 && (
                  <Button size="sm" variant={editor.multiMode ? 'accent' : 'default'} aria-pressed={!!editor.multiMode} onClick={() => game.setMultiMode(!editor.multiMode)}>
                    {editor.multiMode ? t('pickManyOn') : t(phone ? 'pickManyShort' : 'pickMany')}
                  </Button>
                )}
              </div>
              <div className="stack-sm">
                {objects.length === 0 && <span className="small muted">{t('noObjects')}</span>}
                <ObjectTree game={game} objects={objects} editor={editor} toggle={toggleInList} />
                {!openGroup && multi.length < 1 && objects.length > 0 && <span className="tiny muted">{t(editor.multiMode ? 'pickManyHintOn' : touch ? 'selectHintTouch' : 'selectHint')}</span>}
                {!touch && !editor.multiMode && objects.length > 1 && <span className="tiny muted">{t('pickManyHint')}</span>}
              </div>
              {multi.length > 0 && <MultiPanel game={game} ids={multi} />}
            </div>
          )}
        </div>
      )}
    </aside>
    </>
  );
}
