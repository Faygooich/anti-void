import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n } from '../../i18n';
import { HEAD_ANCHOR, STICKER_BASE_WIDTH, STICKER_CAPTION_MAX, STICKER_SIDE, type Sticker, type StickerPlace, type StickerStyle } from '../../model/stickers';
import type { AssetStore } from '../../storage/AssetStore';
import { pickFile } from '../../utils/download';
import { DrawingPad, type DrawingPadHandle } from '../guestbook/DrawingPad';
import { Button, Note, Segmented, TextField } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { UserLink } from './UserLink';

/** A sticker drawn and waiting for its spot. */
export interface StickerToPlace {
  blob: Blob;
  style: StickerStyle;
  caption: string;
}

type Box = { left: number; top: number; width: number; height: number };
type Center = { cx: number; cy: number; rot: number; scale: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The stickers over the profile: each sits on its block (or the head) at its share of that
 * block's size, so it rides with the block. A layer over the whole card that clicks go through,
 * except on the stickers. While one is being placed it follows the pointer.
 */
export function StickerLayer(props: {
  stickers: Sticker[];
  assets: AssetStore;
  hidden: boolean;
  placing: StickerToPlace | null;
  busy: boolean;
  canDelete(s: Sticker): boolean;
  onDelete(s: Sticker): void;
  onPlace(place: StickerPlace): void;
  onCancelPlacing(): void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});

  // Where the blocks are now, in the card's own coordinates.
  const measure = () => {
    const card = layer.current?.parentElement;
    if (!card) return;
    const c = card.getBoundingClientRect();
    const next: Record<string, Box> = {};
    for (const el of card.querySelectorAll<HTMLElement>('[data-anchor]')) {
      const r = el.getBoundingClientRect();
      next[el.dataset.anchor!] = { left: r.left - c.left, top: r.top - c.top, width: r.width, height: r.height };
    }
    setBoxes((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  };
  // After every change of the page (blocks moved, added, grown) and whenever anything resizes.
  useLayoutEffect(measure);
  useEffect(() => {
    const card = layer.current?.parentElement;
    if (!card) return;
    const ro = new ResizeObserver(measure);
    ro.observe(card);
    for (const el of card.querySelectorAll('[data-anchor]')) ro.observe(el);
    return () => ro.disconnect();
  });

  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(`[data-sticker="${pinned}"]`)) setPinned(null);
    };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [pinned]);

  const shown = pinned ?? hover;
  return (
    <div ref={layer} className="pf-sticker-layer">
      {!props.hidden &&
        props.stickers.map((s) => {
          const a = boxes[s.place.anchor];
          if (!a) return null;
          return (
            <StickerView
              key={s.id}
              sticker={s}
              assets={props.assets}
              left={a.left + s.place.x * a.width}
              top={a.top + s.place.y * a.height}
              open={shown === s.id}
              roomBelow={(layer.current?.offsetHeight ?? 0) - (a.top + s.place.y * a.height)}
              canDelete={props.canDelete(s)}
              onHover={(on) => setHover(on ? s.id : null)}
              onPin={() => setPinned(s.id)}
              onDelete={() => props.onDelete(s)}
            />
          );
        })}
      {props.placing && <Placing to={props.placing} layer={layer} boxes={boxes} busy={props.busy} onPlace={props.onPlace} onCancel={props.onCancelPlacing} />}
    </div>
  );
}

function StickerPicture(props: { src: string | null; style: StickerStyle; rot: number; scale: number }) {
  return (
    <span className="pf-sticker-pic" data-style={props.style} style={{ width: STICKER_BASE_WIDTH * props.scale, transform: `rotate(${props.rot}deg)` }}>
      {props.src && <img src={props.src} alt="" draggable={false} />}
    </span>
  );
}

function StickerView(props: { sticker: Sticker; assets: AssetStore; left: number; top: number; open: boolean; roomBelow: number; canDelete: boolean; onHover(on: boolean): void; onPin(): void; onDelete(): void }) {
  const { t, lang } = useI18n();
  const s = props.sticker;
  const src = useAssetUrl(props.assets, s.drawing);
  const when = new Date(s.createdAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <div className="pf-sticker" data-sticker={s.id} data-open={props.open || undefined} style={{ left: props.left, top: props.top }} onMouseEnter={() => props.onHover(true)} onMouseLeave={() => props.onHover(false)}>
      <button type="button" className="pf-sticker-btn" aria-label={s.caption || s.matiaName || s.username} onClick={props.onPin}>
        <StickerPicture src={src} style={s.style} rot={s.place.rot} scale={s.place.scale} />
      </button>
      {props.open && (
        <div
          className="pf-sticker-card card"
          role="tooltip"
          // Below the sticker, or above it when the profile ends too soon.
          style={props.roomBelow > (STICKER_BASE_WIDTH * s.place.scale) / 2 + 130 ? { top: (STICKER_BASE_WIDTH * s.place.scale) / 2 + 12 } : { bottom: (STICKER_BASE_WIDTH * s.place.scale) / 2 + 12 }}
        >
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {s.matiaName && <strong className="small">{s.matiaName}</strong>}
            <UserLink username={s.username} />
          </div>
          {s.caption && <p className="small pf-sticker-caption">{s.caption}</p>}
          <div className="row" style={{ gap: 8 }}>
            <span className="tiny muted grow">{when}</span>
            {props.canDelete && (
              <button type="button" className="link-btn tiny btn-quiet-danger" onClick={props.onDelete}>
                {t('remove')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The sticker being placed: dragged anywhere on the profile, turned and resized by its corner;
 * «Приклеить» sticks it on the block under its middle.
 */
function Placing(props: { to: StickerToPlace; layer: React.RefObject<HTMLDivElement | null>; boxes: Record<string, Box>; busy: boolean; onPlace(place: StickerPlace): void; onCancel(): void }) {
  const { t } = useI18n();
  const [src, setSrc] = useState<string | null>(null);
  const [c, setC] = useState<Center | null>(null);
  useEffect(() => {
    const url = URL.createObjectURL(props.to.blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [props.to.blob]);

  // It starts in the middle of what the window shows now.
  useLayoutEffect(() => {
    const card = props.layer.current?.parentElement;
    const win = card?.closest('.dialog');
    if (!card || !win) return;
    const cr = card.getBoundingClientRect();
    const wr = win.getBoundingClientRect();
    setC({ cx: cr.width / 2, cy: clamp((wr.top + wr.bottom) / 2 - cr.top, 80, cr.height - 80), rot: -4, scale: 1 });
  }, [props.layer]);

  // Esc drops it.
  const cancel = useRef(props.onCancel);
  cancel.current = props.onCancel;
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      cancel.current();
    };
    addEventListener('keydown', esc, true);
    return () => removeEventListener('keydown', esc, true);
  }, []);

  if (!c) return null;
  const cardPoint = (e: { clientX: number; clientY: number }) => {
    const r = props.layer.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };

  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p0 = cardPoint(e);
    const start = c;
    const move = (ev: PointerEvent) => {
      const p = cardPoint(ev);
      setC({ ...start, cx: clamp(start.cx + p.x - p0.x, 0, p.w), cy: clamp(start.cy + p.y - p0.y, 0, p.h) });
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  const turn = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const start = c;
    const p0 = cardPoint(e);
    const a0 = Math.atan2(p0.y - start.cy, p0.x - start.cx);
    const d0 = Math.hypot(p0.x - start.cx, p0.y - start.cy) || 1;
    const move = (ev: PointerEvent) => {
      const p = cardPoint(ev);
      const a = Math.atan2(p.y - start.cy, p.x - start.cx);
      const d = Math.hypot(p.x - start.cx, p.y - start.cy);
      setC({ ...start, rot: clamp(start.rot + ((a - a0) * 180) / Math.PI, -45, 45), scale: clamp((start.scale * d) / d0, 0.5, 1.6) });
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };

  /** The block under its middle (or the nearest one), and the share of it where the middle is. */
  const place = () => {
    let best: [string, Box] | null = null;
    let bestD = Infinity;
    for (const [id, b] of Object.entries(props.boxes)) {
      const dx = Math.max(b.left - c.cx, 0, c.cx - (b.left + b.width));
      const dy = Math.max(b.top - c.cy, 0, c.cy - (b.top + b.height));
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = [id, b];
      }
    }
    const [anchor, b] = best ?? [HEAD_ANCHOR, { left: 0, top: 0, width: 1, height: 1 }];
    const r = (v: number) => Math.round(v * 1000) / 1000;
    props.onPlace({
      anchor,
      x: r(clamp((c.cx - b.left) / b.width, -0.2, 1.2)),
      y: r(clamp((c.cy - b.top) / b.height, -0.2, 1.2)),
      rot: Math.round(c.rot),
      scale: r(c.scale),
    });
  };

  const half = (STICKER_BASE_WIDTH * c.scale) / 2;
  // The handle on the lower right corner, turned with the sticker.
  const k = (c.rot * Math.PI) / 180;
  const corner = { x: half * (Math.cos(k) - Math.sin(k)), y: half * (Math.sin(k) + Math.cos(k)) };
  return (
    <div className="pf-sticker pf-sticker-placing" style={{ left: c.cx, top: c.cy }}>
      <div className="pf-sticker-drag" onPointerDown={drag}>
        <StickerPicture src={src} style={props.to.style} rot={c.rot} scale={c.scale} />
        <span className="pf-sticker-turn" title={t('stickerTurn')} style={{ left: `calc(50% + ${corner.x}px)`, top: `calc(50% + ${corner.y}px)` }} onPointerDown={turn} />
      </div>
      <div
        className="pf-sticker-card card pf-sticker-place-bar"
        // Under the sticker, or over it near the bottom of the profile.
        style={(props.layer.current?.offsetHeight ?? 0) - c.cy > half * 1.42 + 110 ? { top: half * 1.42 + 14 } : { bottom: half * 1.42 + 14 }}
      >
        <span className="tiny muted">{t('stickerPlaceHint')}</span>
        <div className="row" style={{ gap: 6 }}>
          <Button size="sm" variant="primary" disabled={props.busy} onClick={place}>
            {props.busy ? t('imageProcessing') : t('stickerStick')}
          </Button>
          <Button size="sm" variant="ghost" disabled={props.busy} onClick={props.onCancel}>
            {t('cancel')}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Drawing a sticker: the style, the drawing (a picture can be put in to draw over) and a caption. */
export function StickerComposer(props: { open: boolean; onClose(): void; onDone(s: StickerToPlace): void }) {
  const { t } = useI18n();
  const pad = useRef<DrawingPadHandle>(null);
  const [style, setStyle] = useState<StickerStyle>('cut');
  const [caption, setCaption] = useState('');
  const [picture, setPicture] = useState<File | null>(null);
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    if (!props.open) return;
    setCaption('');
    setPicture(null);
    setEmpty(false);
    pad.current?.clear();
  }, [props.open]);
  const next = async () => {
    const blob = await pad.current?.toBlob();
    if (!blob) return setEmpty(true);
    props.onDone({ blob, style, caption: caption.trim() });
  };
  return (
    <Dialog open={props.open} onClose={props.onClose} label={t('stickerNew')} width={420}>
      <div className="stack pf-sticker-composer">
        <span className="h3">{t('stickerNew')}</span>
        <Segmented<StickerStyle>
          value={style}
          options={[
            { value: 'cut', label: t('stickerStyle_cut') },
            { value: 'paper', label: t('stickerStyle_paper') },
          ]}
          onChange={setStyle}
        />
        <div className="pf-sticker-pad-wrap" data-style={style} onPointerDown={() => setEmpty(false)}>
          <DrawingPad ref={pad} image={picture} width={STICKER_SIDE} height={STICKER_SIDE} className="pf-sticker-pad" />
        </div>
        <div>
          <Button size="sm" variant="ghost" onClick={() => void pickFile('image/png,image/webp,image/jpeg,image/gif').then((f) => f && setPicture(f))}>
            {t('stickerPicture')}
          </Button>
        </div>
        <TextField label={t('stickerCaption')} value={caption} maxLength={STICKER_CAPTION_MAX} onChange={setCaption} />
        {empty && <Note tone="error">{t('stickerEmpty')}</Note>}
        <div className="row" style={{ gap: 8 }}>
          <Button variant="primary" onClick={() => void next()}>
            {t('stickerNext')}
          </Button>
          <Button variant="ghost" onClick={props.onClose}>
            {t('cancel')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
