import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { objectFloorPosition } from '../../interaction/context';
import { objectMarker, tagNames, useRoomObjects, zoneMarkers } from './LogicPickers';
import { useApp } from '../../app/App';
import { MAX_IMAGE_BYTES, MAX_SHEET_FRAMES } from '../../config/character';
import type { SpriteSheet } from '../../types/assets';
import type { GameSession, Placement } from '../../game/GameSession';
import { useI18n, type MessageKey } from '../../i18n';
import { LIMITS } from '../../model/schemas';
import { isFlatSurface, objectFrame, surfacePoint } from '../../model/walls';
import { nearestInside, nearestPart, partCount, shapeOf, wallPart } from '../../model/roomShape';
import { createSpatialObject, createWallObject } from '../../model/subspace';
import type { AssetStore } from '../../storage/AssetStore';
import type { BillboardMode, NpcObject, SpatialObject, SubspaceData, SubspaceObject, SurfaceId, WallId, WallObject, ThingObject } from '../../types/subspace';
import type { CharacterData } from '../../types/character';
import { MatiaAvatar } from '../../ui/MatiaAvatar';
import { NPC_SCALE } from '../../model/transform';
import { SURFACE_IDS } from '../../types/subspace';
import { DropZone } from '../../ui/dnd';
import { DrawButton } from '../../ui/drawing/DrawDialog';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { Button, Note, NumberField, Section, Select, Segmented, Slider, TextField, Toggle } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import type { HelpId } from '../../i18n/help';
import { pickFile } from '../../utils/download';
import { checkObjectSheet, inspectImage } from '../imageValidation';
import { useAssetUrl } from '../useAssetUrl';
import { BlinkieSection } from './BlinkieSection';
import { GlowSection } from './GlowSection';
import { LoopSoundSection, SignSection } from './SignSoundSections';
import { ColliderShapes } from './ColliderShapes';
import { HitboxEditor } from './HitboxEditor';
import { computeAutoRects, isAnimatedGif } from './hitboxCompute';
import { RuleSummary } from './RuleBuilder';
import { openLogic } from './LogicWindow';
import { npcLogicTab } from './npc/NpcLogicWindow';
import { anotherLinked, linkedWith, makeLinked, unlinked } from '../../model/linked';
import { useCoordMarkers } from './useCoordMarkers';
import { PivotPicker, withAnchor } from './PivotPicker';
import { ShadowSection } from './ShadowSection';
import { BoardSection } from './BoardSection';
import { VariablesSection } from './VariablesSection';
import { WindowSection } from './WindowSection';
import type { EditorMode } from './editorMode';

export function applyPlacement(obj: ThingObject, p: Placement, standUp = false): ThingObject {
  // An NPC stands on the floor and nowhere else.
  if (obj.kind === 'npc') return p.kind === 'floor' ? { ...obj, position: { ...obj.position, x: p.x, z: p.z } } : obj;
  // A poster put on the floor lies there (a rug, a hatch); a standing object stands there.
  // `standUp` is the type switch: the poster becomes a standing object instead.
  if (p.kind === 'floor' && obj.kind === 'wall' && !standUp) return onPart({ ...obj, wallId: 'floor', local: { x: p.x, y: -p.z } }, 0);
  if (p.kind === 'wall') {
    const base: WallObject =
      obj.kind === 'wall' ? obj : { ...createWallObject(obj.name, p.wallId, 0, 0), ...pickCommon(obj), id: obj.id };
    return onPart({ ...base, wallId: p.wallId, local: { x: p.x, y: p.y } }, p.part ?? 0);
  }
  const base: SpatialObject = obj.kind === 'spatial' ? obj : { ...createSpatialObject(obj.name, 0, 0), ...pickCommon(obj), id: obj.id };
  return { ...base, position: { ...base.position, x: p.x, z: p.z } };
}

function pickCommon(o: ThingObject) {
  const { name, sprite, size, scale, flipX, rotation, visible, enabled, animation, rules, localVars, unbounded, parent, tags, sign, loop } = o;
  return { name, sprite, size, scale, flipX, rotation, visible, enabled, animation, rules, localVars, ...(unbounded ? { unbounded } : {}), ...(parent ? { parent } : {}), ...(tags ? { tags } : {}), ...(sign ? { sign } : {}), ...(loop ? { loop } : {}) };
}

/** The object locked or let go (an unlocked one carries no mark at all). */
export function withLock<T extends SubspaceObject>(obj: T, on: boolean): T {
  const next: T = { ...obj, locked: true };
  if (!on) delete next.locked;
  return next;
}

const within = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** The poster on `part` of its wall (the first part carries no mark, as in older rooms). */
function onPart(o: WallObject, part: number): WallObject {
  const next = { ...o };
  if (part && !isFlatSurface(o.wallId)) next.part = part;
  else delete next.part;
  return next;
}

/**
 * The poster moved to another surface. Between two walls it goes to the part of the new side
 * nearest to where it hung, keeping its height and as much of its place along as fits.
 */
export function onSurface(obj: WallObject, wallId: SurfaceId, room: SubspaceData['room']): WallObject {
  const flatNow = isFlatSurface(obj.wallId);
  const flatNext = isFlatSurface(wallId);
  // Between a wall and the floor or ceiling the coordinates mean different things: start from the middle.
  if (flatNow !== flatNext) return onPart({ ...obj, wallId, local: { x: 0, y: flatNext ? 0 : Math.min(room.height - 1, 1.9) } }, 0);
  if (flatNext) return onPart({ ...obj, wallId }, 0);
  const at = surfacePoint(objectFrame(obj, room), obj.local.x, obj.local.y);
  const part = nearestPart(room, wallId as WallId, at.x, at.z);
  const half = (part.to - part.from) / 2;
  return onPart({ ...obj, wallId, local: { x: within(obj.local.x, -half, half), y: obj.local.y } }, part.index);
}

/** An object let back under the room's bounds: whatever stood outside moves to the nearest place inside. */
export function intoRoom(obj: ThingObject, room: SubspaceData['room']): ThingObject {
  const back = { ...obj };
  delete back.unbounded;
  if (back.kind !== 'wall') {
    const { x, y, z } = back.position;
    const p = nearestInside(room, x, z);
    return { ...back, position: { x: p.x, y: within(y, 0, room.height), z: p.z } };
  }
  const { x, y } = back.local;
  if (isFlatSurface(back.wallId)) {
    // Floor: local y = -z; ceiling: local y = z (see `surfaceFrame`).
    const sign = back.wallId === 'floor' ? -1 : 1;
    const p = nearestInside(room, x, sign * y);
    return { ...back, local: { x: p.x, y: sign * p.z } };
  }
  const half = objectFrame(back, room).length / 2;
  return { ...back, local: { x: within(x, -half, half), y: within(y, 0, room.height) } };
}

/**
 * The object's tags, typed with commas ("столик, у окна"). The text is kept as typed while the
 * field has focus; the tags themselves are cleaned up (trimmed, no repeats, at most a few).
 */
export function TagsField(props: { obj: SubspaceObject; set(o: SubspaceObject): void; game: GameSession }) {
  const { t } = useI18n();
  const { obj } = props;
  const objects = useRoomObjects(props.game);
  const known = useMemo(() => tagNames(objects), [objects]);
  const [draft, setDraft] = useState<string | null>(null);
  const list = useId();
  const field = useId();
  const apply = (text: string) => {
    const tags = [...new Set(text.split(',').map((s) => s.trim().slice(0, LIMITS.maxTag)).filter(Boolean))].slice(0, LIMITS.maxTags);
    const next: SubspaceObject = { ...obj, tags };
    if (!tags.length) delete next.tags;
    props.set(next);
  };
  // Suggestions finish the tag being typed: what came before the last comma stays.
  const head = (draft ?? '').includes(',') ? (draft ?? '').slice(0, (draft ?? '').lastIndexOf(',') + 1) + ' ' : '';
  return (
    <label className="field" htmlFor={field}>
      <span className="field-label">
        {t('field_tags')}
        <InfoTip id="tags" title={t('field_tags')} />
      </span>
      <input
        id={field}
        className="input"
        aria-label={t('field_tags')}
        list={list}
        value={draft ?? (obj.tags ?? []).join(', ')}
        placeholder={t('tagsPlaceholder')}
        maxLength={(LIMITS.maxTag + 2) * LIMITS.maxTags}
        onFocus={() => setDraft((obj.tags ?? []).join(', '))}
        onChange={(e) => {
          setDraft(e.target.value);
          apply(e.target.value);
        }}
        onBlur={() => setDraft(null)}
      />
      <datalist id={list}>
        {known.filter((k) => !(obj.tags ?? []).includes(k)).map((k) => (
          <option key={k} value={head + k} />
        ))}
      </datalist>
    </label>
  );
}

/** Applies a change to the latest version of an object (not a copy captured before an await). */
export type ObjectUpdate = (id: string, fn: (o: ThingObject) => ThingObject) => void;

/**
 * New artwork or a new frame split. The sprite is applied at once — the object never waits for
 * the hitbox — and an AUTO hitbox is fitted afterwards and added to whatever the object is then.
 */
async function applySprite(id: string, sprite: SpriteSheet, extra: Partial<ThingObject>, update: ObjectUpdate, assets: AssetStore): Promise<void> {
  update(id, (o) => ({ ...o, ...extra, sprite, hitbox: o.hitbox.mode === 'auto' ? { mode: 'auto', rects: [] } : o.hitbox }) as ThingObject);
  const rects = await computeAutoRects(assets, sprite);
  update(id, (o) => (o.hitbox.mode === 'auto' && o.sprite.assetId === sprite.assetId && o.sprite.frameCount === sprite.frameCount ? { ...o, hitbox: { mode: 'auto', rects } } : o));
}

/** One frame of an image split into `count` equal columns, or rows when vertical. */
function sliceSheet(width: number, height: number, count: number, vertical: boolean): { w: number; h: number } {
  return vertical ? { w: width, h: height / count } : { w: width / count, h: height };
}

/** The picture: upload, replace, drop; in the full editor also its frame split. */
function SpriteSection(props: { obj: ThingObject; update: ObjectUpdate; assets: AssetStore; full: boolean }) {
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

  /** `drawn`: frames drawn in the editor as a strip, taken as they are. */
  const uploadFile = async (file: File, drawn?: { frames: number; fps: number; pixelated: boolean }) => {
    setBusy(true);
    try {
      const info = await inspectImage(file);
      if (!info.ok) return setProblem(info.reason === 'tooBig' ? t('fileTooBig', { mb: Math.round(MAX_IMAGE_BYTES / 1048576) }) : t('imageUnreadable'));
      const meta = await assets.importFile(file, file.name, 'image');
      const animated = await isAnimatedGif(assets, meta.id);
      // A GIF animates by itself; anything else keeps the chosen frame split when it fits.
      const vertical = !!obj.sprite.vertical;
      const strip = drawn && drawn.frames > 1 ? drawn : null;
      const want = strip ? strip.frames : obj.sprite.frameCount;
      const count = animated ? 1 : checkObjectSheet(info.width, info.height, want, vertical).ok ? want : 1;
      const frame = sliceSheet(info.width, info.height, count, vertical);
      const sprite = { ...obj.sprite, assetId: meta.id, frameWidth: frame.w, frameHeight: frame.h, frameCount: count, ...(strip && count > 1 ? { fps: strip.fps } : {}), ...(drawn?.pixelated ? { pixelArt: true } : {}) };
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
      <DropZone className="row" kinds={['image']} disabled={busy} hint={t('dropImage')} onFiles={([f]) => void uploadFile(f!)} onReject={() => setProblem(t('imageUnreadable'))}>
        <div className="thumb">{url ? <img src={url} alt="" /> : <span />}</div>
        <div className="stack-sm grow">
          <span className="small field-label">
            {!obj.sprite.assetId ? t('noImage') : gif ? t('gifAnimated') : frames(obj.sprite.frameCount)}
            <InfoTip id="sprite" />
          </span>
          <div className="row-wrap">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void upload()}>
              {busy ? t('imageProcessing') : obj.sprite.assetId ? t('replaceImage') : t('uploadImage')}
            </Button>
            <DrawButton
              disabled={busy}
              base={{ assets, assetId: obj.sprite.assetId, sheet: { count: obj.sprite.frameCount, vertical: !!obj.sprite.vertical, fps: obj.sprite.fps } }}
              smallAs="file"
              animation={{ kind: 'sheet', vertical: !!obj.sprite.vertical }}
              onFile={(f, r) => void uploadFile(f, r)}
            />
            {obj.sprite.assetId && !busy && (
              <Button size="sm" variant="ghost" onClick={() => void applySprite(obj.id, { ...obj.sprite, assetId: null, frameCount: 1 }, {}, update, assets)}>
                {t('removeImage')}
              </Button>
            )}
          </div>
          <span className="tiny muted">{t('orDragHere')}</span>
        </div>
      </DropZone>
      {props.full && !gif && (
        <>
          <NumberField label={t('sheetFrames')} help="sheetFrames" value={obj.sprite.frameCount} min={1} max={MAX_SHEET_FRAMES} step={1} onChange={(v) => void reslice(Math.round(v), !!obj.sprite.vertical)} />
          <Toggle label={t('sheetVertical')} help="sheetVertical" checked={!!obj.sprite.vertical} onChange={(v) => void reslice(obj.sprite.frameCount, v)} />
        </>
      )}
      {problem && <Note tone="error">{problem}</Note>}
    </div>
  );
}

/**
 * Linked copies: "Сделать шаблоном" links the object with the copies "Поставить ещё" puts beside
 * it; an edit to any of them changes all; "Отвязать" makes it an ordinary object again.
 */
function LinkedRow(props: { obj: ThingObject; objects: readonly SubspaceObject[]; set(o: ThingObject): void; place(o: ThingObject): void }) {
  const { t } = useI18n();
  const { obj } = props;
  if (obj.temp) return null;
  if (!obj.link) {
    return (
      <div className="linked-row">
        <Button size="sm" title={t('linkMakeHint')} onClick={() => props.set(makeLinked(obj))}>
          <Icon name="link" /> {t('linkMake')}
        </Button>
        <InfoTip id="linked" />
      </div>
    );
  }
  const count = linkedWith(props.objects, obj).filter((o) => !o.temp).length + 1;
  const full = props.objects.length >= LIMITS.maxObjects;
  return (
    <div className="linked-row linked-on">
      <span className="small grow linked-count">
        <Icon name="link" /> {t('linkedCount', { n: count })}
        <InfoTip id="linked" />
      </span>
      <div className="row-wrap">
        <Button size="sm" disabled={full} onClick={() => props.place(anotherLinked(obj))}>
          + {t('linkPlace')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => props.set(unlinked(obj))}>
          {t('linkUnlink')}
        </Button>
      </div>
    </div>
  );
}

/** A plain group inside a tab: a small heading over its fields, no fold. */
function Group(props: { title: string; children: ReactNode; help?: HelpId }) {
  return (
    <div className="editor-group">
      <span className="editor-group-title field-label">
        {props.title}
        {props.help && <InfoTip id={props.help} title={props.title} />}
      </span>
      {props.children}
    </div>
  );
}

export type ObjectTab = 'look' | 'place' | 'behavior' | 'more' | 'npc';

/**
 * The tabs a mode shows; «Ещё» (hitbox, variables, tags, linked copies) is only in the full editor.
 * An NPC has two: «Сущность» (who it is, where it stands) and «Поведение».
 */
export const objectTabs = (mode: EditorMode, kind?: ThingObject['kind']): ObjectTab[] =>
  kind === 'npc' ? ['npc', 'behavior'] : mode === 'full' ? ['look', 'place', 'behavior', 'more'] : ['look', 'place', 'behavior'];

/** The Матия an NPC wears: picked from the owner's own, refreshed from it, named, sized, put down. */
function NpcResident(props: { obj: NpcObject; set(o: ThingObject): void; game: GameSession; assets: AssetStore; full: boolean; placing: boolean; place(): void }) {
  const { t } = useI18n();
  const { obj, set, full } = props;
  const matias = useStore(useApp().matias);
  const room = props.game.session.client.state.subspace.room;
  const worn = obj.npc.character;
  const source = matias.find((m) => m.id === worn.id) ?? null;
  const same = !!source && JSON.stringify(source) === JSON.stringify(worn);
  const wear = (m: CharacterData) => {
    // A name still the Матия's own follows the new one; a name of its own stays.
    const name = obj.name === worn.name ? m.name : obj.name;
    set({ ...obj, name, npc: { ...obj.npc, character: structuredClone(m) } });
  };
  const locked = !!obj.locked;
  return (
    <div className="stack-sm">
      <Group title={t('npcMatia')}>
        <div className="row npc-who">
          <MatiaAvatar character={worn} assets={props.assets} className="npc-avatar" />
          <div className="stack-sm grow" style={{ minWidth: 0 }}>
            {matias.length > 0 ? (
              <Select<string>
                label={t('npcPickMatia')}
                value={source ? source.id : ''}
                options={[...(source ? [] : [{ value: '', label: worn.name }]), ...matias.map((m) => ({ value: m.id, label: m.name }))]}
                onChange={(id) => {
                  const m = matias.find((c) => c.id === id);
                  if (m) wear(m);
                }}
              />
            ) : (
              <span className="tiny muted">{t('npcNoMatias')}</span>
            )}
            <div className="row">
              <Button size="sm" disabled={!source || same} onClick={() => source && wear(source)}>
                {t('npcRefresh')}
              </Button>
              <InfoTip id="npcRefresh" title={t('npcRefresh')} />
            </div>
          </div>
        </div>
      </Group>
      <Group title={t('section_basic')}>
        <TextField label={t('objectName')} help="objectName" value={obj.name} maxLength={40} onChange={(name) => set({ ...obj, name })} />
        <Toggle label={t('npcShowName')} checked={obj.npc.showName} onChange={(showName) => set({ ...obj, npc: { ...obj.npc, showName } })} />
        <Toggle label={t('npcIdle')} help="npcIdle" checked={obj.npc.idle} onChange={(idle) => set({ ...obj, npc: { ...obj.npc, idle } })} />
        <fieldset className="locked-fields stack-sm" disabled={locked} title={locked ? t('lockedNote') : undefined}>
          <Slider label={t('npcSize')} value={obj.scale} min={NPC_SCALE.min} max={NPC_SCALE.max} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(scale) => set({ ...obj, scale })} />
          <Slider label={t('tiltFB')} help="rotationXYZ" value={obj.tilt.x} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(x) => set({ ...obj, tilt: { ...obj.tilt, x } })} />
          <Slider label={t('tiltLR')} value={obj.tilt.z} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(z) => set({ ...obj, tilt: { ...obj.tilt, z } })} />
        </fieldset>
      </Group>
      <Group title={t('tabPlace')}>
        <fieldset className="locked-fields stack-sm" disabled={locked} title={locked ? t('lockedNote') : undefined}>
          <div className="row editor-place">
            <Button size="sm" className="grow" variant={props.placing ? 'accent' : 'default'} onClick={() => (props.placing ? props.game.setPlacing(null) : props.place())}>
              {props.placing ? t('placeHint') : t('placeByClick')}
            </Button>
            <InfoTip id="placeByClick" />
          </div>
          {full && (
            <div className="grid-2">
              <NumberField label="X" help="coords" value={obj.position.x} min={shapeOf(room).box.minX} max={shapeOf(room).box.maxX} step={0.05} onChange={(x) => set({ ...obj, position: { ...obj.position, x } })} />
              <NumberField label="Z" value={obj.position.z} min={shapeOf(room).box.minZ} max={shapeOf(room).box.maxZ} step={0.05} onChange={(z) => set({ ...obj, position: { ...obj.position, z } })} />
            </div>
          )}
        </fieldset>
      </Group>
    </div>
  );
}

export function ObjectTabs(props: {
  obj: ThingObject;
  tab: ObjectTab;
  mode: EditorMode;
  objects: readonly SubspaceObject[];
  set(o: ThingObject): void;
  update: ObjectUpdate;
  place(o: ThingObject): void;
  game: GameSession;
  assets: AssetStore;
  /** What the «Поведение» tab shows for rules (the simple editor puts its own card there). */
  rules?: ReactNode;
}) {
  const { t } = useI18n();
  const { obj, set, update, game, tab } = props;
  const full = props.mode === 'full';
  const editor = useStore(game.stores.editor);
  const room = game.session.client.state.subspace.room;
  // Staff (and nobody else) may let an object out past the room's walls, floor and ceiling.
  const role = useStore(useApp().backend)?.account.role;
  const staff = role === 'admin' || role === 'moderator';
  const free = staff && !!obj.unbounded;
  const W = LIMITS.worldCoord;
  // The room's bounding box (its cells, or the plain rectangle), and a poster's own stretch of wall.
  const box = shapeOf(room).box;
  const partHalf = obj.kind === 'wall' && !isFlatSurface(obj.wallId) ? objectFrame(obj, room).length / 2 : 0;
  const placingHere = editor.placing && editor.pickId === null;
  const cutout = obj.kind === 'wall' && !!obj.cutout;
  // A locked object keeps its place, turn and size: those fields are greyed out.
  const locked = !!obj.locked;

  // Where the open object stands: a dot in the air with a beam to the floor, or a ring on its surface;
  // and the zones its rules watch, on the floor around it.
  useCoordMarkers(game, [objectMarker(obj, obj.name), ...zoneMarkers(obj, objectFloorPosition(obj, room))]);

  const place = () => game.setPlacing((p) => {
    set(applyPlacement(obj, p));
    game.setPlacing(null);
  });

  if (tab === 'npc' && obj.kind === 'npc') {
    return <NpcResident obj={obj} set={set} game={game} assets={props.assets} full={full} placing={placingHere} place={place} />;
  }

  if (tab === 'look') {
    return (
      <div className="stack-sm">
        <BlinkieSection obj={obj} set={set} game={game} />
        {obj.kind === 'wall' && obj.cutout && <WindowSection obj={obj} set={set} update={update} assets={props.assets} />}
        <Group title={t('section_basic')}>
          <TextField label={t('objectName')} help="objectName" value={obj.name} maxLength={40} onChange={(name) => set({ ...obj, name })} />
          <SpriteSection obj={obj} update={update} assets={props.assets} full={full} />
          <fieldset className="locked-fields stack-sm" disabled={locked} title={locked ? t('lockedNote') : undefined}>
            {full && (
              <div className="grid-2">
                <NumberField label={`${t('size')} W`} help="size" value={obj.size.w} min={0.05} max={30} step={0.05} onChange={(w) => set({ ...obj, size: { ...obj.size, w } })} />
                <NumberField label={`${t('size')} H`} value={obj.size.h} min={0.05} max={30} step={0.05} onChange={(h) => set({ ...obj, size: { ...obj.size, h } })} />
              </div>
            )}
            <Slider label={full ? t('scale') : t('size')} help={full ? 'scale' : 'sizeSimple'} value={obj.scale} min={0.1} max={4} step={0.01} onChange={(scale) => set({ ...obj, scale })} />
          </fieldset>
          <Toggle label={t('flip')} help="flip" checked={obj.flipX} onChange={(flipX) => set({ ...obj, flipX })} />
          {full && obj.kind === 'spatial' && (
            <Select<BillboardMode>
              label={t('billboard')}
              help="billboard"
              value={obj.billboard}
              options={(['yaw', 'full', 'none'] as const).map((m) => ({ value: m, label: t(`billboard_${m}` as MessageKey) }))}
              onChange={(billboard) => set({ ...obj, billboard })}
            />
          )}
          {full && <Toggle label={t('pixelArt')} help="pixelArt" checked={obj.sprite.pixelArt} onChange={(pixelArt) => set({ ...obj, sprite: { ...obj.sprite, pixelArt } })} />}
          {full && (
            <Slider label={t('field_opacity')} help="opacity" value={obj.opacity ?? 1} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(opacity) => set({ ...obj, opacity })} />
          )}
          {full && (
            <>
              <Toggle label={t('animation')} help="animation" checked={obj.animation.playing} onChange={(playing) => set({ ...obj, animation: { ...obj.animation, playing } })} />
              {obj.sprite.frameCount > 1 && (
                <Slider label={t('fps')} help="fps" value={obj.sprite.fps} min={1} max={30} step={1} format={String} onChange={(fps) => set({ ...obj, sprite: { ...obj.sprite, fps } })} />
              )}
            </>
          )}
        </Group>
        {obj.kind === 'wall' && !obj.cutout && <WindowSection obj={obj} set={set} update={update} assets={props.assets} />}
        {!cutout && <GlowSection obj={obj} set={set} />}
        {!cutout && <SignSection obj={obj} set={set} assets={props.assets} />}
        <LoopSoundSection obj={obj} set={set} assets={props.assets} />
        {obj.kind === 'spatial' && <ShadowSection obj={obj} set={set} />}
        {full && <BoardSection obj={obj} set={set} game={game} />}
      </div>
    );
  }

  if (tab === 'place') {
    const turnFree = obj.kind === 'spatial' && obj.billboard === 'none';
    return (
      <div className="stack-sm">
        {locked && (
          <div className="group-note stack-sm">
            <span className="small">
              <Icon name="lock" /> {t('lockedNote')}
            </span>
            <div className="row-wrap">
              <Button size="sm" onClick={() => set(withLock(obj, false))}>
                <Icon name="unlock" /> {t('objectUnlock')}
              </Button>
            </div>
          </div>
        )}
        <fieldset className="locked-fields stack-sm" disabled={locked}>
          <div className="row editor-place">
            <Button size="sm" className="grow" variant={placingHere ? 'accent' : 'default'} onClick={() => (placingHere ? game.setPlacing(null) : place())}>
              {placingHere ? t('placeHint') : t('placeByClick')}
            </Button>
            <InfoTip id="placeByClick" />
          </div>
          {full && obj.kind !== 'npc' && (
            <div className="field">
              <span className="field-label">
                {t('objectType')}
                <InfoTip id="objectType" title={t('objectType')} />
              </span>
              <Segmented<'wall' | 'spatial'>
                value={obj.kind}
                onChange={(k) => {
                  if (k === obj.kind) return;
                  set(applyPlacement(obj, game.suggestPlacement(k), k === 'spatial'));
                }}
                options={[
                  { value: 'wall', label: t('kind_wall') },
                  { value: 'spatial', label: t('kind_spatial') },
                ]}
              />
            </div>
          )}
          {full &&
            (obj.kind === 'wall' ? (
              <>
                <Select<SurfaceId>
                  label={t('wall')}
                  help="wall"
                  value={obj.wallId}
                  options={SURFACE_IDS.map((w) => ({ value: w, label: t((isFlatSurface(w) ? `surface_${w}` : `wall_${w}`) as MessageKey) }))}
                  onChange={(wallId) => set(onSurface(obj, wallId, room))}
                />
                {!isFlatSurface(obj.wallId) && partCount(room, obj.wallId as WallId) > 1 && (
                  <Select<string>
                    label={t('wallPart')}
                    help="wallPart"
                    value={String(Math.min(obj.part ?? 0, partCount(room, obj.wallId as WallId) - 1))}
                    options={Array.from({ length: partCount(room, obj.wallId as WallId) }, (_, i) => ({ value: String(i), label: t('wallPartOf', { n: i + 1, total: partCount(room, obj.wallId as WallId) }) }))}
                    onChange={(v) => {
                      const part = Number(v);
                      const p = wallPart(room, obj.wallId as WallId, part);
                      const h = (p.to - p.from) / 2;
                      set(onPart({ ...obj, local: { ...obj.local, x: within(obj.local.x, -h, h) } }, part));
                    }}
                  />
                )}
                {isFlatSurface(obj.wallId) ? (
                  <div className="grid-2">
                    <NumberField label={t('flatAcross')} help="wallCoords" value={obj.local.x} min={free ? -W : box.minX} max={free ? W : box.maxX} step={0.05} onChange={(x) => set({ ...obj, local: { ...obj.local, x } })} />
                    {/* Floor: local y runs north (-z); ceiling: south (+z). */}
                    <NumberField label={t('flatDeep')} value={obj.local.y} min={free ? -W : obj.wallId === 'floor' ? -box.maxZ : box.minZ} max={free ? W : obj.wallId === 'floor' ? -box.minZ : box.maxZ} step={0.05} onChange={(y) => set({ ...obj, local: { ...obj.local, y } })} />
                  </div>
                ) : (
                  <div className="grid-2">
                    <NumberField label={t('alongWall')} help="wallCoords" value={obj.local.x} min={free ? -W : -partHalf} max={free ? W : partHalf} step={0.05} onChange={(x) => set({ ...obj, local: { ...obj.local, x } })} />
                    <NumberField label={t('heightOnWall')} value={obj.local.y} min={free ? -W : 0} max={free ? W : room.height} step={0.05} onChange={(y) => set({ ...obj, local: { ...obj.local, y } })} />
                  </div>
                )}
                <Slider label={t('depthOffset')} help="depthOffset" value={obj.depthOffset} min={0} max={1} step={0.01} onChange={(depthOffset) => set({ ...obj, depthOffset })} />
              </>
            ) : (
              <div className="grid-3">
                <NumberField label="X" help="coords" value={obj.position.x} min={free ? -W : box.minX} max={free ? W : box.maxX} step={0.05} onChange={(x) => set({ ...obj, position: { ...obj.position, x } })} />
                <NumberField label="Y" value={obj.position.y} min={free ? -W : 0} max={free ? W : room.height} step={0.05} onChange={(y) => set({ ...obj, position: { ...obj.position, y } })} />
                <NumberField label="Z" value={obj.position.z} min={free ? -W : box.minZ} max={free ? W : box.maxZ} step={0.05} onChange={(z) => set({ ...obj, position: { ...obj.position, z } })} />
              </div>
            ))}
          {obj.kind === 'wall' ? (
            // A poster: the turn in its plane, and two ways to lean out of the surface.
            <>
              <Slider label={t('rotation')} help="rotationXYZ" value={obj.rotation} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(rotation) => set({ ...obj, rotation })} />
              <Slider label={t('tiltWallTop')} value={obj.tilt?.x ?? 0} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(x) => set({ ...obj, tilt: { x, y: obj.tilt?.y ?? 0 } })} />
              <Slider label={t('tiltWallSide')} value={obj.tilt?.y ?? 0} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(y) => set({ ...obj, tilt: { x: obj.tilt?.x ?? 0, y } })} />
            </>
          ) : full && turnFree ? (
            <>
              <Slider label={t('rotationX')} help="rotationXYZ" value={obj.tilt.x} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(x) => set({ ...obj, tilt: { ...obj.tilt, x } })} />
              <Slider label={t('rotationY')} value={obj.rotation} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(rotation) => set({ ...obj, rotation })} />
              <Slider label={t('rotationZ')} value={obj.tilt.z} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(z) => set({ ...obj, tilt: { ...obj.tilt, z } })} />
            </>
          ) : (
            // Simple words, in both editors: the turn (around y, or in the picture's plane for what faces the camera) and two tips.
            <>
              <Slider label={t('rotation')} help="rotationXYZ" value={obj.rotation} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(rotation) => set({ ...obj, rotation })} />
              <Slider label={t('tiltFB')} value={obj.tilt.x} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(x) => set({ ...obj, tilt: { ...obj.tilt, x } })} />
              <Slider label={t('tiltLR')} value={obj.tilt.z} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(z) => set({ ...obj, tilt: { ...obj.tilt, z } })} />
            </>
          )}
          {full && (
            <PivotPicker
              label={obj.kind === 'spatial' ? t('anchorPoint') : t('pivotPoint')}
              hint={obj.kind === 'spatial' ? t('anchorPointHint') : t('pivotPointHint')}
              value={obj.kind !== 'wall' ? obj.anchor : (obj.pivot ?? { x: 0.5, y: 0.5 })}
              onChange={(v) => set(withAnchor(obj, v))}
            />
          )}
          {full && staff && (
            <>
              <Toggle label={t('unbounded')} help="unbounded" checked={!!obj.unbounded} onChange={(on) => set(on ? { ...obj, unbounded: true } : intoRoom(obj, room))} />
            </>
          )}
        </fieldset>
      </div>
    );
  }

  if (tab === 'behavior') {
    return (
      <div className="stack-sm">
        <Group title={t('section_behavior')}>
          <Toggle label={t('visible')} help="visible" checked={obj.visible} onChange={(visible) => set({ ...obj, visible })} />
          <Toggle label={t('locked')} help="locked" checked={locked} onChange={(on) => set(withLock(obj, on))} />
          {full && <Toggle label={t('enabled')} help="enabled" checked={obj.enabled} onChange={(enabled) => set({ ...obj, enabled })} />}
          {obj.kind === 'spatial' && (
            <>
              <Toggle label={t('collision')} help="collision" checked={obj.collision.enabled} onChange={(enabled) => set({ ...obj, collision: { ...obj.collision, enabled } })} />
              {full && obj.collision.enabled && (
                <div className="grid-2">
                  {obj.hitbox.mode === 'sprite' && !obj.collision.shapes && (
                    <NumberField label={`${t('collisionSize')} W`} value={obj.collision.width} min={0.05} max={20} step={0.05} onChange={(width) => set({ ...obj, collision: { ...obj.collision, width } })} />
                  )}
                  {!obj.collision.shapes && (
                    <NumberField label={t('collisionDepth')} help="collisionDepth" value={obj.collision.depth} min={0.05} max={20} step={0.05} onChange={(depth) => set({ ...obj, collision: { ...obj.collision, depth } })} />
                  )}
                </div>
              )}
              {full && obj.collision.enabled && <ColliderShapes obj={obj} set={set} />}
              {full && (
                <Toggle
                  label={t('pushable')}
                  help="pushable"
                  checked={!!obj.push}
                  onChange={(on) => {
                    const next: ThingObject = { ...obj, ...(on ? { push: { weight: 'light' as const } } : {}) };
                    if (!on) delete next.push;
                    set(next);
                  }}
                />
              )}
              {full && obj.push && (
                <Segmented<'light' | 'heavy'>
                  value={obj.push.weight}
                  onChange={(weight) => set({ ...obj, push: { weight } })}
                  options={[
                    { value: 'light', label: t('push_light') },
                    { value: 'heavy', label: t('push_heavy') },
                  ]}
                />
              )}
            </>
          )}
        </Group>
        {obj.kind === 'npc' && full && (
          <Group title={t('npcLogic')}>
            <div className="row-wrap">
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  npcLogicTab.set('states');
                  openLogic(null);
                }}
              >
                {t('npcLogicOpen')}
              </Button>
            </div>
          </Group>
        )}
        {/* An NPC's rules are in its logic window («Правила»): here only when it has any. */}
        {!(obj.kind === 'npc' && full && !obj.rules.length) && (
        <Group title={obj.kind === 'npc' && !full ? t('npcActivity') : t('section_interaction')} help={obj.kind === 'npc' && !full ? 'npcActivity' : 'rules'}>
          {props.rules ?? (
            <RuleSummary
              rules={obj.rules}
              game={game}
              onOpen={(ruleId) => {
                if (obj.kind === 'npc') npcLogicTab.set('rules');
                openLogic(ruleId);
              }}
            />
          )}
        </Group>
        )}
        {obj.kind === 'npc' && full && (
          <>
            <TagsField obj={obj} set={set} game={game} />
            <VariablesSection obj={obj} set={set} game={game} />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="stack-sm">
      <TagsField obj={obj} set={set} game={game} />
      <LinkedRow obj={obj} objects={props.objects} set={set} place={props.place} />
      <Section title={t('section_hitbox')} help="hitbox">
        <HitboxEditor obj={obj} set={set} update={update} assets={props.assets} />
      </Section>
      <VariablesSection obj={obj} set={set} game={game} />
    </div>
  );
}
