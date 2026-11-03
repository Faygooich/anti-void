import { useLayoutEffect, useRef, useState } from 'react';
import type { Engine } from '../../../game/Engine';
import { useStore } from '../../hooks';

/** Steps of the gradient: enough that the smooth fall-off shows no rings. */
const STEPS = 10;

/**
 * The room's vignette as a layer over the canvas instead of a second full-screen pass in WebGL: the
 * same picture for nothing. It follows the shader it replaces (Engine's MOSAIC_FRAGMENT): the colour
 * is multiplied by 1 - v·smoothstep(0.25, 0.95, 1.25·|e|), e measured in screen heights from the
 * middle. That multiply happens in linear light, so the black laid over it here is as strong as
 * 1 - k^(1/2.2): the same darkness to the eye.
 */
export function VignetteOverlay(props: { engine: Engine }) {
  const v = useStore(props.engine.vignetteShown);
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const stops: string[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const smooth = t * t * (3 - 2 * t);
    const k = 1 - v * smooth;
    const alpha = 1 - Math.pow(k, 1 / 2.2);
    // smoothstep runs from 1.25·|e| = 0.25 to 0.95.
    const r = ((0.25 + 0.7 * t) / 1.25) * height;
    stops.push(`rgba(0, 0, 0, ${alpha.toFixed(4)}) ${r.toFixed(1)}px`);
  }
  return (
    <div
      ref={ref}
      className="vignette-overlay"
      aria-hidden
      style={{ background: v > 0 && height > 0 ? `radial-gradient(circle at 50% 50%, ${stops.join(', ')})` : 'none' }}
    />
  );
}
