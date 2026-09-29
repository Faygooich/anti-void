import { useEffect, useRef, useState } from 'react';
import { editorColors, hexToRgb } from '../../game/editor/editorColors';
import { frameRect } from '../../game/rendering/sprite';
import { touchUI } from '../../game/input/touch';
import { useI18n } from '../../i18n';
import { useStore } from '../../ui/hooks';
import type { AssetStore } from '../../storage/AssetStore';
import type { HitboxMode, HitRect, SubspaceObject } from '../../types/subspace';
import { Button, Segmented } from '../../ui/primitives/controls';
import { useAssetUrl } from '../useAssetUrl';
import { computeAutoRects } from './hitboxCompute';
import type { ObjectUpdate } from './ObjectEditorPanel';

const PREVIEW = 220;
/** Drags shorter than this (px) are clicks — they remove the rectangle under the pointer. */
const MIN_DRAG = 6;

/**
 * Hitbox of an object: the whole sprite, AUTO (fitted to the opaque pixels) or rectangles drawn
 * by hand over the artwork. Drag to add a rectangle, click one to remove it.
 */
export function HitboxEditor(props: { obj: SubspaceObject; set(o: SubspaceObject): void; update: ObjectUpdate; assets: AssetStore }) {
  const { t } = useI18n();
  const touch = useStore(touchUI);
  const { obj, set, update, assets } = props;
  const url = useAssetUrl(assets, obj.sprite.assetId);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const accent = useStore(editorColors).accent;
  const hb = obj.hitbox;
  const frameAspect = obj.sprite.frameWidth / obj.sprite.frameHeight;
  const w = frameAspect >= 1 ? PREVIEW : Math.round(PREVIEW * frameAspect);
  const h = frameAspect >= 1 ? Math.round(PREVIEW / frameAspect) : PREVIEW;

  const setHitbox = (mode: HitboxMode, rects: HitRect[]) => set({ ...obj, hitbox: { mode, rects } });

  const recompute = async (mode: HitboxMode) => {
    setBusy(true);
    try {
      if (mode === 'auto') setHitbox('auto', hb.mode === 'auto' ? hb.rects : []);
      const rects = await computeAutoRects(assets, obj.sprite);
      // Applied to the object as it is now — edits made while computing are kept.
      update(obj.id, (o) => ({ ...o, hitbox: { mode, rects } }));
    } finally {
      setBusy(false);
    }
  };

  // Draw: the first frame of the artwork, then the rectangles.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const img = imgRef.current;
      if (img?.complete && img.naturalWidth) {
        const r = frameRect(obj.sprite.vertical, 0, obj.sprite.frameCount, img.naturalWidth, img.naturalHeight);
        ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, w, h);
      } else {
        ctx.fillStyle = 'rgba(44,42,39,0.06)';
        ctx.fillRect(0, 0, w, h);
      }
      const rects = hb.mode === 'sprite' || !hb.rects.length ? [{ x: 0, y: 0, w: 1, h: 1 }] : hb.rects;
      ctx.lineWidth = 1.5;
      // The rectangles are in the editor's accent colour.
      const [ar, ag, ab] = hexToRgb(accent);
      for (const r of rects) {
        const x = (obj.flipX ? 1 - r.x - r.w : r.x) * w;
        const y = (1 - r.y - r.h) * h;
        ctx.fillStyle = `rgba(${ar},${ag},${ab},0.18)`;
        ctx.strokeStyle = `rgba(${Math.round(ar * 0.66)},${Math.round(ag * 0.68)},${Math.round(ab * 0.82)},0.85)`;
        ctx.fillRect(x, y, r.w * w, r.h * h);
        ctx.strokeRect(x + 0.5, y + 0.5, r.w * w - 1, r.h * h - 1);
      }
      if (drag) {
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = 'rgba(201,137,79,0.95)';
        ctx.strokeRect(Math.min(drag.x0, drag.x1), Math.min(drag.y0, drag.y1), Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0));
        ctx.setLineDash([]);
      }
    };
    if (url && imgRef.current?.src !== url) {
      const img = new Image();
      img.onload = draw;
      img.src = url;
      imgRef.current = img;
    }
    if (!url) imgRef.current = null;
    draw();
  }, [url, hb, drag, w, h, obj.sprite.frameCount, obj.sprite.vertical, obj.flipX, accent]);

  const point = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: Math.min(w, Math.max(0, e.clientX - r.left)), y: Math.min(h, Math.max(0, e.clientY - r.top)) };
  };
  /** Canvas px → normalised frame rect (v up, flip undone). */
  const toRect = (x0: number, y0: number, x1: number, y1: number): HitRect => {
    let x = Math.min(x0, x1) / w;
    const rw = Math.abs(x1 - x0) / w;
    if (obj.flipX) x = 1 - x - rw;
    return { x, y: 1 - Math.max(y0, y1) / h, w: rw, h: Math.abs(y1 - y0) / h };
  };

  const manual = hb.mode === 'manual';
  const onUp = (e: React.PointerEvent) => {
    if (!drag || !manual) return setDrag(null);
    const p = point(e);
    const moved = Math.hypot(p.x - drag.x0, p.y - drag.y0);
    setDrag(null);
    if (moved < MIN_DRAG) {
      // A click: remove the topmost rectangle under the pointer.
      const u = toRect(p.x, p.y, p.x, p.y);
      const i = [...hb.rects].reverse().findIndex((r) => u.x >= r.x && u.x <= r.x + r.w && u.y >= r.y && u.y <= r.y + r.h);
      if (i >= 0) setHitbox('manual', hb.rects.filter((_, j) => j !== hb.rects.length - 1 - i));
      return;
    }
    if (hb.rects.length >= 16) return;
    setHitbox('manual', [...hb.rects, toRect(drag.x0, drag.y0, p.x, p.y)]);
  };

  return (
    <div className="stack-sm">
      <span className="h3">{t('hitbox')}</span>
      <Segmented<HitboxMode>
        value={hb.mode}
        onChange={(mode) => {
          if (mode === 'auto') void recompute('auto');
          else if (mode === 'manual') setHitbox('manual', hb.rects.length ? hb.rects : []);
          else setHitbox('sprite', []);
        }}
        options={[
          { value: 'auto', label: 'AUTO' },
          { value: 'manual', label: t('hitbox_manual') },
          { value: 'sprite', label: t('hitbox_sprite') },
        ]}
      />
      <div className="hitbox-canvas" style={{ width: w, height: h }}>
        <canvas
          ref={canvasRef}
          width={w}
          height={h}
          style={{ cursor: manual ? 'crosshair' : 'default', touchAction: 'none' }}
          onPointerDown={(e) => {
            if (!manual) return;
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            const p = point(e);
            setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
          }}
          onPointerMove={(e) => {
            if (!drag) return;
            const p = point(e);
            setDrag({ ...drag, x1: p.x, y1: p.y });
          }}
          onPointerUp={onUp}
        />
      </div>
      <span className="tiny muted">{t(touch && hb.mode === 'manual' ? 'hitboxHint_manualTouch' : `hitboxHint_${hb.mode}`)}</span>
      <div className="row-wrap">
        {hb.mode === 'auto' && (
          <Button size="sm" disabled={busy || !obj.sprite.assetId} onClick={() => void recompute('auto')}>
            {t('hitboxRecompute')}
          </Button>
        )}
        {manual && (
          <>
            <Button size="sm" disabled={busy || !obj.sprite.assetId} onClick={() => void recompute('manual')}>
              {t('hitboxFromAuto')}
            </Button>
            <Button size="sm" variant="ghost" disabled={!hb.rects.length} onClick={() => setHitbox('manual', [])}>
              {t('hitboxClear')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
