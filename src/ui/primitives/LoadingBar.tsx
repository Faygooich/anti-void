import { useEffect, useId, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { outlinePath } from '../sketch/handDrawn';
import './loadingBar.css';

/** Even when everything is already here, the ink pours this long. */
const MIN_LOAD_MS = 800;

/**
 * The loading bar of the tutorial and of entering a subspace: a hand-drawn pill in the middle of
 * the screen that ink pours into from the left, its front edge a slow wave. It eases toward
 * `target` (0…1, how much has loaded) and, full and done waiting, calls `onFull`.
 */
export function LoadingBar(props: { target: number; caption: string; seed?: string; onFull(): void }) {
  const W = 240;
  const H = 18;
  const seed = props.seed ?? 'tut-load';
  const outline = useMemo(() => outlinePath({ w: W, h: H, radius: 999, seed }), [seed]);
  const clipId = `load-clip-${useId().replace(/:/g, '')}`;
  const fill = useRef<SVGPathElement>(null);
  const target = useRef(props.target);
  target.current = props.target;
  const full = useRef(props.onFull);
  full.current = props.onFull;
  useEffect(() => {
    const born = performance.now();
    let shown = 0;
    let last = born;
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // It never runs ahead of the time it is given, so a cached load still pours for MIN_LOAD_MS.
      const cap = Math.min(target.current, (now - born) / MIN_LOAD_MS);
      shown += (cap - shown) * Math.min(1, dt * 6);
      if (cap >= 1 && shown > 0.995) shown = 1;
      const x = shown * (W + 6) - 3;
      // The ink's front: a soft wave going up and down it.
      const ph = now / 260;
      let d = `M-2 -2H${x.toFixed(2)}`;
      for (let i = 0; i <= 6; i++) {
        const y = -2 + ((H + 4) * i) / 6;
        d += `L${(x + Math.sin(ph + i * 1.1) * 2.2).toFixed(2)} ${y.toFixed(2)}`;
      }
      d += 'L-2 ' + (H + 2) + 'Z';
      fill.current?.setAttribute('d', d);
      if (shown >= 1) return full.current();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  return createPortal(
    <div className="load-wrap">
      <div className="load float-in" role="progressbar" aria-label={props.caption}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="load-bar">
          <defs>
            <clipPath id={clipId}>
              <path d={outline} />
            </clipPath>
          </defs>
          <path className="load-paper" d={outline} />
          <path ref={fill} className="load-ink" clipPath={`url(#${clipId})`} />
          <path className="load-line" d={outline} />
        </svg>
        <span className="load-caption">{props.caption}</span>
      </div>
    </div>,
    document.body,
  );
}
