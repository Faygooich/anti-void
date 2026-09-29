import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { Button } from '../primitives/controls';

export const DRAWING_W = 240;
export const DRAWING_H = 144;
const COLORS = ['#2c2a27', '#e05a7b', '#4d59c4', '#3f9b6b', '#e2a33a', '#ffffff'];

export interface DrawingPadHandle {
  /** PNG of the drawing, or null when nothing was drawn. */
  toBlob(): Promise<Blob | null>;
  clear(): void;
}

/**
 * A tiny canvas for a doodle in a guestbook — pen, a few colours, white as the eraser. A picture
 * handed in as `image` (e.g. dropped on the form) is painted in, fitted, to draw over.
 */
export const DrawingPad = forwardRef<DrawingPadHandle, { image?: File | null; width?: number; height?: number; className?: string }>(function DrawingPad(props, ref) {
  const W = props.width ?? DRAWING_W;
  const H = props.height ?? DRAWING_H;
  const { t } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState(COLORS[0]!);
  const [size, setSize] = useState(4);
  const last = useRef<{ x: number; y: number } | null>(null);
  const drawn = useRef(false);

  const ctx = () => canvas.current!.getContext('2d')!;
  const clear = () => {
    ctx().clearRect(0, 0, W, H);
    drawn.current = false;
  };
  useImperativeHandle(ref, () => ({
    toBlob: () => (drawn.current ? new Promise((resolve) => canvas.current!.toBlob(resolve, 'image/png')) : Promise.resolve(null)),
    clear,
  }));

  useEffect(() => {
    const file = props.image;
    if (!file) return;
    let alive = true;
    void createImageBitmap(file)
      .then((bmp) => {
        if (!alive || !canvas.current) return bmp.close();
        const c = ctx();
        const k = Math.min(W / bmp.width, H / bmp.height);
        const w = bmp.width * k;
        const h = bmp.height * k;
        c.globalCompositeOperation = 'source-over';
        c.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
        bmp.close();
        drawn.current = true;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [props.image, W, H]);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height };
  };
  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const c = ctx();
    // White erases (the drawing stays transparent where nothing is painted).
    c.globalCompositeOperation = color === '#ffffff' ? 'destination-out' : 'source-over';
    c.strokeStyle = color;
    c.lineWidth = color === '#ffffff' ? size * 3 : size;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.lineTo(to.x, to.y);
    c.stroke();
    drawn.current = true;
  };

  return (
    <div className="stack-sm">
      <canvas
        ref={canvas}
        width={W}
        height={H}
        className={`drawing-pad ${props.className ?? ''}`}
        style={{ aspectRatio: `${W} / ${H}` }}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          last.current = point(e);
          stroke(last.current, last.current);
        }}
        onPointerMove={(e) => {
          if (!last.current) return;
          const p = point(e);
          stroke(last.current, p);
          last.current = p;
        }}
        onPointerUp={() => (last.current = null)}
      />
      <div className="row-wrap">
        {COLORS.map((c) => (
          <button key={c} type="button" className="swatch" aria-pressed={c === color} style={{ background: c }} onClick={() => setColor(c)} title={c === '#ffffff' ? t('eraser') : c} />
        ))}
        <input type="range" min={2} max={12} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label={t('brushSize')} style={{ width: 70 }} />
        <Button size="sm" variant="ghost" onClick={clear}>
          {t('hitboxClear')}
        </Button>
      </div>
    </div>
  );
});
