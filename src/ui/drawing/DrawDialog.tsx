import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import { Icon } from '../icons';
import { Button, Note } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { encodeGif, packSheet, sheetOf } from './exportFrames';
import { MAX_IMAGE_SIDE } from '../../config/character';
import { DrawingEditor, type DrawingEditorHandle } from './DrawingEditor';
import { useLeaveGuard } from './leaveGuard';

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
}

/** Where a place's picture comes from when the drawing is to start on it. */
export interface DrawBase {
  assets: AssetStore;
  assetId: string | null;
}

/**
 * The drawing editor in a window of its own, for a place that otherwise takes a picture file:
 * the player draws one instead. The place's picture lies under the drawing to draw over (or to
 * take away). The canvas's size is set in «Фон и Холст» (from 2 px up to the place's limit);
 * `fixed` is the size a place starts at (a Матия's part: its frame). «Готово» hands the picture
 * over as a file, the same way a chosen file would come.
 */
export function DrawDialog(props: DrawPlace & { open: boolean; onClose(): void; onDone(file: File, result: DrawResult): void }) {
  const { t } = useI18n();
  const pad = useRef<DrawingEditorHandle>(null);
  const [base, setBase] = useState<Blob | null>(null);
  const [empty, setEmpty] = useState(false);
  const [tooLong, setTooLong] = useState(false);
  const animation = props.animation ?? { kind: 'gif' };
  /** A new editor each time the window opens. */
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!props.open) return;
    setEmpty(false);
    setRound((r) => r + 1);
    setBase(null);
    const b = props.base;
    if (!b?.assetId) return;
    let alive = true;
    void b.assets.getBlob(b.assetId).then((blob) => alive && setBase(blob));
    return () => {
      alive = false;
    };
    // Only on opening: what the place shows is read then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  const size = props.fixed ?? START;
  /** Something is drawn in this editor. */
  const drawn = () => !!pad.current?.edited();

  const guard = useLeaveGuard(() => (drawn() ? 'drawing' : null));
  const close = () => guard.leave(props.onClose);
  const done = async () => {
    const p = pad.current;
    if (!p || p.isEmpty()) return setEmpty(true);
    const n = p.frameCount();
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
    props.onDone(file, { file, frames: n, fps: p.fps(), width: frameSize.w, height: frameSize.h, pixelated: p.pixelated() && props.smallAs === 'file' });
    props.onClose();
  };

  return (
    <Dialog open={props.open} onClose={close} label={t('drawDialogTitle')} width={560}>
      <div className="stack draw-dialog">
        <span className="h3">{t('drawDialogTitle')}</span>
        <div
          onPointerDown={() => {
            setEmpty(false);
            setTooLong(false);
          }}
        >
          {props.open && (
            <DrawingEditor
              key={round}
              ref={pad}
              width={props.fixed ? size.w : size.w / 2}
              height={props.fixed ? size.h : size.h / 2}
              scale={props.fixed ? 1 : 2}
              base={base}
              frames
              canvasMax={props.canvasMax ?? (props.fixed ? Math.max(size.w, size.h) : FREE_MAX)}
              lockAspect={props.lockAspect ?? false}
              smallAs={props.smallAs ?? 'upscale'}
            />
          )}
        </div>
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
      />
    </>
  );
}
