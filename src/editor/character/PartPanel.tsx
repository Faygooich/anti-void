import { useEffect, useRef, useState } from 'react';
import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE, MAX_SHEET_FRAMES, PART_PIXEL_LIMITS, PART_TILT_MAX, PART_SCALE_RANGE, SHEET_FPS_RANGE, ANCHOR_RANGE, UNLOCKED_ANCHOR_RANGE, UNLOCKED_OFFSET_PX, UNLOCKED_PART_SCALE_RANGE } from '../../config/character';
import { clampedPartOffset, partOffsetLimit } from '../../game/character/layout';
import { useI18n, type MessageKey } from '../../i18n';
import { SKELETON, SYMMETRIC_PARTS } from '../../model/skeleton';
import type { AssetStore } from '../../storage/AssetStore';
import type { SpriteSheet } from '../../types/assets';
import type { BodyPartData, BodyPartId, CharacterData, FrameState } from '../../types/character';
import { FRAME_STATES } from '../../types/character';
import { DropZone } from '../../ui/dnd';
import { DrawButton } from '../../ui/drawing/DrawDialog';
import { Button, Note, NumberField, Section, Slider, Toggle } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { pickFile } from '../../utils/download';
import { checkSheet, inspectImage, shrinkToLimit } from '../imageValidation';
import { cropPartImage, pictureTurn, turnPartImage, type ImageOpResult } from './imageOps';
import { useAssetUrl } from '../useAssetUrl';

export type CharacterUpdate = (fn: (c: CharacterData) => CharacterData) => void;

type UploadProblem =
  | { reason: 'wrongSize' | 'tooManyFrames'; width: number; height: number; file: File }
  | { reason: 'noSplit'; vertical: boolean }
  | { reason: 'unreadable' | 'tooBig' | 'tooLarge' };

function parseFrames(text: string): number[] {
  return text
    .split(/[,\s]+/)
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < MAX_SHEET_FRAMES);
}

/** Frame list typed as "0, 1, 2" — parsed when the field loses focus, so commas can be typed. */
function FramesField(props: { label: string; value: number[]; placeholder: string; onCommit(list: number[]): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        className="input"
        value={draft ?? props.value.join(', ')}
        placeholder={props.placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null) props.onCommit(parseFrames(draft));
          setDraft(null);
        }}
      />
    </label>
  );
}

/** Settings of one body part: pixel size, image upload with validation, mirroring, fine tuning. */
export function PartPanel(props: { character: CharacterData; partId: BodyPartId; update: CharacterUpdate; assets: AssetStore }) {
  const { t, frames } = useI18n();
  const { character, partId, update, assets } = props;
  const part = character.parts[partId];
  const bone = SKELETON[partId];
  const mirrored = part.mirrorOf !== null;
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [opProblem, setOpProblem] = useState<Extract<ImageOpResult, { ok: false }>['reason'] | null>(null);
  const [turnDraft, setTurnDraft] = useState<number | null>(null);
  const turnTimer = useRef(0);
  const turnSeq = useRef(0);
  const latest = useRef(part);
  latest.current = part;
  useEffect(() => () => clearTimeout(turnTimer.current), []);
  const thumb = useAssetUrl(assets, part.sprite.assetId);

  const setPart = (patch: Partial<BodyPartData>) =>
    update((c) => ({ ...c, parts: { ...c.parts, [partId]: { ...c.parts[partId], ...patch } } }));

  /** The picture follows the slider a moment after it stops, always turned from the original. */
  const turnTo = (degrees: number) => {
    setTurnDraft(degrees);
    clearTimeout(turnTimer.current);
    turnTimer.current = window.setTimeout(async () => {
      const seq = ++turnSeq.current;
      const r = await turnPartImage(assets, latest.current, degrees);
      if (seq !== turnSeq.current) return;
      setTurnDraft(null);
      if (!r.ok) return setOpProblem(r.reason);
      setOpProblem(null);
      setPart(r.patch);
    }, 150);
  };
  const setSprite = (patch: Partial<SpriteSheet>) =>
    update((c) => ({ ...c, parts: { ...c.parts, [partId]: { ...c.parts[partId], sprite: { ...c.parts[partId].sprite, ...patch } } } }));

  const setMirror = (on: boolean) =>
    update((c) => {
      const pair = bone.pair;
      if (!pair) return c;
      const parts = { ...c.parts, [partId]: { ...c.parts[partId], mirrorOf: on ? pair : null } };
      // Two parts mirroring each other would have no image at all.
      if (on && parts[pair].mirrorOf === partId) parts[pair] = { ...parts[pair], mirrorOf: null };
      return { ...c, parts };
    });

  const accept = async (file: File, frameW: number, frameH: number, count: number) => {
    const meta = await assets.importFile(file, file.name, 'image');
    // A picture drawn at another resolution keeps the part's size in the room: the world size is
    // pixels × scale, so a 2× body would otherwise come out twice as big next to the head.
    const old = part.sprite;
    const range = character.unlocked ? UNLOCKED_PART_SCALE_RANGE : PART_SCALE_RANGE;
    const keep = Math.min(old.frameWidth / frameW, old.frameHeight / frameH);
    const scale = frameW === old.frameWidth && frameH === old.frameHeight ? part.scale : Math.min(range.max, Math.max(range.min, part.scale * keep));
    update((c) => ({
      ...c,
      parts: { ...c.parts, [partId]: { ...c.parts[partId], scale, sprite: { ...c.parts[partId].sprite, assetId: meta.id, frameWidth: frameW, frameHeight: frameH, frameCount: count } } },
    }));
    setProblem(null);
  };

  const upload = async () => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (file) await uploadFile(file);
  };

  /** `drawn`: the frame size of a drawing from the editor (its canvas may differ from the part's frame). */
  const uploadFile = async (picked: File, drawn?: { w: number; h: number }) => {
    setBusy(true);
    try {
      // Bigger than the editor's limit: shrunk to it by the longer side instead of refused.
      const file = await shrinkToLimit(picked, PART_PIXEL_LIMITS.max);
      const info = await inspectImage(file);
      if (!info.ok) return setProblem({ reason: info.reason });
      const fw = drawn?.w ?? part.sprite.frameWidth;
      const fh = drawn?.h ?? part.sprite.frameHeight;
      const check = checkSheet(info.width, info.height, fw, fh, !!part.sprite.vertical);
      if (!check.ok) return setProblem(check.reason === 'wrongSize' || check.reason === 'tooManyFrames' ? { reason: check.reason, width: info.width, height: info.height, file } : { reason: 'unreadable' });
      await accept(file, fw, fh, check.frames);
    } finally {
      setBusy(false);
    }
  };

  /** Frames side by side or top to bottom: the current image is re-split at once if it fits. */
  const setVertical = async (vertical: boolean) => {
    const meta = part.sprite.assetId ? await assets.getMeta(part.sprite.assetId) : null;
    if (!meta || !meta.width) return setSprite({ vertical });
    const check = checkSheet(meta.width, meta.height, part.sprite.frameWidth, part.sprite.frameHeight, vertical);
    if (!check.ok) return setProblem({ reason: 'noSplit', vertical });
    setProblem(null);
    setSprite({ vertical, frameCount: check.frames });
  };

  /** Turning or cropping writes a new picture; the part keeps its place. */
  const runOp = async (op: () => Promise<ImageOpResult>) => {
    setBusy(true);
    try {
      const r = await op();
      if (!r.ok) return setOpProblem(r.reason);
      setOpProblem(null);
      setProblem(null);
      setPart(r.patch);
    } finally {
      setBusy(false);
    }
  };

  const opText = (reason: NonNullable<typeof opProblem>): string => {
    switch (reason) {
      case 'gif':
        return t('imageOpGif');
      case 'empty':
        return t('imageOpEmpty');
      case 'nothingToCrop':
        return t('imageOpNothing');
      case 'tooLarge':
        return t('imageTooLarge', { max: MAX_IMAGE_SIDE });
      case 'unreadable':
        return t('imageUnreadable');
    }
  };

  const problemText = (p: UploadProblem): string => {
    switch (p.reason) {
      case 'wrongSize':
        return t(part.sprite.vertical ? 'imageWrongSizeV' : 'imageWrongSize', { w: part.sprite.frameWidth, h: part.sprite.frameHeight, iw: p.width, ih: p.height });
      case 'noSplit':
        return t(p.vertical ? 'sheetNoSplitV' : 'sheetNoSplitH', { w: part.sprite.frameWidth, h: part.sprite.frameHeight });
      case 'tooManyFrames':
        return t('tooManyFrames', { max: MAX_SHEET_FRAMES });
      case 'tooBig':
        return t('fileTooBig', { mb: Math.round(MAX_IMAGE_BYTES / 1024 / 1024) });
      case 'tooLarge':
        return t('imageTooLarge', { max: MAX_IMAGE_SIDE });
      case 'unreadable':
        return t('imageUnreadable');
    }
  };

  const mirrorKey = `mirror_${partId}` as MessageKey;
  const open = !!character.unlocked;
  const offsetLimit = open ? { x: UNLOCKED_OFFSET_PX, y: UNLOCKED_OFFSET_PX } : partOffsetLimit(character, partId);
  const offset = clampedPartOffset(character, partId);
  const scaleRange = open ? UNLOCKED_PART_SCALE_RANGE : PART_SCALE_RANGE;
  const anchorRange = open ? UNLOCKED_ANCHOR_RANGE : ANCHOR_RANGE;
  const pivot = part.pivot ?? part.anchor;
  const px = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)} px`;

  return (
    <div className="stack">
      <div className="row">
        <h3 className="h2 grow">
          {t(`part_${partId}` as MessageKey)}
        </h3>
      </div>

      {partId === 'tail' && <Toggle label={t('hasTail')} checked={part.enabled} onChange={(v) => setPart({ enabled: v })} />}
      {partId === 'hat' && <Toggle label={t('hasHat')} checked={part.enabled} onChange={(v) => setPart({ enabled: v })} />}
      {partId !== 'tail' && partId !== 'hat' && (
        <div className="stack-sm">
          <Toggle label={t('partShown')} checked={part.enabled} onChange={(v) => setPart({ enabled: v })} />
          {!part.enabled && <span className="tiny muted">{t('partShownHint')}</span>}
        </div>
      )}

      {SYMMETRIC_PARTS.includes(partId) && bone.pair && (
        <div className="stack-sm">
          <Toggle label={t(mirrorKey)} help={['mirrorHint']} checked={mirrored} onChange={setMirror} />
        </div>
      )}

      {mirrored ? (
        <Note tone="calm">{t('mirrored', { part: t(`part_${part.mirrorOf!}` as MessageKey) })}</Note>
      ) : (
        <>
          <div className="stack-sm">
            <span className="h3 field-label">
              {t('imageSize')}
              <InfoTip id={['imageSizeHint']} title={t('imageSize')} />
            </span>
            <div className="row">
              <NumberField label={t('width')} value={part.sprite.frameWidth} min={PART_PIXEL_LIMITS.min} max={PART_PIXEL_LIMITS.max} step={1} onChange={(v) => setSprite({ frameWidth: Math.round(v) })} />
              <span className="muted" style={{ marginTop: 18 }}>
                ×
              </span>
              <NumberField label={t('height')} value={part.sprite.frameHeight} min={PART_PIXEL_LIMITS.min} max={PART_PIXEL_LIMITS.max} step={1} onChange={(v) => setSprite({ frameHeight: Math.round(v) })} />
              <span className="muted small" style={{ marginTop: 18 }}>
                px
              </span>
            </div>
          </div>

          <DropZone className="row" kinds={['image']} disabled={busy} hint={t('dropImage')} onFiles={([f]) => void uploadFile(f!)} onReject={() => setProblem({ reason: 'unreadable' })}>
            <div className="thumb" aria-hidden>
              {thumb ? <img src={thumb} alt="" /> : <span />}
            </div>
            <div className="stack-sm grow">
              <span className="small">{part.sprite.assetId ? t('framesCount', { count: frames(part.sprite.frameCount) }) : t('noImage')}</span>
              <div className="row-wrap">
                <Button size="sm" variant="primary" disabled={busy} onClick={() => void upload()}>
                  {part.sprite.assetId ? t('replaceImage') : t('uploadImage')}
                </Button>
                <DrawButton
                  disabled={busy}
                  fixed={{ w: part.sprite.frameWidth, h: part.sprite.frameHeight }}
                  canvasMax={PART_PIXEL_LIMITS.max}
                  smallAs="file"
                  animation={{ kind: 'sheet', vertical: !!part.sprite.vertical }}
                  base={{ assets, assetId: part.sprite.assetId, sheet: { count: part.sprite.frameCount, vertical: !!part.sprite.vertical, fps: part.sprite.fps } }}
                  onFile={(f, r) =>
                    void uploadFile(f, { w: r.width, h: r.height }).then(() =>
                      setSprite({
                        ...(r.frames > 1 ? { fps: Math.min(SHEET_FPS_RANGE.max, Math.max(SHEET_FPS_RANGE.min, r.fps)) } : {}),
                        ...(r.pixelated ? { pixelArt: true } : {}),
                      }),
                    )
                  }
                />
                {part.sprite.assetId && (
                  <Button size="sm" variant="ghost" onClick={() => setSprite({ assetId: null, frameCount: 1 })}>
                    {t('removeImage')}
                  </Button>
                )}
              </div>
              <span className="tiny muted">{t('orDragHere')}</span>
            </div>
          </DropZone>

          {problem && (
            <Note tone="error">
              <div className="stack-sm">
                <span>{problemText(problem)}</span>
                {problem.reason === 'wrongSize' && (
                  <div>
                    <Button size="sm" onClick={() => void accept(problem.file, problem.width, problem.height, 1)}>
                      {t('fitToImage')}
                    </Button>
                  </div>
                )}
              </div>
            </Note>
          )}

          {part.sprite.assetId && (
            <div className="stack-sm">
              <span className="h3 field-label">
                {t('imageEdit')}
                <InfoTip id={['imageEditHint']} title={t('imageEdit')} />
              </span>
              <Slider label={t('turnImage')} value={turnDraft ?? pictureTurn(part.sprite)} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={turnTo} />
              <div className="row-wrap">
                <Button size="sm" disabled={busy} onClick={() => void runOp(() => cropPartImage(assets, part))}>
                  {t('cropEmpty')}
                </Button>
              </div>
              {opProblem && <Note tone={opProblem === 'nothingToCrop' ? 'calm' : 'error'}>{opText(opProblem)}</Note>}
            </div>
          )}

          {part.sprite.frameCount > 1 && (
            <Slider label={t('fps')} value={part.sprite.fps} min={SHEET_FPS_RANGE.min} max={SHEET_FPS_RANGE.max} step={1} format={(v) => String(v)} onChange={(v) => setSprite({ fps: v })} />
          )}
          <Toggle label={t('sheetVertical')} checked={!!part.sprite.vertical} onChange={(v) => void setVertical(v)} />
          <Toggle label={t('flipX')} checked={part.flipX} onChange={(v) => setPart({ flipX: v })} />
          <Toggle label={t('pixelArt')} checked={part.sprite.pixelArt} onChange={(v) => setSprite({ pixelArt: v })} />
        </>
      )}

      <div className="stack-sm">
        <div className="row">
          <span className="h3 grow field-label">
            {t('offset')}
            <InfoTip id="partOffset" title={t('offset')} />
          </span>
          {(offset.x !== 0 || offset.y !== 0 || offset.z !== 0) && (
            <Button size="sm" variant="ghost" onClick={() => setPart({ offset: { x: 0, y: 0 } })}>
              {t('reset')}
            </Button>
          )}
        </div>
        <Slider label="X" value={offset.x} min={-offsetLimit.x} max={offsetLimit.x} step={1} format={px} onChange={(v) => setPart({ offset: { ...part.offset, x: v, y: offset.y } })} />
        <Slider label="Y" value={offset.y} min={-offsetLimit.y} max={offsetLimit.y} step={1} format={px} onChange={(v) => setPart({ offset: { ...part.offset, x: offset.x, y: v } })} />
        {open && <Slider label="Z" value={offset.z} min={-UNLOCKED_OFFSET_PX} max={UNLOCKED_OFFSET_PX} step={1} format={px} onChange={(v) => setPart({ offset: { ...part.offset, z: v } })} />}
      </div>

      <div className="stack-sm">
        <div className="row">
          <span className="h3 grow field-label">
            {t('partRotation')}
            <InfoTip id={['rotationHint']} title={t('partRotation')} />
          </span>
          {(part.pivot || part.tilt) && (
            <Button size="sm" variant="ghost" onClick={() => setPart({ pivot: undefined, tilt: undefined })}>
              {t('reset')}
            </Button>
          )}
        </div>
        {!mirrored && (
          <>
            <Slider label={`${t('pivot')} X`} value={pivot.x} min={anchorRange.min} max={anchorRange.max} step={0.01} onChange={(v) => setPart({ pivot: { ...pivot, x: v } })} />
            <Slider label={`${t('pivot')} Y`} value={pivot.y} min={anchorRange.min} max={anchorRange.max} step={0.01} onChange={(v) => setPart({ pivot: { ...pivot, y: v } })} />
          </>
        )}
        <Slider label={t('tilt')} value={part.tilt ?? 0} min={-PART_TILT_MAX} max={PART_TILT_MAX} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => setPart({ tilt: v })} />
      </div>

      <Section title={t('advanced')}>
        <div className="row">
          <NumberField label={t('layer')} value={part.layer} min={-10} max={10} step={1} onChange={(v) => setPart({ layer: Math.round(v) })} />
        </div>
        <Slider label={t('scale')} value={part.scale} min={scaleRange.min} max={scaleRange.max} step={0.01} onChange={(v) => setPart({ scale: v })} />
        {!mirrored && part.sprite.frameCount > 1 && (
          <div className="stack-sm">
            {FRAME_STATES.map((s: FrameState) => (
              <FramesField
                key={s}
                label={t('framesFor', { state: t(`state_${s}` as MessageKey) })}
                value={part.frames[s]}
                placeholder={`0-${part.sprite.frameCount - 1}`}
                onCommit={(list) => setPart({ frames: { ...part.frames, [s]: list } })}
              />
            ))}
            <span className="tiny muted">{t('framesHint')}</span>
          </div>
        )}
      </Section>
    </div>
  );
}
