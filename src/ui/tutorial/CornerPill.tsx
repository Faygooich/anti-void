import { forwardRef, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { penStroke } from '../sketch/handDrawn';

/** The circle's size, px; folded it is a circle this wide, open a pill this tall. */
export const PILL_D = 37;
const D = PILL_D;

/**
 * The circle's pen line in three pieces, so it can grow into a pill without being drawn anew: the
 * two round ends stay as they are and ride with the sides, only the straight lines between them
 * stretch (a straight line stretched is still a straight line).
 */
function ringPaths(seed: string): { left: string; mid: string; right: string } {
  const r = D / 2 - 0.6;
  const half = (from: number, cx: number) => {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 12; i++) {
      const a = from + (Math.PI * i) / 12;
      pts.push([cx + r * Math.cos(a), D / 2 + r * Math.sin(a)]);
    }
    return pts;
  };
  return {
    // bottom → round the left → top, and top → round the right → bottom
    left: penStroke(half(Math.PI / 2, D / 2), `${seed}-left`).replace(/^M[^QL]*/, `M${D / 2} ${D / 2 + r}`),
    mid: `${penStroke([[0, D / 2 - r], [100, D / 2 - r]], `${seed}-top`)}${penStroke([[0, D / 2 + r], [100, D / 2 + r]], `${seed}-bottom`)}`,
    right: penStroke(half(-Math.PI / 2, 0), `${seed}-right`).replace(/^M[^QL]*/, `M0 ${D / 2 - r}`),
  };
}

/**
 * A circle in a corner with a drawn icon that grows to the right into a pill with its words under
 * the pointer (the tutorial's «Туториал», «Выйти из туториала», the sound).
 */
export const CornerPill = forwardRef<HTMLButtonElement, { icon: ReactNode; label: string; onClick(): void; className?: string; style?: CSSProperties; pressed?: boolean; badge?: ReactNode }>(function CornerPill(props, ref) {
  const label = useRef<HTMLSpanElement>(null);
  const ring = useMemo(() => ringPaths(props.label), [props.label]);
  // How wide the pill opens: the circle plus its words (measured, they change with the language).
  const [openW, setOpenW] = useState(D + 80);
  useLayoutEffect(() => {
    if (label.current) setOpenW(D + label.current.scrollWidth + 15);
  }, [props.label]);
  return (
    <button ref={ref} type="button" className={`tut-corner ${props.className ?? ''}`} style={{ ...props.style, '--tut-open': `${openW}px` } as CSSProperties} aria-label={props.label} aria-pressed={props.pressed} onClick={props.onClick}>
      <span className="tut-ring" aria-hidden>
        <svg className="tut-ring-l" viewBox={`0 0 ${D / 2} ${D}`}>
          <path d={ring.left} />
        </svg>
        <svg className="tut-ring-m" viewBox={`0 0 100 ${D}`} preserveAspectRatio="none">
          <path d={ring.mid} vectorEffect="non-scaling-stroke" />
        </svg>
        <svg className="tut-ring-r" viewBox={`0 0 ${D / 2} ${D}`}>
          <path d={ring.right} />
        </svg>
      </span>
      <span className="tut-cap">{props.icon}</span>
      <span className="tut-label-box">
        <span ref={label} className="tut-label">
          {props.label}
        </span>
      </span>
      {props.badge}
    </button>
  );
});
