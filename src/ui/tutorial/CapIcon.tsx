import { useMemo } from 'react';
import { seasonStore } from '../../app/season';
import { useStore } from '../hooks';
import { siteIcon } from '../season/seasonArt';
import { penStroke } from '../sketch/handDrawn';

type Pt = readonly [number, number];

const mirror = (pts: readonly Pt[]): Pt[] => pts.map(([x, y]) => [64 - x, y]);
const HORN: Pt[] = [
  [10.5, 22],
  [5.5, 20.5],
  [2.5, 15],
  [3, 7.5],
  [6.5, 13.5],
  [12, 16.5],
];

/**
 * Церетэл's cap as the site's icon draws it (a low dome, a band under it, a horn at each side, the
 * checks and the stitch on top), but with the pen of the empty-place doodles: ink lines, pencil checks.
 */
const LINES: readonly { pts: readonly Pt[]; soft?: boolean }[] = [
  {
    pts: [
      [8, 30],
      [8.6, 21],
      [14, 13],
      [23, 8.6],
      [32, 7.6],
      [41, 8.6],
      [50, 13],
      [55.4, 21],
      [56, 30],
    ],
  },
  {
    pts: [
      [8, 30],
      [20, 27],
      [32, 26],
      [44, 27],
      [56, 30],
      [55, 35.5],
      [44, 39.5],
      [32, 40.5],
      [20, 39.5],
      [9, 35.5],
      [8, 30],
    ],
  },
  { pts: HORN },
  { pts: mirror(HORN) },
  {
    pts: [
      [23, 9.5],
      [22, 26.5],
    ],
    soft: true,
  },
  {
    pts: [
      [41, 9.5],
      [42, 26.5],
    ],
    soft: true,
  },
  {
    pts: [
      [10, 19],
      [54, 19],
    ],
    soft: true,
  },
  {
    pts: [
      [30.5, 8.6],
      [33.5, 11],
    ],
  },
  {
    pts: [
      [33.5, 8.6],
      [30.5, 11],
    ],
  },
];

/** The tutorial's icon, `width` px wide. */
export function CapIcon(props: { width: number; className?: string }) {
  const paths = useMemo(() => LINES.map((l, i) => ({ d: penStroke(l.pts, `cap${i}`), soft: l.soft })), []);
  // The season: the site's own icon as the author redrew it (snow on the cap, a колпак on 31.12-1.01).
  const art = siteIcon(useStore(seasonStore));
  if (art) return <img className={`cap-icon ${props.className ?? ''}`} src={art} width={props.width} height={props.width} alt="" aria-hidden style={{ objectFit: 'contain' }} />;
  return (
    <svg className={`cap-icon ${props.className ?? ''}`} width={props.width} height={(props.width * 44) / 64} viewBox="0 0 64 44" aria-hidden>
      {paths.map((p, i) => (
        <path key={i} d={p.d} data-soft={p.soft || undefined} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
