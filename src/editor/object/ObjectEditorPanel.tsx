import { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_ASSET_BYTES, MAX_SHEET_FRAMES } from '../../config/character';
import type { GameSession, Placement } from '../../game/GameSession';
import { useI18n, type MessageKey } from '../../i18n';
import { createSpatialObject, createWallObject, duplicateObject } from '../../model/subspace';
import type { AssetStore } from '../../storage/AssetStore';
import type { BillboardMode, SpatialObject, SubspaceObject, WallId, WallObject } from '../../types/subspace';
import { WALL_IDS } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import { Button, Note, NumberField, Section, Select, Segmented, Slider, TextField, Toggle } from '../../ui/primitives/controls';
import { pickFile } from '../../utils/download';
import { debounce } from '../../utils/timing';
import { checkObjectSheet, inspectImage } from '../imageValidation';
import { useAssetUrl } from '../useAssetUrl';
import { RuleBuilder } from './RuleBuilder';

/** Owner edits are streamed to the authority at most this often while dragging sliders. */
const SEND_DEBOUNCE_MS = 90;
/** Remote echoes of our own edits are ignored for this long so inputs don't jump. */
const LOCAL_EDIT_GRACE_MS = 600;

function applyPlacement(obj: SubspaceObject, p: Placement): SubspaceObject {
  if (p.kind === 'wall') {
    const base: WallObject =
      obj.kind === 'wall' ? obj : { ...createWallObject(obj.name, p.wallId, 0, 0), ...pickCommon(obj), id: obj.id };
    return { ...base, wallId: p.wallId, local: { x: p.x, y: p.y } };
  }
  const base: SpatialObject = obj.kind === 'spatial' ? obj : { ...createSpatialObject(obj.name, 0, 0), ...pickCommon(obj), id: obj.id };
  return { ...base, position: { ...base.position, x: p.x, z: p.z } };
}

function pickCommon(o: SubspaceObject) {
  const { name, sprite, size, scale, flipX, rotation, visible, enabled, animation, rules, localVars } = o;
  return { name, sprite, size, scale, flipX, rotation, visible, enabled, animation, rules, localVars };
}

function SpriteSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void; assets: AssetStore }) {
  const { t, frames } = useI18n();
  const { obj, set, assets } = props;
  const url = useAssetUrl(assets, obj.sprite.assetId);
  const [problem, setProblem] = useState<string | null>(null);
  const [count, setCount] = useState(obj.sprite.frameCount);

  const upload = async () => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (!file) return;
    const info = await inspectImage(file);
    if (!info.ok) return setProblem(info.reason === 'tooBig' ? t('fileTooBig', { mb: Math.round(MAX_ASSET_BYTES / 1048576) }) : t('imageUnreadable'));
    const check = checkObjectSheet(info.width, info.height, count);
    if (!check.ok) return setProblem(t('imageWrongSize', { w: `${info.width}/${count}`, h: info.height, iw: info.width, ih: info.height }));
    const meta = await assets.importFile(file, file.name, 'image');
    const fw = info.width / count;
    // Keep the chosen height, derive the width from the image's proportions.
    set({ ...obj, sprite: { ...obj.sprite, assetId: meta.id, frameWidth: fw, frameHeight: info.height, frameCount: count }, size: { w: Number(((obj.size.h * fw) / info.height).toFixed(3)), h: obj.size.h } });
    setProblem(null);
  };

  return (
    <div className="stack-sm">
      <span className="h3">{t('sprite')}</span>
      <div className="row">
        <div className="thumb">{url ? <img src={url} alt="" /> : <span />}</div>
        <div className="stack-sm grow">
          <span className="small">{obj.sprite.assetId ? frames(obj.sprite.frameCount) : t('noImage')}</span>
          <div className="row-wrap">
            <Button size="sm" variant="primary" onClick={() => void upload()}>
              {obj.sprite.assetId ? t('replaceImage') : t('uploadImage')}
            </Button>
            {obj.sprite.assetId && (
              <Button size="sm" variant="ghost" onClick={() => set({ ...obj, sprite: { ...obj.sprite, assetId: null, frameCount: 1 } })}>
                {t('removeImage')}
              </Button>
            )}
          </div>
        </div>
      </div>
      <NumberField label={t('sheetFrames')} value={count} min={1} max={MAX_SHEET_FRAMES} step={1} onChange={(v) => setCount(Math.round(v))} />
      {problem && <Note tone="error">{problem}</Note>}
    </div>
  );
}

function ObjectForm(props: { obj: SubspaceObject; set(o: SubspaceObject): void; game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const { obj, set, game } = props;
  const editor = useStore(game.stores.editor);
  const room = game.session.client.state.subspace.room;

  const place = () => game.setPlacing((p) => {
    set(applyPlacement(obj, p));
    game.setPlacing(null);
  });

  return (
    <div className="stack-sm">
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
        <SpriteSection obj={obj} set={set} assets={props.assets} />
        <div className="grid-2">
          <NumberField label={`${t('size')} W`} value={obj.size.w} min={0.05} max={30} step={0.05} onChange={(w) => set({ ...obj, size: { ...obj.size, w } })} />
          <NumberField label={`${t('size')} H`} value={obj.size.h} min={0.05} max={30} step={0.05} onChange={(h) => set({ ...obj, size: { ...obj.size, h } })} />
        </div>
        <Slider label={t('scale')} value={obj.scale} min={0.1} max={4} step={0.01} onChange={(scale) => set({ ...obj, scale })} />
        <Slider label={t('rotation')} value={obj.rotation} min={-180} max={180} step={1} format={(v) => `${v}°`} onChange={(rotation) => set({ ...obj, rotation })} />
        <Toggle label={t('flip')} checked={obj.flipX} onChange={(flipX) => set({ ...obj, flipX })} />
        <Toggle label={t('pixelArt')} checked={obj.sprite.pixelArt} onChange={(pixelArt) => set({ ...obj, sprite: { ...obj.sprite, pixelArt } })} />
      </Section>

      <Section title={t('section_position')} defaultOpen>
        <Button size="sm" variant={editor.placing ? 'accent' : 'default'} onClick={() => (editor.placing ? game.setPlacing(null) : place())}>
          {editor.placing ? t('placeHint') : t('placeByClick')}
        </Button>
        {obj.kind === 'wall' ? (
          <>
            <Select<WallId>
              label={t('wall')}
              value={obj.wallId}
              options={WALL_IDS.map((w) => ({ value: w, label: t(`wall_${w}` as MessageKey) }))}
              onChange={(wallId) => set({ ...obj, wallId })}
            />
            <div className="grid-2">
              <NumberField label={t('alongWall')} value={obj.local.x} min={-30} max={30} step={0.05} onChange={(x) => set({ ...obj, local: { ...obj.local, x } })} />
              <NumberField label={t('heightOnWall')} value={obj.local.y} min={0} max={room.height} step={0.05} onChange={(y) => set({ ...obj, local: { ...obj.local, y } })} />
            </div>
            <Slider label={t('depthOffset')} value={obj.depthOffset} min={0} max={1} step={0.01} onChange={(depthOffset) => set({ ...obj, depthOffset })} />
          </>
        ) : (
          <>
            <div className="grid-3">
              <NumberField label="X" value={obj.position.x} min={-room.width / 2} max={room.width / 2} step={0.05} onChange={(x) => set({ ...obj, position: { ...obj.position, x } })} />
              <NumberField label="Y" value={obj.position.y} min={0} max={room.height} step={0.05} onChange={(y) => set({ ...obj, position: { ...obj.position, y } })} />
              <NumberField label="Z" value={obj.position.z} min={-room.depth / 2} max={room.depth / 2} step={0.05} onChange={(z) => set({ ...obj, position: { ...obj.position, z } })} />
            </div>
            <Slider label={t('anchorY')} value={obj.anchor.y} min={0} max={1} step={0.01} onChange={(y) => set({ ...obj, anchor: { ...obj.anchor, y } })} />
          </>
        )}
      </Section>

      <Section title={t('section_behavior')}>
        <Toggle label={t('visible')} checked={obj.visible} onChange={(visible) => set({ ...obj, visible })} />
        <Toggle label={t('enabled')} checked={obj.enabled} onChange={(enabled) => set({ ...obj, enabled })} />
        <Toggle label={t('animation')} checked={obj.animation.playing} onChange={(playing) => set({ ...obj, animation: { ...obj.animation, playing } })} />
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
                <NumberField label={`${t('collisionSize')} W`} value={obj.collision.width} min={0.05} max={20} step={0.05} onChange={(width) => set({ ...obj, collision: { ...obj.collision, width } })} />
                <NumberField label={`${t('collisionSize')} D`} value={obj.collision.depth} min={0.05} max={20} step={0.05} onChange={(depth) => set({ ...obj, collision: { ...obj.collision, depth } })} />
              </div>
            )}
          </>
        )}
      </Section>

      <Section title={t('section_interaction')} right={obj.rules.length ? <span className="tiny muted">{obj.rules.length}</span> : undefined}>
        <RuleBuilder rules={obj.rules} onChange={(rules) => set({ ...obj, rules })} assets={props.assets} />
      </Section>
    </div>
  );
}

/**
 * Object editor mode: the camera has pulled back, Матия stays in the world. Create wall or
 * spatial objects, pick them by clicking, tweak them in grouped, collapsible sections.
 */
export function ObjectEditorPanel(props: { game: GameSession; assets: AssetStore; startWith: 'choose' | 'list'; onDone(): void }) {
  const { t } = useI18n();
  const { game } = props;
  const client = game.session.client;
  const editor = useStore(game.stores.editor);
  const [choosing, setChoosing] = useState(props.startWith === 'choose');
  const [draft, setDraft] = useState<SubspaceObject | null>(null);
  const [objects, setObjects] = useState(() => client.state.subspace.objects);
  const lastLocalEdit = useRef(0);
  const send = useMemo(() => debounce((o: SubspaceObject) => client.updateObject(o), SEND_DEBOUNCE_MS), [client]);

  useEffect(() => {
    const sync = () => setObjects(client.state.subspace.objects);
    const a = client.state.events.on('op', sync);
    const b = client.state.events.on('reset', sync);
    return () => {
      a();
      b();
      send.flush();
    };
  }, [client, send]);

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

  const set = (o: SubspaceObject) => {
    lastLocalEdit.current = Date.now();
    setDraft(o);
    send(o);
  };

  const create = (kind: 'wall' | 'spatial') => {
    const p = game.suggestPlacement(kind);
    const obj =
      p.kind === 'wall'
        ? createWallObject(t('newPoster'), p.wallId, p.x, p.y)
        : createSpatialObject(t('newObject'), p.x, p.z);
    client.createObject(obj);
    setChoosing(false);
    // The authority confirms asynchronously; select as soon as the object exists.
    const off = client.state.events.on('op', ({ op }) => {
      if (op.op === 'objectCreate' && op.object.id === obj.id) {
        off();
        game.select(obj.id);
      }
    });
  };

  return (
    <aside className="object-panel card float-in">
      <div className="row">
        <h2 className="h2 grow" style={{ fontSize: 17 }}>
          {choosing ? t('chooseObjectKind') : t('objectsList')}
        </h2>
        <Button variant="primary" onClick={props.onDone}>
          {t('done')}
        </Button>
      </div>

      {choosing ? (
        <div className="stack stagger">
          {(['wall', 'spatial'] as const).map((k) => (
            <button key={k} type="button" className="profile-card" onClick={() => create(k)}>
              <strong>{t(`kind_${k}`)}</strong>
              <span className="small muted">{t(`kind_${k}Hint`)}</span>
            </button>
          ))}
          {objects.length > 0 && (
            <Button variant="ghost" onClick={() => setChoosing(false)}>
              {t('back')}
            </Button>
          )}
        </div>
      ) : (
        <div className="stack scroll" style={{ minHeight: 0, flex: 1 }}>
          <div className="stack-sm">
            {objects.length === 0 && <span className="small muted">{t('noObjects')}</span>}
            {objects.map((o) => (
              <button key={o.id} type="button" className="object-list-item" aria-pressed={o.id === editor.selectedId} onClick={() => game.select(o.id)}>
                <span className="dot" style={{ background: o.visible ? 'var(--accent)' : 'var(--line-strong)' }} />
                <span className="grow">{o.name}</span>
                <span className="tiny muted">{t(`kind_${o.kind}`)}</span>
              </button>
            ))}
            <div className="row-wrap">
              <Button size="sm" onClick={() => setChoosing(true)}>
                + {t('addObject')}
              </Button>
              {!draft && objects.length > 0 && <span className="tiny muted">{t('selectHint')}</span>}
            </div>
          </div>
          {draft && (
            <div className="stack-sm float-in" key={draft.id}>
              <hr className="divider" />
              <ObjectForm obj={draft} set={set} game={game} assets={props.assets} />
              <div className="row-wrap">
                <Button size="sm" onClick={() => client.createObject(duplicateObject(draft))}>
                  {t('duplicate')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="btn-quiet-danger"
                  onClick={() => {
                    client.deleteObject(draft.id);
                    game.select(null);
                  }}
                >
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
