/**
 * The marching ants over the canvas: the selection's outline (and the one being drawn) as a dashed
 * line running round, black over white so it shows on any picture. Laid over the canvas in its
 * pixels (`width` × `height`), one screen pixel thick whatever the zoom. Never takes a click.
 */
export function SelectionAnts(props: { path: string | null; draft: string | null; width: number; height: number }) {
  const paths = [props.path, props.draft].filter((d): d is string => !!d);
  if (!paths.length) return null;
  return (
    <svg className="draw-ants" viewBox={`0 0 ${props.width} ${props.height}`} preserveAspectRatio="none" aria-hidden>
      {paths.map((d, i) => (
        <g key={i}>
          <path className="draw-ants-under" d={d} />
          <path className="draw-ants-over" d={d} />
        </g>
      ))}
    </svg>
  );
}

/** A rectangle from one corner to the other, as a path. */
export function rectPath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  return `M${x0} ${y0}H${Math.max(a.x, b.x)}V${Math.max(a.y, b.y)}H${x0}Z`;
}

/** A lasso's way so far, closed back to where it began. */
export function lassoPath(pts: readonly { x: number; y: number }[]): string {
  if (pts.length < 2) return '';
  return `M${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}Z`;
}
