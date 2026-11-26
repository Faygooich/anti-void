import { useMemo } from 'react';
import { penStroke } from '../sketch/handDrawn';

type Pt = readonly [number, number];

/** «d;)» written with the pen of the cap and «#?!» icons: ink lines, slightly shaky. */
const LINES: readonly Pt[][] = [
  // d: the bowl, then the stem
  [[11, 12.5], [8.6, 10.2], [5.6, 10], [3.2, 11.8], [2.2, 15], [3.2, 18.4], [5.8, 20], [8.8, 19.4], [11, 16.8]],
  [[11.4, 3], [11, 20]],
  // ;
  [[17.2, 10.2], [17.6, 11.2]],
  [[17.6, 16.6], [17.4, 19], [15.8, 21.8]],
  // )
  [[23, 3], [26.4, 6.6], [28, 11.6], [26.6, 16.8], [23.2, 20.4]],
];

export function PhotoIcon(props: { width: number; className?: string }) {
  const paths = useMemo(() => LINES.map((pts, i) => penStroke(pts, `photo${i}`)), []);
  return (
    <svg className={`cap-icon photo-icon ${props.className ?? ''}`} width={props.width} height={(props.width * 23) / 30} viewBox="0 0 30 23" aria-hidden>
      {paths.map((d, i) => (
        <path key={i} d={d} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
