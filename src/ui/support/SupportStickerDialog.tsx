import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { StickerStyle } from '../../model/stickers';
import { DrawingEditor, type DrawingEditorHandle } from '../drawing/DrawingEditor';
import { useLeaveGuard } from '../drawing/leaveGuard';
import { Button, Note, Segmented } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { inkMask } from './inkMask';

/** The support sticker's canvas as shown, px: bigger than a profile sticker's 200. */
export const SUPPORT_STICKER_SIDE = 300;
/** Canvas pixels per shown pixel: 1200 × 1200, so the sticker stays sharp at any size on the wall. */
export const SUPPORT_STICKER_SCALE = 4;

export interface DrawnSticker {
  blob: Blob;
  style: StickerStyle;
  /** What is drawn, for its room on the wall (inkMask); null for a paper slip: the whole square counts. */
  mask: string | null;
}

/**
 * Drawing the support sticker: the same window as a profile sticker's (cut-out or paper, the drawing
 * editor, a picture put in through its own tool), without a caption: the receipt writes that.
 * Opened again it goes on with the drawing already made.
 */
export function SupportStickerDialog(props: { open: boolean; from: DrawnSticker | null; onClose(): void; onDone(s: DrawnSticker): void }) {
  const { t } = useI18n();
  const pad = useRef<DrawingEditorHandle>(null);
  const [style, setStyle] = useState<StickerStyle>(props.from?.style ?? 'cut');
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    if (!props.open) return;
    setEmpty(false);
    setStyle(props.from?.style ?? 'cut');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);
  const guard = useLeaveGuard(() => (pad.current?.edited() ? 'sticker' : null));
  const close = () => guard.leave(props.onClose);
  const done = async () => {
    const blob = await pad.current?.toBlob();
    if (!blob) return setEmpty(true);
    props.onDone({ blob, style, mask: style === 'paper' ? null : await inkMask(blob).catch(() => null) });
  };
  return (
    <Dialog open={props.open} onClose={close} label={t('supportDrawTitle')} width={480} phone="own">
      <div className="stack pf-sticker-composer sup-draw">
        <span className="h3">{t('supportDrawTitle')}</span>
        <Note>{t('supportDrawRules')}</Note>
        <Segmented<StickerStyle>
          value={style}
          options={[
            { value: 'cut', label: t('stickerStyle_cut') },
            { value: 'paper', label: t('stickerStyle_paper') },
          ]}
          onChange={setStyle}
        />
        <div className="pf-sticker-pad-wrap" data-style={style} onPointerDown={() => setEmpty(false)}>
          {props.open && (
            <DrawingEditor
              ref={pad}
              width={SUPPORT_STICKER_SIDE}
              height={SUPPORT_STICKER_SIDE}
              scale={SUPPORT_STICKER_SCALE}
              base={props.from?.blob ?? null}
              className={`pf-sticker-pad pf-sticker-pad-${style}`}
            />
          )}
        </div>
        {empty && <Note tone="error">{t('stickerEmpty')}</Note>}
        <div className="row" style={{ gap: 8 }}>
          <Button variant="primary" onClick={() => void done()}>
            {t('done')}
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
