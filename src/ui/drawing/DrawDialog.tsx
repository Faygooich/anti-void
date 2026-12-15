import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import { Icon } from '../icons';
import { Button, Note, Segmented } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { encodeGif, packSheet, sheetOf } from './exportFrames';
import { MAX_IMAGE_SIDE, MAX_SHEET_FRAMES } from '../../config/character';
import { decodeGifAsync, isGif } from '../../game/rendering/gif';
import { frameRect } from '../../game/rendering/sprite';
import { DrawingEditor, type DrawingEditorHandle, type DrawOpening } from './DrawingEditor';
import { useLeaveGuard } from './leaveGuard';
import { handOver, sourcesOf, type DrawingSource } from './sources';
import type { DrawTemplate } from './templates';

/** A new drawing's canvas, px, and the biggest side «Холст» allows. */
const START = { w: 400, h: 400 };
const FREE_MAX = 1024;

/**
 * What a place does with frames: `gif` (anything without a sheet: an avatar, an achievement…)
 * gets an animated GIF; `sheet` (an object, a Матия's part) a PNG strip of the frames, side by
 * side or top to bottom, as its sheets are.
 */
export type DrawAnimation = { kind: 'gif' } | { kind: 'sheet'; vertical: boolean };

/** What «Готово» hands over: the file, its frames (how many, how big, how fast) and whether it is pixel art. */
export interface DrawResult {
  file: File;
  frames: number;
  fps: number;
  /** One frame's size in the file, px. */
  width: number;
  height: number;
  /** Made smaller than it started (and kept small, see `smallAs`): show it by whole pixels. */
  pixelated: boolean;
}

/** How a place takes a drawing (see DrawButton). */
export interface DrawPlace {
  base?: DrawBase;
  /** The canvas starts at this size, px, and has it at most (unless `canvasMax`). */
  fixed?: { w: number; h: number };
  canvasMax?: number;
  /** The place keeps the shape (an admin's badge): «Холст» only scales. */
  lockAspect?: boolean;
  /** `file`: the place knows pixel art and takes a small picture as it is; `upscale` (default): it gets one enlarged by whole pixels. */
  smallAs?: 'file' | 'upscale';
  animation?: DrawAnimation;
  /** A template for the place's picture (see templates.tsx): keep it the same object between renders. */
  template?: DrawTemplate;
  /** A new drawing's canvas, px, one to one (instead of the usual 400 × 400 kept at twice its shown size). */
  startSize?: { w: number; h: number };
}

/** Where a place's picture comes from when the drawing is to start on it. */
export interface DrawBase {
  assets: AssetStore;
  assetId: string | null;
  /** The picture is a sheet of `count` frames (an object's, a Матия's part): it opens cut into them. */
  sheet?: { count: number; vertical: boolean; fps?: number };
}

/** What the editor opens with, and at what size: the canvas it starts at (px and unit), the frames' speed. */
interface Prepared {
  opening: DrawOpening;
  start: { w: number; h: number; unit: number };
  fps?: number;
  /** The picture was bigger than the editor takes: it opened made smaller. */
  shrunk: boolean;
}

/** A picture's frames: a GIF's, a sheet's cut apart, or the picture alone. */
export async function framesOf(blob: Blob, sheet: DrawBase['sheet']): Promise<{ frames: (CanvasImageSource & { width: number; height: number })[]; fps?: number }> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (isGif(bytes)) {
    const gif = await decodeGifAsync(bytes);
    if (gif && gif.frames.length > 1) {
      const frames = gif.frames.slice(0, MAX_SHEET_FRAMES).map((px) => {
        const c = document.createElement('canvas');
        c.width = gif.width;
        c.height = gif.height;
        c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(px), gif.width, gif.height), 0, 0);
        return c;
      });
      const ms = gif.delays.reduce((a, b) => a + b, 0) / Math.max(1, gif.delays.length);
      return { frames, fps: ms > 0 ? 1000 / ms : undefined };
    }
  }
  const bmp = await createImageBitmap(blob);
  const count = Math.min(MAX_SHEET_FRAMES, Math.max(1, Math.floor(sheet?.count ?? 1)));
  if (count < 2) return { frames: [bmp], fps: sheet?.fps };
  const frames = Array.from({ length: count }, (_, i) => {
    const r = frameRect(sheet!.vertical, i, count, bmp.width, bmp.height);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(r.w));
    c.height = Math.max(1, Math.round(r.h));
    c.getContext('2d')!.drawImage(bmp, Math.round(r.x), Math.round(r.y), c.width, c.height, 0, 0, c.width, c.height);
    return c;
  });
  bmp.close();
  return { frames, fps: sheet?.fps };
}

/**
 * What the pencil at a place's picture opens: the drawing kept on this device with its layers
 * and frames, or else the picture itself (as frames when it has them) at its own size, made
 * smaller only past the editor's limit (a place with a set size keeps its size).
 */
async function prepare(base: DrawBase, place: { fixed?: { w: number; h: number }; max: number }): Promise<Prepared | null> {
  if (!base.assetId) return null;
  const src = await sourcesOf(base.assets).load(base.assetId);
  if (src) {
    const cels = await Promise.all(src.cels.map((c) => (c ? createImageBitmap(c).catch(() => null) : null)));
    return { opening: { kind: 'source', src: { ...src, cels } }, start: src.start, fps: src.fps, shrunk: false };
  }
  await base.assets.ensure([base.assetId]).catch(() => undefined);
  const blob = await base.assets.getBlob(base.assetId);
  if (!blob) return null;
  const { frames, fps } = await framesOf(blob, base.sheet);
  const first = frames[0]!;
  if (place.fixed) return { opening: { kind: 'frames', frames }, start: { ...place.fixed, unit: 1 }, fps, shrunk: false };
  const k = Math.min(1, place.max / Math.max(first.width, first.height));
  const w = Math.max(1, Math.round(first.width * k));
  const h = Math.max(1, Math.round(first.height * k));
  // A big picture keeps the editor's usual brush sizes; a small one (pixel art) counts in whole pixels.
  const unit = Math.max(w, h) >= START.w ? 2 : 1;
  return { opening: { kind: 'frames', frames }, start: { w, h, unit }, fps, shrunk: k < 1 };
}

/** The drawing's cels as PNGs, to keep (see sources.ts). Read at once: the editor may go right after. */
function keepOf(snap: ReturnType<DrawingEditorHandle['snapshot']>, fps: number): Promise<DrawingSource | null> {
  const made = new Map<HTMLCanvasElement, Promise<Blob | null>>();
  const png = (c: HTMLCanvasElement) => {
    let p = made.get(c);
    if (!p) made.set(c, (p = new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'))));
    return p;
  };
  const cels = snap.cels.map((c) => (c ? png(c) : Promise.resolve(null)));
  return Promise.all(cels).then((blobs) => ({ w: snap.w, h: snap.h, unit: snap.unit, start: snap.start, fps, layers: snap.layers, frames: snap.frames, cels: blobs }));
}

/**
 * The drawing editor in a window of its own, for a place that otherwise takes a picture file:
 * the player draws one instead. The place's picture lies under the drawing to draw over (or to
 * take away). The canvas's size is set in «Фон и Холст» (from 2 px up to the place's limit);
 * `fixed` is the size a place starts at (a Матия's part: its frame). «Готово» hands the picture
 * over as a file, the same way a chosen file would come.
 */
export function DrawDialog(props: DrawPlace & { open: boolean; onClose(): void; onDone(file: File, result: DrawResult): void; /** Opens over the whole screen. */ startExpanded?: boolean }) {
  const { t } = useI18n();
  const pad = useRef<DrawingEditorHandle>(null);
  /** What it opens with; undefined while it is being read. */
  const [prepared, setPrepared] = useState<Prepared | null | undefined>(undefined);
  const [empty, setEmpty] = useState(false);
  const [tooLong, setTooLong] = useState(false);
  const animation = props.animation ?? { kind: 'gif' };
  /** A new editor each time the window opens. */
  const [round, setRound] = useState(0);
  /** The canvas's size now (for the template's sizes). */
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    if (!props.open) return;
    setEmpty(false);
    setRound((r) => r + 1);
    setPrepared(undefined);
    const b = props.base;
    if (!b?.assetId) return setPrepared(null);
    let alive = true;
    void prepare(b, { fixed: props.fixed, max: props.canvasMax ?? (props.fixed ? Math.max(props.fixed.w, props.fixed.h) : FREE_MAX) })
      .catch(() => null)
      .then((p) => alive && setPrepared(p));
    return () => {
      alive = false;
    };
    // Only on opening: what the place shows is read then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  const size = props.fixed ?? props.startSize ?? START;
  /** A new drawing at its own size, one to one. */
  const oneToOne = !!(props.fixed ?? props.startSize);
  const sizes = props.template?.sizes;
  /** Something is drawn in this editor. */
  const drawn = () => !!pad.current?.edited();

  const guard = useLeaveGuard(() => (drawn() ? 'drawing' : null));
  const close = () => guard.leave(props.onClose);
  const done = async () => {
    const p = pad.current;
    if (!p || p.isEmpty()) return setEmpty(true);
    const n = p.frameCount();
    // The layers, to open again from this picture (on this device). Read now, kept once the place imports the file.
    const keep = props.base ? keepOf(p.snapshot(), p.fps()).catch(() => null) : null;
    let file: File;
    let frameSize: { w: number; h: number };
    if (n < 2) {
      const blob = await p.toBlob();
      if (!blob) return setEmpty(true);
      file = new File([blob], 'drawing.png', { type: 'image/png' });
      const bmp = await createImageBitmap(blob);
      frameSize = { w: bmp.width, h: bmp.height };
      bmp.close();
    } else {
      const frames = p.frameCanvases();
      frameSize = { w: frames[0]!.width, h: frames[0]!.height };
      if (animation.kind === 'sheet') {
        // The strip must stay within the game's biggest picture side.
        const sheet = sheetOf(n, frames[0]!.width, frames[0]!.height, animation.vertical);
        if (Math.max(sheet.w, sheet.h) > MAX_IMAGE_SIDE) return setTooLong(true);
        const blob = await packSheet(frames, animation.vertical);
        if (!blob) return setEmpty(true);
        file = new File([blob], 'drawing.png', { type: 'image/png' });
      } else {
        file = new File([encodeGif(frames, p.fps())], 'drawing.gif', { type: 'image/gif' });
      }
      for (const f of frames) f.width = f.height = 0;
    }
    if (keep && props.base) {
      sourcesOf(props.base.assets);
      handOver(file, keep);
    }
    props.onDone(file, { file, frames: n, fps: p.fps(), width: frameSize.w, height: frameSize.h, pixelated: p.pixelated() && props.smallAs === 'file' });
    props.onClose();
  };

  return (
    <Dialog open={props.open} onClose={close} label={t('drawDialogTitle')} width={560} phone="own">
      <div className="stack draw-dialog">
        <span className="h3">{t('drawDialogTitle')}</span>
        {sizes && canvasSize && (
          <div className="row-wrap draw-tpl-sizes">
            <span className="small muted">{t('drawTplSize')}</span>
            <Segmented
              value={canvasSize.w === canvasSize.h && sizes.includes(canvasSize.w) ? String(canvasSize.w) : 'own'}
              options={[
                ...sizes.map((n) => ({ value: String(n), label: `${n}` })),
                ...(canvasSize.w === canvasSize.h && sizes.includes(canvasSize.w) ? [] : [{ value: 'own', label: `${canvasSize.w}×${canvasSize.h}` }]),
              ]}
              onChange={(v) => {
                const n = Number(v);
                if (n) pad.current?.resize(n, n);
              }}
            />
          </div>
        )}
        <div
          onPointerDown={() => {
            setEmpty(false);
            setTooLong(false);
          }}
        >
          {props.open && prepared === undefined && <div className="draw-dialog-wait small muted">{t('loading')}</div>}
          {props.open && prepared !== undefined && (
            <DrawingEditor
              key={round}
              ref={pad}
              width={prepared ? prepared.start.w / prepared.start.unit : oneToOne ? size.w : size.w / 2}
              height={prepared ? prepared.start.h / prepared.start.unit : oneToOne ? size.h : size.h / 2}
              scale={prepared ? prepared.start.unit : oneToOne ? 1 : 2}
              template={props.template}
              onSizeChange={(w, h) => setCanvasSize({ w, h })}
              opening={prepared?.opening}
              startFps={prepared?.fps}
              keepsLayers={!!props.base}
              frames
              startExpanded={props.startExpanded}
              canvasMax={props.canvasMax ?? (props.fixed ? Math.max(size.w, size.h) : FREE_MAX)}
              lockAspect={props.lockAspect ?? false}
              smallAs={props.smallAs ?? 'upscale'}
            />
          )}
        </div>
        {prepared?.shrunk && <Note>{t('drawOpenedSmaller', { max: props.canvasMax ?? FREE_MAX })}</Note>}
        {empty && <Note tone="error">{t('stickerEmpty')}</Note>}
        {tooLong && <Note tone="error">{t('drawSheetTooLong', { max: MAX_IMAGE_SIDE })}</Note>}
        <div className="row" style={{ gap: 8 }}>
          <Button variant="primary" onClick={() => void done()}>
            {t('drawDialogDone')}
          </Button>
          <Button variant="ghost" onClick={close}>
            {t('cancel')}
          </Button>
        </div>
      </div>
      {guard.dialog}
    </Dialog>
  );
}

/**
 * The pencil beside a place's «Загрузить»: opens the drawing editor, and the drawing comes to
 * `onFile` as if the player had chosen it as a file.
 */
export function DrawButton(props: DrawPlace & { onFile(file: File, result: DrawResult): void; disabled?: boolean; size?: 'sm' | 'md' }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size={props.size ?? 'sm'}
        className="btn-icon draw-open-btn"
        disabled={props.disabled}
        title={t('drawDialogTitle')}
        aria-label={t('drawDialogTitle')}
        onClick={(e) => {
          // Inside a label or a picture slot the click is the pencil's alone.
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Icon name="crayon" />
      </Button>
      <DrawDialog
        open={open}
        onClose={() => setOpen(false)}
        onDone={props.onFile}
        base={props.base}
        fixed={props.fixed}
        canvasMax={props.canvasMax}
        lockAspect={props.lockAspect}
        smallAs={props.smallAs}
        animation={props.animation}
        template={props.template}
        startSize={props.startSize}
      />
    </>
  );
}
