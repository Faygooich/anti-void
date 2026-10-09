import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useApp } from '../../app/App';
import { MAX_IMAGE_BYTES, MAX_SHEET_FRAMES } from '../../config/character';
import type { SpriteSheet } from '../../types/assets';
import type { GameSession, Placement } from '../../game/GameSession';
import { accentVars, editorColors } from '../../game/editor/editorColors';
import { touchUI } from '../../game/input/touch';
import { useI18n, type MessageKey } from '../../i18n';
import { LIMITS } from '../../model/schemas';
import { isFlatSurface } from '../../model/walls';
import { createBlinkieObject, createGuestbookObject, createLampObject, createSpatialObject, createWallObject, createWindowObject, duplicateObject } from '../../model/subspace';
import type { AssetStore } from '../../storage/AssetStore';
import type { BillboardMode, SpatialObject, SubspaceData, SubspaceObject, SurfaceId, WallObject } from '../../types/subspace';
import { SURFACE_IDS } from '../../types/subspace';
import { DropZone } from '../../ui/dnd';
import { groupsOf } from '../../model/groups';
import { GroupForm, GroupRows, isPicked, MemberNote, MultiPanel, pickFromList, useGroupKeys } from './GroupPanel';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { useDragSort } from '../../ui/useDragSort';
import { Button, Note, NumberField, Section, Select, Segmented, Slider, TextField, Toggle } from '../../ui/primitives/controls';
import { pickFile } from '../../utils/download';
import { debounce } from '../../utils/timing';
import { checkObjectSheet, inspectImage } from '../imageValidation';
import { useAssetUrl } from '../useAssetUrl';
import { BlinkieSection } from './BlinkieSection';
import { EditorColorsMenu } from './EditorColorsMenu';
import { GlowSection } from './GlowSection';
import { HitboxEditor } from './HitboxEditor';
import { computeAutoRects, isAnimatedGif } from './hitboxCompute';
import { LAMP_SPRITE, lampSprite } from './lampSprite';
import { RoomAmbienceForm } from './RoomAmbienceForm';
import { RoomSurfacesForm } from './RoomSurfacesForm';
import { RuleBuilder } from './RuleBuilder';
import { SpawnSection, useSpawn } from './SpawnSection';
import { useCoordMarkers } from './useCoordMarkers';
import { PivotPicker, withAnchor } from './PivotPicker';
import { ShadowSection } from './ShadowSection';
import { VariablesSection } from './VariablesSection';
import { WindowSection } from './WindowSection';

/** Owner edits are streamed to the authority at most this often while dragging sliders. */
const SEND_DEBOUNCE_MS = 90;
/** Remote echoes of our own edits are ignored for this long so inputs don't jump. */
const LOCAL_EDIT_GRACE_MS = 600;

function applyPlacement(obj: SubspaceObject, p: Placement): SubspaceObject {
  // A poster put on the floor lies there (a rug, a hatch); a standing object stands there.
  if (p.kind === 'floor' && obj.kind === 'wall') return { ...obj, wallId: 'floor', local: { x: p.x, y: -p.z } };
  if (p.kind === 'wall') {
    const base: WallObject =
      obj.kind === 'wall' ? obj : { ...createWallObject(obj.name, p.wallId, 0, 0), ...pickCommon(obj), id: obj.id };
    return { ...base, wallId: p.wallId, local: { x: p.x, y: p.y } };
  }
  const base: SpatialObject = obj.kind === 'spatial' ? obj : { ...createSpatialObject(obj.name, 0, 0), ...pickCommon(obj), id: obj.id };
  return { ...base, position: { ...base.position, x: p.x, z: p.z } };
}

function pickCommon(o: SubspaceObject) {
  const { name, sprite, size, scale, flipX, rotation, visible, enabled, animation, rules, localVars, unbounded, group } = o;
  return { name, sprite, size, scale, flipX, rotation, visible, enabled, animation, rules, localVars, ...(unbounded ? { unbounded } : {}), ...(group ? { group } : {}) };
}

const within = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** An object let back under the room's bounds: whatever stood outside moves to the nearest place inside. */
function intoRoom(obj: SubspaceObject, room: SubspaceData['room']): SubspaceObject {
  const back = { ...obj };
  delete back.unbounded;
  if (back.kind === 'spatial') {
    const { x, y, z } = back.position;
    return { ...back, position: { x: within(x, -room.width / 2, room.width / 2), y: within(y, 0, room.height), z: within(z, -room.depth / 2, room.depth / 2) } };
  }
  const { x, y } = back.local;
  const local = isFlatSurface(back.wallId) ? { x: within(x, -room.width / 2, room.width / 2), y: within(y, -room.depth / 2, room.depth / 2) } : { x: within(x, -30, 30), y: within(y, 0, room.height) };
  return { ...back, local };
}

/** Ctrl+C in the editor: an object to paste, here or in another room (for as long as the tab is open). */
let copied: SubspaceObject | null = null;

/** Keys that go to a field being typed into (its own Ctrl+Z, Backspace…), not to the editor. */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color', 'file'].includes(target.type);
}

/** Applies a change to the latest version of an object (not a copy captured before an await). */
export type ObjectUpdate = (id: string, fn: (o: SubspaceObject) => SubspaceObject) => void;

/**
 * New artwork or a new frame split. The sprite is applied at once — the object never waits for
 * the hitbox — and an AUTO hitbox is fitted afterwards and added to whatever the object is then.
 */
async function applySprite(id: string, sprite: SpriteSheet, extra: Partial<SubspaceObject>, update: ObjectUpdate, assets: AssetStore): Promise<void> {
  update(id, (o) => ({ ...o, ...extra, sprite, hitbox: o.hitbox.mode === 'auto' ? { mode: 'auto', rects: [] } : o.hitbox }) as SubspaceObject);
  const rects = await computeAutoRects(assets, sprite);
  update(id, (o) => (o.hitbox.mode === 'auto' && o.sprite.assetId === sprite.assetId && o.sprite.frameCount === sprite.frameCount ? { ...o, hitbox: { mode: 'auto', rects } } : o));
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
  const base: SubspaceObject = p.kind === 'wall' ? createWallObject(name, p.wallId, p.x, p.y) : createSpatialObject(name, p.x, p.z);
  const sprite = { ...base.sprite, assetId: meta.id, frameWidth: info.width, frameHeight: info.height, frameCount: 1 };
  const size = { w: Number(((base.size.h * info.width) / info.height).toFixed(3)), h: base.size.h };
  const rects = await computeAutoRects(assets, sprite);
  const obj = { ...base, sprite, size, animation: animated ? { ...base.animation, playing: true } : base.animation, hitbox: { mode: 'auto', rects } } as SubspaceObject;
  game.session.client.createObject(obj);
  return obj.id;
}

/** One frame of an image split into `count` equal columns, or rows when vertical. */
function sliceSheet(width: number, height: number, count: number, vertical: boolean): { w: number; h: number } {
  return vertical ? { w: width, h: height / count } : { w: width / count, h: height };
}

function SpriteSection(props: { obj: SubspaceObject; update: ObjectUpdate; assets: AssetStore }) {
  const { t, frames } = useI18n();
  const { obj, update, assets } = props;
  const url = useAssetUrl(assets, obj.sprite.assetId);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [gif, setGif] = useState(false);

  useEffect(() => {
    let alive = true;
    if (obj.sprite.assetId) void isAnimatedGif(assets, obj.sprite.assetId).then((g) => alive && setGif(g));
    else setGif(false);
    return () => {
      alive = false;
    };
  }, [assets, obj.sprite.assetId]);

  const upload = async () => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (file) await uploadFile(file);
  };

  const uploadFile = async (file: File) => {
    setBusy(true);
    try {
      const info = await inspectImage(file);
      if (!info.ok) return setProblem(info.reason === 'tooBig' ? t('fileTooBig', { mb: Math.round(MAX_IMAGE_BYTES / 1048576) }) : t('imageUnreadable'));
      const meta = await assets.importFile(file, file.name, 'image');
      const animated = await isAnimatedGif(assets, meta.id);
      // A GIF animates by itself; anything else keeps the chosen frame split when it fits.
      const vertical = !!obj.sprite.vertical;
      const count = animated ? 1 : checkObjectSheet(info.width, info.height, obj.sprite.frameCount, vertical).ok ? obj.sprite.frameCount : 1;
      const frame = sliceSheet(info.width, info.height, count, vertical);
      const sprite = { ...obj.sprite, assetId: meta.id, frameWidth: frame.w, frameHeight: frame.h, frameCount: count };
      // Keep the chosen height, derive the width from the frame's proportions.
      const size = { w: Number(((obj.size.h * frame.w) / frame.h).toFixed(3)), h: obj.size.h };
      const animation = animated || count > 1 ? { ...obj.animation, playing: true } : obj.animation;
      setProblem(null);
      await applySprite(obj.id, sprite, { size, animation }, update, assets);
    } catch {
      setProblem(t('imageUnreadable'));
    } finally {
      setBusy(false);
    }
  };

  /** Re-slices the current image right away: a new frame count or direction. */
  const reslice = async (count: number, vertical: boolean) => {
    const meta = obj.sprite.assetId ? await assets.getMeta(obj.sprite.assetId) : null;
    if (!meta) return update(obj.id, (o) => ({ ...o, sprite: { ...o.sprite, frameCount: count, vertical } }));
    const check = checkObjectSheet(meta.width, meta.height, count, vertical);
    if (!check.ok) return setProblem(vertical ? t('sheetDoesNotSplitV', { h: meta.height, n: count }) : t('sheetDoesNotSplit', { w: meta.width, n: count }));
    setProblem(null);
    const frame = sliceSheet(meta.width, meta.height, count, vertical);
    const sprite = { ...obj.sprite, frameWidth: frame.w, frameHeight: frame.h, frameCount: count, vertical };
    const size = { w: Number(((obj.size.h * frame.w) / frame.h).toFixed(3)), h: obj.size.h };
    await applySprite(obj.id, sprite, { size, animation: count > 1 ? { ...obj.animation, playing: true } : obj.animation }, update, assets);
  };

  return (
    <div className="stack-sm">
      <span className="h3">{t('sprite')}</span>
      <DropZone className="row" kinds={['image']} disabled={busy} hint={t('dropImage')} onFiles={([f]) => void uploadFile(f!)} onReject={() => setProblem(t('imageUnreadable'))}>
        <div className="thumb">{url ? <img src={url} alt="" /> : <span />}</div>
        <div className="stack-sm grow">
          <span className="small">{!obj.sprite.assetId ? t('noImage') : gif ? t('gifAnimated') : frames(obj.sprite.frameCount)}</span>
          <div className="row-wrap">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void upload()}>
              {busy ? t('imageProcessing') : obj.sprite.assetId ? t('replaceImage') : t('uploadImage')}
            </Button>
            {obj.sprite.assetId && !busy && (
              <Button size="sm" variant="ghost" onClick={() => void applySprite(obj.id, { ...obj.sprite, assetId: null, frameCount: 1 }, {}, update, assets)}>
                {t('removeImage')}
              </Button>
            )}
          </div>
          <span className="tiny muted">{t('orDragHere')}</span>
        </div>
      </DropZone>
      {!gif && (
        <>
          <NumberField label={t('sheetFrames')} value={obj.sprite.frameCount} min={1} max={MAX_SHEET_FRAMES} step={1} onChange={(v) => void reslice(Math.round(v), !!obj.sprite.vertical)} />
          <Toggle label={t('sheetVertical')} checked={!!obj.sprite.vertical} onChange={(v) => void reslice(obj.sprite.frameCount, v)} />
        </>
      )}
      <span className="tiny muted">{gif ? t('gifHint') : t('sheetHint')}</span>
      {problem && <Note tone="error">{problem}</Note>}
    </div>
  );
}

function ObjectForm(props: { obj: SubspaceObject; set(o: SubspaceObject): void; update: ObjectUpdate; game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const { obj, set, update, game } = props;
  const editor = useStore(game.stores.editor);
  const room = game.session.client.state.subspace.room;
  // Staff (and nobody else) may let an object out past the room's walls, floor and ceiling.
  const role = useStore(useApp().backend)?.account.role;
  const staff = role === 'admin' || role === 'moderator';
  const free = staff && !!obj.unbounded;
  const W = LIMITS.worldCoord;
  const placingHere = editor.placing && editor.pickId === null;

  // Where the open object stands: a dot in the air with a beam to the floor, or a ring on its surface.
  useCoordMarkers(game, [
    obj.kind === 'spatial'
      ? obj.position.y > 0.05
        ? { kind: 'space', x: obj.position.x, y: obj.position.y, z: obj.position.z, label: obj.name, tone: 'object' }
        : { kind: 'floor', x: obj.position.x, z: obj.position.z, label: obj.name, tone: 'object' }
      : { kind: 'surface', surface: obj.wallId, x: obj.local.x, y: obj.local.y, label: obj.name, tone: 'object' },
  ]);

  const place = () => game.setPlacing((p) => {
    set(applyPlacement(obj, p));
    game.setPlacing(null);
  });

  return (
    <div className="stack-sm">
      <BlinkieSection obj={obj} set={set} game={game} />
      {obj.kind === 'wall' && obj.cutout && <WindowSection obj={obj} set={set} update={update} assets={props.assets} />}
      <Section title={t('section_basic')} defaultOpen>
        <TextField label={t('objectName')} value={obj.name} maxLength={40} onChange={(name) => set({ ...obj, name })} />
        <div className="field">
          <span>{t('objectType')}</span>
          <Segmented<'wall' | 'spatial'>
            value={obj.kind}
            onChange={(k) => {
              if (k === obj.kind) return;
              set(applyPlacement(obj, game.suggestPlacement(k)));
            }}
            options={[
              { value: 'wall', label: t('kind_wall') },
              { value: 'spatial', label: t('kind_spatial') },
            ]}
          />
        </div>
        <SpriteSection obj={obj} update={update} assets={props.assets} />
        <div className="grid-2">
          <NumberField label={`${t('size')} W`} value={obj.size.w} min={0.05} max={30} step={0.05} onChange={(w) => set({ ...obj, size: { ...obj.size, w } })} />
          <NumberField label={`${t('size')} H`} value={obj.size.h} min={0.05} max={30} step={0.05} onChange={(h) => set({ ...obj, size: { ...obj.size, h } })} />
        </div>
        <Slider label={t('scale')} value={obj.scale} min={0.1} max={4} step={0.01} onChange={(scale) => set({ ...obj, scale })} />
        {obj.kind === 'spatial' && obj.billboard === 'none' ? (
          <>
            <Slider label={t('rotationX')} value={obj.tilt.x} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(x) => set({ ...obj, tilt: { ...obj.tilt, x } })} />
            <Slider label={t('rotationY')} value={obj.rotation} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(rotation) => set({ ...obj, rotation })} />
            <Slider label={t('rotationZ')} value={obj.tilt.z} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(z) => set({ ...obj, tilt: { ...obj.tilt, z } })} />
            <span className="tiny muted">{t('rotationAxesHint')}</span>
          </>
        ) : (
          <Slider label={t('rotation')} value={obj.rotation} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(rotation) => set({ ...obj, rotation })} />
        )}
        <PivotPicker
          label={obj.kind === 'spatial' ? t('anchorPoint') : t('pivotPoint')}
          hint={obj.kind === 'spatial' ? t('anchorPointHint') : t('pivotPointHint')}
          value={obj.kind === 'spatial' ? obj.anchor : (obj.pivot ?? { x: 0.5, y: 0.5 })}
          onChange={(v) => set(withAnchor(obj, v))}
        />
        <Toggle label={t('flip')} checked={obj.flipX} onChange={(flipX) => set({ ...obj, flipX })} />
        <Toggle label={t('pixelArt')} checked={obj.sprite.pixelArt} onChange={(pixelArt) => set({ ...obj, sprite: { ...obj.sprite, pixelArt } })} />
      </Section>

      <Section title={t('section_position')} defaultOpen>
        <Button size="sm" variant={placingHere ? 'accent' : 'default'} onClick={() => (placingHere ? game.setPlacing(null) : place())}>
          {placingHere ? t('placeHint') : t('placeByClick')}
        </Button>
        {obj.kind === 'wall' ? (
          <>
            <Select<SurfaceId>
              label={t('wall')}
              value={obj.wallId}
              options={SURFACE_IDS.map((w) => ({ value: w, label: t((isFlatSurface(w) ? `surface_${w}` : `wall_${w}`) as MessageKey) }))}
              onChange={(wallId) => {
                // Between a wall and the floor or ceiling the coordinates mean different things: start from the middle.
                const moved = isFlatSurface(wallId) !== isFlatSurface(obj.wallId);
                set({ ...obj, wallId, local: moved ? { x: 0, y: isFlatSurface(wallId) ? 0 : Math.min(room.height - 1, 1.9) } : obj.local });
              }}
            />
            {isFlatSurface(obj.wallId) ? (
              <div className="grid-2">
                <NumberField label={t('flatAcross')} value={obj.local.x} min={free ? -W : -room.width / 2} max={free ? W : room.width / 2} step={0.05} onChange={(x) => set({ ...obj, local: { ...obj.local, x } })} />
                <NumberField label={t('flatDeep')} value={obj.local.y} min={free ? -W : -room.depth / 2} max={free ? W : room.depth / 2} step={0.05} onChange={(y) => set({ ...obj, local: { ...obj.local, y } })} />
              </div>
            ) : (
              <div className="grid-2">
                <NumberField label={t('alongWall')} value={obj.local.x} min={free ? -W : -30} max={free ? W : 30} step={0.05} onChange={(x) => set({ ...obj, local: { ...obj.local, x } })} />
                <NumberField label={t('heightOnWall')} value={obj.local.y} min={free ? -W : 0} max={free ? W : room.height} step={0.05} onChange={(y) => set({ ...obj, local: { ...obj.local, y } })} />
              </div>
            )}
            <Slider label={t('depthOffset')} value={obj.depthOffset} min={0} max={1} step={0.01} onChange={(depthOffset) => set({ ...obj, depthOffset })} />
          </>
        ) : (
          <>
            <div className="grid-3">
              <NumberField label="X" value={obj.position.x} min={free ? -W : -room.width / 2} max={free ? W : room.width / 2} step={0.05} onChange={(x) => set({ ...obj, position: { ...obj.position, x } })} />
              <NumberField label="Y" value={obj.position.y} min={free ? -W : 0} max={free ? W : room.height} step={0.05} onChange={(y) => set({ ...obj, position: { ...obj.position, y } })} />
              <NumberField label="Z" value={obj.position.z} min={free ? -W : -room.depth / 2} max={free ? W : room.depth / 2} step={0.05} onChange={(z) => set({ ...obj, position: { ...obj.position, z } })} />
            </div>
          </>
        )}
        {staff && (
          <>
            <Toggle label={t('unbounded')} checked={!!obj.unbounded} onChange={(on) => set(on ? { ...obj, unbounded: true } : intoRoom(obj, room))} />
            <span className="tiny muted">{t('unboundedHint')}</span>
          </>
        )}
      </Section>

      <Section title={t('section_behavior')}>
        <Toggle label={t('visible')} checked={obj.visible} onChange={(visible) => set({ ...obj, visible })} />
        <Toggle label={t('enabled')} checked={obj.enabled} onChange={(enabled) => set({ ...obj, enabled })} />
        <Toggle label={t('animation')} checked={obj.animation.playing} onChange={(playing) => set({ ...obj, animation: { ...obj.animation, playing } })} />
        <span className="tiny muted">{t('animationHint')}</span>
        {obj.sprite.frameCount > 1 && (
          <Slider label={t('fps')} value={obj.sprite.fps} min={1} max={30} step={1} format={String} onChange={(fps) => set({ ...obj, sprite: { ...obj.sprite, fps } })} />
        )}
        {obj.kind === 'spatial' && (
          <>
            <Select<BillboardMode>
              label={t('billboard')}
              value={obj.billboard}
              options={(['yaw', 'full', 'none'] as const).map((m) => ({ value: m, label: t(`billboard_${m}` as MessageKey) }))}
              onChange={(billboard) => set({ ...obj, billboard })}
            />
            <Toggle label={t('collision')} checked={obj.collision.enabled} onChange={(enabled) => set({ ...obj, collision: { ...obj.collision, enabled } })} />
            {obj.collision.enabled && (
              <div className="grid-2">
                {obj.hitbox.mode === 'sprite' && (
                  <NumberField label={`${t('collisionSize')} W`} value={obj.collision.width} min={0.05} max={20} step={0.05} onChange={(width) => set({ ...obj, collision: { ...obj.collision, width } })} />
                )}
                <NumberField label={t('collisionDepth')} value={obj.collision.depth} min={0.05} max={20} step={0.05} onChange={(depth) => set({ ...obj, collision: { ...obj.collision, depth } })} />
              </div>
            )}
            <span className="tiny muted">{t('collisionHint')}</span>
          </>
        )}
      </Section>

      {obj.kind === 'wall' && !obj.cutout && <WindowSection obj={obj} set={set} update={update} assets={props.assets} />}

      {!(obj.kind === 'wall' && obj.cutout) && <GlowSection obj={obj} set={set} />}

      {obj.kind === 'spatial' && <ShadowSection obj={obj} set={set} />}

      <Section title={t('section_hitbox')}>
        <HitboxEditor obj={obj} set={set} update={update} assets={props.assets} />
      </Section>

      <Section title={t('section_interaction')} right={obj.rules.length ? <span className="tiny muted">{obj.rules.length}</span> : undefined}>
        <RuleBuilder rules={obj.rules} onChange={(rules) => set({ ...obj, rules })} assets={props.assets} game={game} obj={obj} />
      </Section>

      <VariablesSection obj={obj} set={set} game={game} />
    </div>
  );
}

/**
 * Object editor mode: the camera has pulled back, Матия stays in the world. Create wall or
 * spatial objects, pick them by clicking, tweak them in grouped, collapsible sections.
 */
export function ObjectEditorPanel(props: { game: GameSession; assets: AssetStore; startWith: 'choose' | 'list'; onDone(): void }) {
  const { t } = useI18n();
  const touch = useStore(touchUI);
  const { game } = props;
  const client = game.session.client;
  const editor = useStore(game.stores.editor);
  const cameraLocked = useStore(game.stores.cameraLocked);
  const accent = useStore(editorColors).accent;
  const [colorsOpen, setColorsOpen] = useState(false);
  const [choosing, setChoosing] = useState(props.startWith === 'choose');
  const [tab, setTab] = useState<'objects' | 'room'>('objects');
  const [draft, setDraft] = useState<SubspaceObject | null>(null);
  const [objects, setObjects] = useState(() => client.state.subspace.objects);
  const depth = useStore(client.history.depth);
  const spawn = useSpawn(game);
  const groups = useMemo(() => groupsOf(objects), [objects]);
  const openGroup = editor.groupId ? (groups.get(editor.groupId) ?? null) : null;
  const multi = editor.multi ?? [];
  useGroupKeys(game, !choosing && tab === 'objects');
  const lastLocalEdit = useRef(0);
  const send = useMemo(() => debounce((o: SubspaceObject) => client.updateObject(o), SEND_DEBOUNCE_MS), [client]);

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

  // Picking an object in the world brings its form back from the room tab.
  useEffect(() => {
    if (editor.selectedId) setTab('objects');
  }, [editor.selectedId]);

  // Selection (from a click in the world or the list) loads the object into the form.
  useEffect(() => {
    const id = editor.selectedId;
    if (!id) return setDraft(null);
    const current = client.state.getObject(id);
    if (!current) return setDraft(null);
    if (draft?.id === id && Date.now() - lastLocalEdit.current < LOCAL_EDIT_GRACE_MS) return;
    setDraft(current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.selectedId, objects, client]);

  const draftRef = useRef<SubspaceObject | null>(null);
  draftRef.current = draft;
  const set = (o: SubspaceObject) => {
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
    if (stored) client.updateObject(fn(stored));
  };

  // Dragging a row reorders the room's objects; later ones draw over earlier ones where they meet.
  // The list takes the new order at once, before the authority confirms it.
  const sort = useDragSort(objects.length, (from, to) => {
    const moved = objects[from];
    if (!moved) return;
    const next = objects.filter((o) => o.id !== moved.id);
    next.splice(to, 0, moved);
    setObjects(next);
    client.moveObject(moved.id, to);
  });

  const create = async (kind: 'wall' | 'spatial' | 'guestbook' | 'blinkie' | 'window' | 'lamp') => {
    const p = game.suggestPlacement(kind === 'wall' || kind === 'window' ? 'wall' : 'spatial');
    // The lamp comes with a picture of its own, drawn here and stored like any upload.
    const lamp = kind === 'lamp' && p.kind === 'floor' ? await lampSprite(props.assets).catch(() => null) : null;
    const obj =
      kind === 'lamp' && p.kind === 'floor'
        ? createLampObject(t('lampObject'), p.x, p.z, { assetId: lamp, ...LAMP_SPRITE })
        : p.kind === 'wall'
        ? kind === 'window'
          ? createWindowObject(t('windowObject'), p.wallId, p.x, p.y)
          : createWallObject(t('newPoster'), p.wallId, p.x, p.y)
        : kind === 'guestbook'
          ? createGuestbookObject(t('guestbookObject'), p.x, p.z)
          : kind === 'blinkie'
            ? createBlinkieObject(t('blinkieObject'), p.x, p.z)
            : createSpatialObject(t('newObject'), p.x, p.z);
    client.createObject(obj);
    setChoosing(false);
    selectWhenMade(obj.id);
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

  const duplicate = (o: SubspaceObject) => {
    const copy = duplicateObject(o);
    client.createObject(copy);
    selectWhenMade(copy.id);
  };

  const remove = (id: string) => {
    client.deleteObject(id);
    game.select(null);
  };

  const replay = (redo: boolean) => {
    const done = redo ? client.history.redo() : client.history.undo();
    if (!done) return;
    setChoosing(false);
    if (!done.objectId) setTab('room');
    else if (done.exists) game.select(done.objectId);
    else if (game.stores.editor.get().selectedId === done.objectId) game.select(null);
  };

  // The editor's keys: Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z), Ctrl+C / Ctrl+V, Ctrl+D, Delete, Esc.
  const keyState = useRef({ choosing, tab });
  keyState.current = { choosing, tab };
  const keyActions = useRef({ duplicate, remove, replay, selectWhenMade });
  keyActions.current = { duplicate, remove, replay, selectWhenMade };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
        const next = duplicateObject(copied);
        const pasted = next.unbounded ? next : intoRoom(next, client.state.subspace.room);
        // Pasting again puts the next copy a step further, not on top of this one.
        copied = pasted;
        client.createObject(pasted);
        setChoosing(false);
        setTab('objects');
        act.selectWhenMade(pasted.id);
      } else if (!mod && (code === 'Delete' || code === 'Backspace') && selected) {
        e.preventDefault();
        if (!e.repeat) act.remove(selected.id);
      } else if (!mod && code === 'Escape' && game.stores.editor.get().selectedId) {
        game.select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [client, game]);

  return (
    <aside className="object-panel card float-in" style={accentVars(accent) as CSSProperties}>
      {/* The title has a line of its own: beside the tools it broke into two to four lines. */}
      <h2 className="h2 object-panel-title">{choosing ? t('chooseObjectKind') : tab === 'room' ? t('roomLook') : t('objectsList')}</h2>
      <div className="row object-panel-tools">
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
        <span className="grow" />
        <Button variant="primary" onClick={props.onDone}>
          {t('done')}
        </Button>
      </div>
      {colorsOpen && <EditorColorsMenu onClose={() => setColorsOpen(false)} />}
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className="tiny muted grow">{cameraLocked ? t('cameraLockedHint') : t(touch ? 'cameraPanHintTouch' : 'cameraPanHint')}</span>
        <Button
          size="sm"
          variant={cameraLocked ? 'accent' : 'default'}
          aria-pressed={cameraLocked}
          title={cameraLocked ? t('cameraUnlock') : t('cameraLock')}
          onClick={() => game.setCameraLocked(!cameraLocked)}
          style={{ flex: 'none' }}
        >
          {cameraLocked ? t('cameraLocked') : t('cameraFreeze')}
        </Button>
      </div>
      {!choosing && (
        <div className="row editor-tabs">
          <Segmented<'objects' | 'room'>
            value={tab}
            onChange={setTab}
            options={[
              { value: 'objects', label: t('tabObjects') },
              { value: 'room', label: t('tabRoom') },
            ]}
          />
          <Button variant="ghost" className="btn-icon" disabled={!depth.undo} onClick={() => replay(false)} aria-label={t('editorUndo')} title={t('editorUndo')}>
            <Icon name="undo" />
          </Button>
          <Button variant="ghost" className="btn-icon" disabled={!depth.redo} onClick={() => replay(true)} aria-label={t('editorRedo')} title={t('editorRedo')}>
            <Icon name="redo" />
          </Button>
        </div>
      )}

      {choosing ? (
        <div className="stack stagger">
          {(['wall', 'spatial'] as const).map((k) => (
            <button key={k} type="button" className="profile-card" onClick={() => void create(k)}>
              <strong>{t(`kind_${k}`)}</strong>
              <span className="small muted">{t(`kind_${k}Hint`)}</span>
            </button>
          ))}
          <button type="button" className="profile-card" onClick={() => void create('window')}>
            <strong>{t('windowObject')}</strong>
            <span className="small muted">{t('windowObjectHint')}</span>
          </button>
          <button type="button" className="profile-card" onClick={() => void create('lamp')}>
            <strong>{t('lampObject')}</strong>
            <span className="small muted">{t('lampObjectHint')}</span>
          </button>
          <button type="button" className="profile-card" onClick={() => void create('guestbook')}>
            <strong>{t('guestbookObject')}</strong>
            <span className="small muted">{t('guestbookObjectHint')}</span>
          </button>
          <button type="button" className="profile-card" onClick={() => void create('blinkie')}>
            <strong>{t('blinkieObject')}</strong>
            <span className="small muted">{t('blinkieObjectHint')}</span>
          </button>
          {objects.length > 0 && (
            <Button variant="ghost" onClick={() => setChoosing(false)}>
              {t('back')}
            </Button>
          )}
        </div>
      ) : tab === 'room' ? (
        <div className="stack scroll" style={{ minHeight: 0, flex: 1 }}>
          <SpawnSection game={game} edit={spawn} />
          <hr className="divider" />
          <RoomSurfacesForm game={game} assets={props.assets} />
          <hr className="divider" />
          <strong className="small">{t('section_ambience')}</strong>
          <RoomAmbienceForm game={game} assets={props.assets} />
        </div>
      ) : (
        <div className="stack scroll" style={{ minHeight: 0, flex: 1 }}>
          <div className="stack-sm">
            {objects.length === 0 && <span className="small muted">{t('noObjects')}</span>}
            <GroupRows game={game} objects={objects} />
            {groups.size > 0 && <span className="tiny muted">{t('tabObjects')}</span>}
            {objects.map((o, i) => (
              <button key={o.id} type="button" className="object-list-item" aria-pressed={isPicked(editor, o)} onClick={(e) => pickFromList(game, o.id, e)} {...sort.rowProps(i)}>
                <span className="dot" style={{ background: o.visible ? 'var(--accent)' : 'var(--line-strong)' }} />
                <span className="grow">{o.name}</span>
                {o.group && groups.has(o.group.id) && <span className="object-group-tag tiny">{o.group.name}</span>}
                <span className="object-kind" role="img" title={t(`kind_${o.kind}`)} aria-label={t(`kind_${o.kind}`)}>
                  <Icon name={o.kind === 'wall' ? 'kindWall' : 'kindSpatial'} />
                </span>
                {objects.length > 1 && (
                  <span className="object-list-grip" title={t('objectDragHint')} {...sort.handleProps(i)}>
                    <Icon name="grip" />
                  </span>
                )}
              </button>
            ))}
            <div className="row-wrap">
              <Button size="sm" onClick={() => setChoosing(true)}>
                + {t('addObject')}
              </Button>
              {objects.length > 1 && (
                <Button size="sm" variant={editor.multiMode ? 'accent' : 'default'} aria-pressed={!!editor.multiMode} onClick={() => game.setMultiMode(!editor.multiMode)}>
                  {editor.multiMode ? t('pickManyOn') : t('pickMany')}
                </Button>
              )}
              {!draft && !openGroup && multi.length < 2 && objects.length > 0 && <span className="tiny muted">{t(editor.multiMode ? 'pickManyHintOn' : touch ? 'selectHintTouch' : 'selectHint')}</span>}
              {!touch && !editor.multiMode && objects.length > 1 && <span className="tiny muted">{t('pickManyHint')}</span>}
            </div>
          </div>
          {openGroup && <GroupForm game={game} group={openGroup} />}
          {multi.length > 1 && <MultiPanel game={game} ids={multi} />}
          {draft && (
            <div className="stack-sm float-in" key={draft.id}>
              <hr className="divider" />
              <MemberNote game={game} obj={draft} objects={objects} />
              <ObjectForm obj={draft} set={set} update={update} game={game} assets={props.assets} />
              <div className="row-wrap">
                <Button size="sm" title="Ctrl+D" onClick={() => duplicate(draft)}>
                  {t('duplicate')}
                </Button>
                <Button size="sm" variant="ghost" className="btn-quiet-danger" title="Delete" onClick={() => remove(draft.id)}>
                  {t('deleteObject')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
