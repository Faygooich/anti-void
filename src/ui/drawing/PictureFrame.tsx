import { useRef } from 'react';
import type { PictureRect } from './DrawingDoc';

/** The picture can't be made smaller than this, canvas px. */
const MIN_SIDE = 8;

type Rect = { x: number; y: number; w: number; h: number };
type Grab =
  | { kind: 'move'; from: Rect; x: number; y: number }
  /** A corner: the opposite one stays put; the picture keeps its shape. */
  | { kind: 'corner'; from: Rect; ax: number; ay: number; sx: number; sy: number }
  /** Two fingers: pinch to scale, move them together to move it. */
  | { kind: 'pinch'; from: Rect; dist: number; mx: number; my: number };

const CORNERS = [
  { id: 'nw', sx: -1, sy: -1 },
  { id: 'ne', sx: 1, sy: -1 },
  { id: 'sw', sx: -1, sy: 1 },
  { id: 'se', sx: 1, sy: 1 },
] as const;

/**
 * A frame around the picture under the drawing: drag inside to move it, a corner to resize it
 * (keeping its shape), or pinch it with two fingers. Laid over the canvas; `width` × `height` are
 * the canvas's pixels, which the picture's place is in.
 */
export function PictureFrame(props: { picture: PictureRect; width: number; height: number; onBegin(): void; onChange(r: Rect): void }) {
  const { picture: p, width: W, height: H } = props;
  const box = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const grab = useRef<Grab | null>(null);
  const now = useRef<Rect>(p);
  now.current = p;

  /** A point on screen in canvas pixels. */
  const toCanvas = (x: number, y: number) => {
    const r = box.current!.parentElement!.getBoundingClientRect();
    return { x: ((x - r.left) * W) / r.width, y: ((y - r.top) * H) / r.height };
  };
  const pinchOf = () => {
    const [a, b] = [...pointers.current.values()];
    const pa = toCanvas(a!.x, a!.y);
    const pb = toCanvas(b!.x, b!.y);
    return { dist: Math.max(1, Math.hypot(pb.x - pa.x, pb.y - pa.y)), mx: (pa.x + pb.x) / 2, my: (pa.y + pb.y) / 2 };
  };

  const down = (e: React.PointerEvent, corner?: { sx: number; sy: number }) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      box.current!.setPointerCapture(e.pointerId);
    } catch {
      // Followed without capture.
    }
    if (!pointers.current.size) props.onBegin();
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const from = { ...now.current };
    if (pointers.current.size >= 2) {
      grab.current = { kind: 'pinch', from, ...pinchOf() };
    } else if (corner) {
      grab.current = { kind: 'corner', from, sx: corner.sx, sy: corner.sy, ax: corner.sx < 0 ? from.x + from.w : from.x, ay: corner.sy < 0 ? from.y + from.h : from.y };
    } else {
      const at = toCanvas(e.clientX, e.clientY);
      grab.current = { kind: 'move', from, x: at.x, y: at.y };
    }
  };

  const move = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = grab.current;
    if (!g) return;
    const { from } = g;
    if (g.kind === 'move') {
      const at = toCanvas(e.clientX, e.clientY);
      props.onChange({ ...from, x: from.x + at.x - g.x, y: from.y + at.y - g.y });
    } else if (g.kind === 'corner') {
      const at = toCanvas(e.clientX, e.clientY);
      const s = Math.max(MIN_SIDE / Math.min(from.w, from.h), Math.max((g.sx * (at.x - g.ax)) / from.w, (g.sy * (at.y - g.ay)) / from.h));
      const w = from.w * s;
      const h = from.h * s;
      props.onChange({ x: g.sx < 0 ? g.ax - w : g.ax, y: g.sy < 0 ? g.ay - h : g.ay, w, h });
    } else if (pointers.current.size >= 2) {
      const now2 = pinchOf();
      const s = Math.max(MIN_SIDE / Math.min(from.w, from.h), now2.dist / g.dist);
      props.onChange({ x: now2.mx + (from.x - g.mx) * s, y: now2.my + (from.y - g.my) * s, w: from.w * s, h: from.h * s });
    }
  };

  const up = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    // One finger left of a pinch goes on moving from where the picture is now.
    if (pointers.current.size === 1) {
      const [only] = [...pointers.current.values()];
      const at = toCanvas(only!.x, only!.y);
      grab.current = { kind: 'move', from: { ...now.current }, x: at.x, y: at.y };
    } else if (!pointers.current.size) grab.current = null;
  };

  return (
    <div
      ref={box}
      className="draw-frame"
      style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%`, width: `${(p.w / W) * 100}%`, height: `${(p.h / H) * 100}%` }}
      onPointerDown={(e) => down(e)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      {CORNERS.map((c) => (
        <span key={c.id} className="draw-frame-corner" data-corner={c.id} onPointerDown={(e) => down(e, c)} />
      ))}
    </div>
  );
}
