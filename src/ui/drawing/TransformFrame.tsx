import { useRef } from 'react';
import { useI18n } from '../../i18n';
import { dragHandle, dragTurn, normAngle, ANGLE_STEP, PLACE_MIN, type Placement, type Point } from './transform';

type Grab =
  | { kind: 'move'; from: Placement; at: Point }
  /** A corner or the middle of a side: the opposite one stays put. */
  | { kind: 'handle'; from: Placement; sx: number; sy: number }
  | { kind: 'turn'; from: Placement; at: Point }
  /** Two fingers: pinch to scale, twist to turn, move them together to move it. */
  | { kind: 'pinch'; from: Placement; dist: number; angle: number; mid: Point };

/** The eight handles: −1, 0, 1 across and down (0 = a side's middle). */
const HANDLES = [
  { sx: -1, sy: -1 },
  { sx: 0, sy: -1 },
  { sx: 1, sy: -1 },
  { sx: 1, sy: 0 },
  { sx: 1, sy: 1 },
  { sx: 0, sy: 1 },
  { sx: -1, sy: 1 },
  { sx: -1, sy: 0 },
] as const;

/**
 * The frame round a picture being transformed, laid over the canvas: drag inside to move it, a
 * corner to stretch it (the shape kept when `keep`, Shift the other way round), a side's middle to
 * stretch one way, the knob over the top to turn it (Shift: by 15°); two fingers pinch, twist and
 * move it.
 * `width` × `height` are the canvas's pixels, which the placement is in.
 */
export function TransformFrame(props: { place: Placement; width: number; height: number; keep: boolean; onChange(p: Placement): void }) {
  const { t } = useI18n();
  const { place: p, width: W, height: H } = props;
  const box = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, Point>());
  const grab = useRef<Grab | null>(null);
  const now = useRef(p);
  now.current = p;
  const keep = useRef(props.keep);
  keep.current = props.keep;

  /** A point on screen in canvas pixels (the frame lies over the canvas, whatever its zoom). */
  const toCanvas = (x: number, y: number): Point => {
    const r = box.current!.parentElement!.getBoundingClientRect();
    return { x: ((x - r.left) * W) / r.width, y: ((y - r.top) * H) / r.height };
  };
  const pinchOf = () => {
    const [a, b] = [...pointers.current.values()].map((q) => toCanvas(q.x, q.y));
    return { dist: Math.max(1, Math.hypot(b!.x - a!.x, b!.y - a!.y)), angle: Math.atan2(b!.y - a!.y, b!.x - a!.x), mid: { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 } };
  };

  const down = (e: React.PointerEvent, what: { sx: number; sy: number } | 'turn' | null) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      box.current!.setPointerCapture(e.pointerId);
    } catch {
      // Followed without capture.
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const from = { ...now.current };
    if (pointers.current.size >= 2) grab.current = { kind: 'pinch', from, ...pinchOf() };
    else if (what === 'turn') grab.current = { kind: 'turn', from, at: toCanvas(e.clientX, e.clientY) };
    else if (what) grab.current = { kind: 'handle', from, sx: what.sx, sy: what.sy };
    else grab.current = { kind: 'move', from, at: toCanvas(e.clientX, e.clientY) };
  };

  const move = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = grab.current;
    if (!g) return;
    const at = toCanvas(e.clientX, e.clientY);
    const snap = e.shiftKey;
    const free = keep.current === e.shiftKey;
    if (g.kind === 'move') props.onChange({ ...g.from, cx: g.from.cx + at.x - g.at.x, cy: g.from.cy + at.y - g.at.y });
    else if (g.kind === 'handle') props.onChange(dragHandle(g.from, g.sx, g.sy, at, !free));
    else if (g.kind === 'turn') props.onChange(dragTurn(g.from, g.at, at, snap));
    else if (pointers.current.size >= 2) {
      const n = pinchOf();
      const k = Math.max(PLACE_MIN / Math.min(g.from.w, g.from.h), n.dist / g.dist);
      let angle = g.from.angle + n.angle - g.angle;
      if (snap) angle = Math.round(angle / ANGLE_STEP) * ANGLE_STEP;
      props.onChange({ ...g.from, w: g.from.w * k, h: g.from.h * k, angle: normAngle(angle), cx: g.from.cx + n.mid.x - g.mid.x, cy: g.from.cy + n.mid.y - g.mid.y });
    }
  };

  const up = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    // One finger left of a pinch goes on moving from where the picture is now.
    if (pointers.current.size === 1) {
      const [only] = [...pointers.current.values()];
      grab.current = { kind: 'move', from: { ...now.current }, at: toCanvas(only!.x, only!.y) };
    } else if (!pointers.current.size) grab.current = null;
  };

  return (
    <div className="draw-tf-layer" ref={box} onPointerDown={(e) => down(e, null)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div
        className="draw-tf"
        style={{
          left: `${(p.cx / W) * 100}%`,
          top: `${(p.cy / H) * 100}%`,
          width: `${(p.w / W) * 100}%`,
          height: `${(p.h / H) * 100}%`,
          transform: `translate(-50%, -50%) rotate(${p.angle}rad)`,
        }}
      >
        {HANDLES.map((h) => (
          <span
            key={`${h.sx}${h.sy}`}
            className="draw-tf-handle"
            data-side={h.sx === 0 || h.sy === 0 || undefined}
            style={{ left: `${((h.sx + 1) / 2) * 100}%`, top: `${((h.sy + 1) / 2) * 100}%` }}
            onPointerDown={(e) => down(e, h)}
          />
        ))}
        <span className="draw-tf-stem" aria-hidden />
        <span className="draw-tf-turn" title={t('drawTfTurnHint')} onPointerDown={(e) => down(e, 'turn')} />
      </div>
    </div>
  );
}
