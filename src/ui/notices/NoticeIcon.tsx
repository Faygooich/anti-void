import { useMemo } from 'react';
import { penStroke } from '../sketch/handDrawn';

type Pt = readonly [number, number];

/** «#?!» written with the pen of the cap icon: ink lines, slightly shaky. */
const LINES: readonly Pt[][] = [
  // #
  [[6.5, 4], [4.5, 20]],
  [[12.5, 4], [10.5, 20]],
  [[2, 9], [15, 9]],
  [[1.5, 15], [14.5, 15]],
  // ?
  [[18.5, 7.5], [19.5, 4.5], [22.5, 3], [25.5, 4], [26.8, 6.8], [25.6, 9.6], [23, 11.4], [22.4, 14.6]],
  [[22.2, 18.6], [22.6, 19.6]],
  // !
  [[31, 3.5], [30.4, 14.6]],
  [[30.1, 18.6], [30.5, 19.6]],
];

export function NoticeIcon(props: { width: number; className?: string }) {
  const paths = useMemo(() => LINES.map((pts, i) => penStroke(pts, `notice${i}`)), []);
  return (
    <svg className={`cap-icon notice-icon ${props.className ?? ''}`} width={props.width} height={(props.width * 23) / 34} viewBox="0 0 34 23" aria-hidden>
      {paths.map((d, i) => (
        <path key={i} d={d} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
