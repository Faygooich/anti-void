import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n } from '../../i18n';
import { useApp } from '../../app/App';
import type { ProfileData } from '../../model/profile';
import { HEAD_ANCHOR, STICKER_BASE_WIDTH, STICKER_CAPTION_MAX, STICKER_SIDE, STICKERS_HANGING_MAX, type Sticker, type StickerChanges, type StickerPlace, type StickerStyle } from '../../model/stickers';
import type { AssetStore } from '../../storage/AssetStore';
import { DrawingEditor, type DrawingEditorHandle } from '../drawing/DrawingEditor';
import { useLeaveGuard } from '../drawing/leaveGuard';
import { Button, Note, Segmented, TextField, Toggle } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { Icon } from '../icons';
import { UserLink } from './UserLink';
import { MentionText } from '../links/AtLink';

/** A sticker drawn and waiting for its spot. */
export interface StickerToPlace {
  blob: Blob;
  style: StickerStyle;
  caption: string;
}

type Box = { left: number; top: number; width: number; height: number };
type Center = { cx: number; cy: number; rot: number; scale: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** How wide the profile's page is in the full window: there a sticker is its real size. */
const STICKER_FULL_PAGE = 856;
/** Never smaller than this share of it: below the narrowest phone a sticker would be a dot. */
const STICKER_FIT_MIN = 0.35;
/**
 * A sticker's size follows the page's width, as its place does (a share of its block): on a phone
 * it covers as much of the block as on a computer. What is saved stays in full-window units.
 */
const StickerFit = createContext(1);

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
  /** The owner's pin on a sticker's card (while looking). */
  onTogglePin?(s: Sticker): void;
  /** While the owner arranges their stickers (editing): the draft ones and what to do with them. */
  arrange?: { stickers: Sticker[]; onChange(s: Sticker): void; onArchive(s: Sticker): void; onRemove(s: Sticker): void } | null;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Record<string, Box>>({});
  const [fit, setFit] = useState(1);

  // Where the blocks are now, in the card's own coordinates.
  const measure = () => {
    const card = layer.current?.parentElement;
    if (!card) return;
    const c = card.getBoundingClientRect();
    setFit(c.width ? clamp(c.width / STICKER_FULL_PAGE, STICKER_FIT_MIN, 1) : 1);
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
  /** Opened by a click (a tap): stays until a click elsewhere. While arranging: the chosen one. */
  const [pinned, setPinned] = useState<string | null>(null);
  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(`[data-sticker="${pinned}"]`)) setPinned(null);
    };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [pinned]);
  // A sticker whose block is gone (deleted, recreated) moves to the first block left, or the head.
  const boxOf = (s: Sticker): Box | undefined => boxes[s.place.anchor] ?? Object.entries(boxes).find(([id]) => id !== HEAD_ANCHOR && id !== 'badges')?.[1] ?? boxes[HEAD_ANCHOR];
  const at = (s: Sticker): Center | null => {
    const a = boxOf(s);
    return a ? { cx: a.left + s.place.x * a.width, cy: a.top + s.place.y * a.height, rot: s.place.rot, scale: s.place.scale } : null;
  };

  const shown = pinned ?? hover;
  return (
    <StickerFit.Provider value={fit}>
    <div ref={layer} className="pf-sticker-layer">
      {props.arrange &&
        props.arrange.stickers.map((s) => {
          const c = at(s);
          const arrange = props.arrange!;
          return (
            c && (
              <Arranged
                key={s.id}
                sticker={s}
                assets={props.assets}
                layer={layer}
                boxes={boxes}
                at={c}
                selected={pinned === s.id}
                onSelect={() => setPinned(s.id)}
                onChange={arrange.onChange}
                onArchive={() => arrange.onArchive(s)}
                onRemove={() => arrange.onRemove(s)}
              />
            )
          );
        })}
      {!props.hidden &&
        !props.arrange &&
        props.stickers.map((s) => {
          const a = boxOf(s);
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
              shift={Math.max(0, 128 - (a.left + s.place.x * a.width)) - Math.max(0, a.left + s.place.x * a.width - ((layer.current?.offsetWidth ?? 0) - 128))}
              canDelete={props.canDelete(s)}
              onHover={(on) => setHover(on ? s.id : null)}
              onPin={() => setPinned(s.id)}
              onDelete={() => props.onDelete(s)}
              onTogglePin={props.onTogglePin && (() => props.onTogglePin!(s))}
            />
          );
        })}
      {props.placing && <Placing to={props.placing} layer={layer} boxes={boxes} busy={props.busy} onPlace={props.onPlace} onCancel={props.onCancelPlacing} />}
    </div>
    </StickerFit.Provider>
  );
}

/**
 * The picture shrunk once, carefully, to the pixels it takes on screen. Left to the browser, the shrink
 * and the tilt happen in one go and the sticker turns out soft.
 */
function useFitted(src: string | null, cssWidth: number): string | null {
  const [fitted, setFitted] = useState<string | null>(null);
  const px = Math.round(cssWidth * (window.devicePixelRatio || 1));
  useEffect(() => {
    setFitted(null);
    if (!src) return;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive || !img.naturalWidth || px >= img.naturalWidth) return;
      let from: CanvasImageSource = img;
      let w = img.naturalWidth;
      let h = img.naturalHeight;
      const outH = Math.max(1, Math.round((px * h) / w));
      // Halve while more than twice too big, then the last step to the exact size.
      while (w > px * 2) {
        const c = document.createElement('canvas');
        c.width = Math.ceil(w / 2);
        c.height = Math.ceil(h / 2);
        const g = c.getContext('2d')!;
        g.imageSmoothingQuality = 'high';
        g.drawImage(from, 0, 0, c.width, c.height);
        from = c;
        w = c.width;
        h = c.height;
      }
      const out = document.createElement('canvas');
      out.width = px;
      out.height = outH;
      const g = out.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(from, 0, 0, px, outH);
      out.toBlob((b) => {
        if (!b) return;
        const url = URL.createObjectURL(b);
        if (alive) setFitted(url);
        else URL.revokeObjectURL(url);
      });
    };
    img.src = src;
    return () => {
      alive = false;
    };
  }, [src, px]);
  useEffect(() => () => void (fitted && URL.revokeObjectURL(fitted)), [fitted]);
  return fitted ?? src;
}

function StickerPicture(props: { src: string | null; style: StickerStyle; rot: number; scale: number }) {
  const width = STICKER_BASE_WIDTH * props.scale * useContext(StickerFit);
  const src = useFitted(props.src, width);
  return (
    <span className="pf-sticker-pic" data-style={props.style} style={{ width, transform: `rotate(${props.rot}deg)` }}>
      {src && <img src={src} alt="" draggable={false} />}
    </span>
  );
}

function StickerView(props: {
  sticker: Sticker;
  assets: AssetStore;
  left: number;
  top: number;
  open: boolean;
  roomBelow: number;
  /** Sideways, to keep the card inside the profile. */
  shift: number;
  canDelete: boolean;
  onHover(on: boolean): void;
  onPin(): void;
  onDelete(): void;
  onTogglePin?: () => void;
}) {
  const { t, lang } = useI18n();
  const s = props.sticker;
  const halfSize = (STICKER_BASE_WIDTH * s.place.scale * useContext(StickerFit)) / 2;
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
          style={{
            ...(props.roomBelow > halfSize + 130 ? { top: halfSize + 12 } : { bottom: halfSize + 12 }),
            transform: `translateX(calc(-50% + ${props.shift}px))`,
          }}
        >
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {s.matiaName && <strong className="small matia-name">{s.matiaName}</strong>}
            {!s.matiaName && !s.username && <strong className="small">{t('deletedPlayer')}</strong>}
            <UserLink username={s.username} />
          </div>
          {s.caption && (<p className="small pf-sticker-caption"><MentionText text={s.caption} /></p>)}
          <div className="row" style={{ gap: 8 }}>
            <span className="tiny muted grow">{when}</span>
            {props.onTogglePin && (
              <button type="button" className="link-btn tiny" onClick={props.onTogglePin}>
                {t(s.pinned ? 'stickerUnpin' : 'stickerPin')}
              </button>
            )}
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

/** Where a point of the card is on the block under it (or the nearest one), as that block's shares. */
function placeAt(boxes: Record<string, Box>, c: Center): StickerPlace {
  let best: [string, Box] | null = null;
  let bestD = Infinity;
  for (const [id, b] of Object.entries(boxes)) {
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
  return {
    anchor,
    x: r(clamp((c.cx - b.left) / b.width, -0.2, 1.2)),
    y: r(clamp((c.cy - b.top) / b.height, -0.2, 1.2)),
    rot: Math.round(c.rot),
    scale: r(c.scale),
  };
}

/**
 * A sticker that moves: dragged by itself, turned and resized by the handle on its corner.
 * `onMove` gets every step, `onDone` the last one when the pointer lets go.
 */
function Movable(props: { layer: React.RefObject<HTMLDivElement | null>; c: Center; src: string | null; style: StickerStyle; onMove(c: Center): void; onDone?(c: Center): void; onPress?(): void }) {
  const { t } = useI18n();
  const { c } = props;
  const cardPoint = (e: { clientX: number; clientY: number }) => {
    const r = props.layer.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };
  const fit = useContext(StickerFit);
  const follow = (e: React.PointerEvent, next: (p: { x: number; y: number; w: number; h: number }) => Center) => {
    e.preventDefault();
    e.stopPropagation();
    props.onPress?.();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    let last = c;
    const move = (ev: PointerEvent) => {
      last = next(cardPoint(ev));
      props.onMove(last);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      props.onDone?.(last);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };
  const drag = (e: React.PointerEvent) => {
    const p0 = cardPoint(e);
    follow(e, (p) => ({ ...c, cx: clamp(c.cx + p.x - p0.x, 0, p.w), cy: clamp(c.cy + p.y - p0.y, 0, p.h) }));
  };
  const turn = (e: React.PointerEvent) => {
    const p0 = cardPoint(e);
    const a0 = Math.atan2(p0.y - c.cy, p0.x - c.cx);
    const d0 = Math.hypot(p0.x - c.cx, p0.y - c.cy) || 1;
    follow(e, (p) => ({
      ...c,
      rot: clamp(c.rot + ((Math.atan2(p.y - c.cy, p.x - c.cx) - a0) * 180) / Math.PI, -45, 45),
      scale: clamp((c.scale * Math.hypot(p.x - c.cx, p.y - c.cy)) / d0, 0.5, 1.6),
    }));
  };
  const half = (STICKER_BASE_WIDTH * c.scale * fit) / 2;
  // The handle on the lower right corner, turned with the sticker.
  const k = (c.rot * Math.PI) / 180;
  const corner = { x: half * (Math.cos(k) - Math.sin(k)), y: half * (Math.sin(k) + Math.cos(k)) };
  return (
    <div className="pf-sticker-drag" onPointerDown={drag}>
      <StickerPicture src={props.src} style={props.style} rot={c.rot} scale={c.scale} />
      <span className="pf-sticker-turn" title={t('stickerTurn')} style={{ left: `calc(50% + ${corner.x}px)`, top: `calc(50% + ${corner.y}px)` }} onPointerDown={turn} />
    </div>
  );
}

/**
 * Where a card under a sticker goes: under it, or over it near the bottom of the profile; moved
 * sideways to stay inside the profile near its edges.
 */
function barSide(layer: React.RefObject<HTMLDivElement | null>, c: Center, fit: number, barHeight: number, barWidth = 260): React.CSSProperties {
  const half = (STICKER_BASE_WIDTH * c.scale * fit) / 2;
  const w = layer.current?.offsetWidth ?? 0;
  const edge = barWidth / 2 + 8;
  const shift = Math.max(0, edge - c.cx) - Math.max(0, c.cx - (w - edge));
  const x = { transform: `translateX(calc(-50% + ${shift}px))` };
  return (layer.current?.offsetHeight ?? 0) - c.cy > half * 1.42 + barHeight + 20 ? { ...x, top: half * 1.42 + 14 } : { ...x, bottom: half * 1.42 + 14 };
}

/**
 * The sticker being placed: dragged anywhere on the profile, turned and resized by its corner;
 * «Приклеить» sticks it on the block under its middle.
 */
function Placing(props: { to: StickerToPlace; layer: React.RefObject<HTMLDivElement | null>; boxes: Record<string, Box>; busy: boolean; onPlace(place: StickerPlace): void; onCancel(): void }) {
  const { t } = useI18n();
  const [src, setSrc] = useState<string | null>(null);
  const [c, setC] = useState<Center | null>(null);
  const fit = useContext(StickerFit);
  useEffect(() => {
    const url = URL.createObjectURL(props.to.blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [props.to.blob]);

  // It starts in the middle of what the window shows now.
  useLayoutEffect(() => {
    const card = props.layer.current?.parentElement;
    const win = card?.closest('.dialog-body');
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
  return (
    <div className="pf-sticker pf-sticker-placing" style={{ left: c.cx, top: c.cy }}>
      <Movable layer={props.layer} c={c} src={src} style={props.to.style} onMove={setC} />
      <div className="pf-sticker-card card pf-sticker-place-bar" style={barSide(props.layer, c, fit, 90)}>
        <span className="tiny muted">{t('stickerPlaceHint')}</span>
        <div className="row" style={{ gap: 6 }}>
          <Button size="sm" variant="primary" disabled={props.busy} onClick={() => props.onPlace(placeAt(props.boxes, c))}>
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

/**
 * The owner arranging a sticker on their profile (while editing): dragged, turned, resized; a
 * click shows its bar — pin, to the archive, remove.
 */
function Arranged(props: {
  sticker: Sticker;
  assets: AssetStore;
  layer: React.RefObject<HTMLDivElement | null>;
  boxes: Record<string, Box>;
  at: Center;
  selected: boolean;
  onSelect(): void;
  onChange(s: Sticker): void;
  onArchive(): void;
  onRemove(): void;
}) {
  const { t } = useI18n();
  const s = props.sticker;
  const src = useAssetUrl(props.assets, s.drawing);
  // While the pointer holds it, it follows the pointer; let go, it takes its new place.
  const [moving, setMoving] = useState<Center | null>(null);
  const c = moving ?? props.at;
  const fit = useContext(StickerFit);
  return (
    <div className="pf-sticker pf-sticker-arranged" data-sticker={s.id} data-open={props.selected || undefined} style={{ left: c.cx, top: c.cy }}>
      <Movable
        layer={props.layer}
        c={c}
        src={src}
        style={s.style}
        onPress={props.onSelect}
        onMove={setMoving}
        onDone={(last) => {
          setMoving(null);
          if (last !== props.at) props.onChange({ ...s, place: placeAt(props.boxes, last) });
        }}
      />
      {s.pinned && (
        <span className="pf-sticker-pin" title={t('stickerPinned')} style={{ top: -(STICKER_BASE_WIDTH * c.scale * fit) / 2 - 10 }}>
          <Icon name="pin" />
        </span>
      )}
      {props.selected && !moving && (
        <div className="pf-sticker-card card pf-sticker-arrange-bar" style={barSide(props.layer, c, fit, 40, 240)}>
          <div className="row" style={{ gap: 4 }}>
            <Button size="sm" variant="ghost" onClick={() => props.onChange({ ...s, pinned: !s.pinned })}>
              {t(s.pinned ? 'stickerUnpin' : 'stickerPin')}
            </Button>
            <Button size="sm" variant="ghost" onClick={props.onArchive}>
              {t('stickerToArchive')}
            </Button>
            <button type="button" className="link-btn small btn-quiet-danger" onClick={props.onRemove}>
              {t('remove')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Drawing a sticker: the style, the drawing (a picture can be put in to draw over) and a caption. */
export function StickerComposer(props: { open: boolean; onClose(): void; onDone(s: StickerToPlace): void }) {
  const { t } = useI18n();
  const pad = useRef<DrawingEditorHandle>(null);
  const [style, setStyle] = useState<StickerStyle>('cut');
  const [caption, setCaption] = useState('');
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    if (!props.open) return;
    setCaption('');
    setEmpty(false);
    pad.current?.reset();
  }, [props.open]);
  // Esc, a click beside it or «Отмена» ask first when something is drawn or written.
  const guard = useLeaveGuard(() => ((pad.current && !pad.current.isEmpty()) || caption.trim() ? 'sticker' : null));
  const close = () => guard.leave(props.onClose);
  const next = async () => {
    const blob = await pad.current?.toBlob();
    if (!blob) return setEmpty(true);
    props.onDone({ blob, style, caption: caption.trim() });
  };
  return (
    <Dialog open={props.open} onClose={close} label={t('stickerNew')} width={420} phone="own">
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
          <DrawingEditor ref={pad} width={STICKER_SIDE} height={STICKER_SIDE} className={`pf-sticker-pad pf-sticker-pad-${style}`} />
        </div>
        <TextField label={t('stickerCaption')} value={caption} maxLength={STICKER_CAPTION_MAX} onChange={setCaption} />
        {empty && <Note tone="error">{t('stickerEmpty')}</Note>}
        <div className="row" style={{ gap: 8 }}>
          <Button variant="primary" onClick={() => void next()}>
            {t('stickerNext')}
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

/** The owner's stickers while editing the profile. */
export interface StickerDraftState {
  hanging: Sticker[];
  /** Null until the archive is loaded. */
  archive: Sticker[] | null;
  /** The archive as loaded, to tell what changed. */
  archiveBefore: Sticker[];
  removed: string[];
}

export function changeSticker(d: StickerDraftState, s: Sticker): StickerDraftState {
  return { ...d, hanging: d.hanging.map((o) => (o.id === s.id ? s : o)) };
}

/** What the owner changed: stickers moved, pinned, hung back or taken off, and those removed. */
export function diffStickers(hangingBefore: Sticker[], d: StickerDraftState): StickerChanges {
  const before = new Map<string, { s: Sticker; hanging: boolean }>();
  for (const s of hangingBefore) before.set(s.id, { s, hanging: true });
  for (const s of d.archiveBefore) before.set(s.id, { s, hanging: false });
  const changed: StickerChanges['changed'] = [];
  const now = [...d.hanging.map((s) => ({ s, hanging: true })), ...(d.archive ?? []).map((s) => ({ s, hanging: false }))];
  for (const { s, hanging } of now) {
    const was = before.get(s.id);
    if (was && was.hanging === hanging && was.s.pinned === s.pinned && JSON.stringify(was.s.place) === JSON.stringify(s.place)) continue;
    changed.push({ id: s.id, place: s.place, pinned: s.pinned, hanging });
  }
  return { changed, removed: d.removed };
}

/** The «Стикеры» tab: whether guests may stick, how to arrange, and the archive. */
export function StickerControls(props: {
  profile: ProfileData;
  editing: { onChange(p: ProfileData): void };
  stickers: StickerDraftState;
  onStickers(d: StickerDraftState): void;
  assets: AssetStore;
}) {
  const app = useApp();
  const { t } = useI18n();
  const d = props.stickers;
  const latest = useRef(d);
  latest.current = d;
  useEffect(() => {
    if (d.archive) return;
    void app.stickerArchive().then((list) => list && props.onStickers({ ...latest.current, archive: list, archiveBefore: list }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app, d.archive]);
  const full = d.hanging.length >= STICKERS_HANGING_MAX;
  return (
    <div className="stack-sm pf-sticker-controls">
      <Toggle label={t('stickersOpen')} help="stickers" checked={props.profile.stickers.open} onChange={(open) => props.editing.onChange({ ...props.profile, stickers: { open } })} />
      <span className="tiny muted">{t('stickersArrangeHint')}</span>
      <span className="h3">{t('stickersArchive')}</span>
      {d.archive === null ? (
        <span className="tiny muted">{t('loading')}</span>
      ) : d.archive.length === 0 ? (
        <span className="tiny muted">{t('stickersArchiveEmpty', { n: STICKERS_HANGING_MAX })}</span>
      ) : (
        <div className="pf-sticker-archive">
          {d.archive.map((s) => (
            <ArchivedSticker
              key={s.id}
              sticker={s}
              assets={props.assets}
              full={full}
              onHang={() => props.onStickers({ ...d, archive: d.archive!.filter((o) => o.id !== s.id), hanging: [...d.hanging, s] })}
              onRemove={() => props.onStickers({ ...d, archive: d.archive!.filter((o) => o.id !== s.id), removed: [...d.removed, s.id] })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ArchivedSticker(props: { sticker: Sticker; assets: AssetStore; full: boolean; onHang(): void; onRemove(): void }) {
  const { t } = useI18n();
  const s = props.sticker;
  const src = useAssetUrl(props.assets, s.drawing);
  return (
    <div className="pf-archived" data-sticker-archived={s.id}>
      <span className="pf-archived-pic" data-style={s.style}>
        {src && <img src={src} alt={s.caption} />}
      </span>
      <span className="tiny mono pf-archived-nick">@{s.username}</span>
      <button type="button" className="link-btn tiny" disabled={props.full} title={props.full ? t('stickersFull', { n: STICKERS_HANGING_MAX }) : undefined} onClick={props.onHang}>
        {t('stickerHangBack')}
      </button>
      <button type="button" className="link-btn tiny btn-quiet-danger" onClick={props.onRemove}>
        {t('stickerRemoveForever')}
      </button>
    </div>
  );
}
