import { seasonStore } from '../../app/season';
import { atLeast } from '../../model/season';
import { useStore } from '../hooks';
import { seasonArt } from '../season/seasonArt';
import { useMemo, type ReactNode } from 'react';
import { penStroke } from './handDrawn';

type Pt = readonly [number, number];
interface Doodle {
  w: number;
  h: number;
  /** Strokes in the order the pen draws them; `soft` ones are pencil, the rest ink. */
  lines: readonly { pts: readonly Pt[]; soft?: boolean }[];
}

/** Little drawings for places that are still empty: they are drawn line by line as the place opens. */
const DOODLES = {
  /** An empty room with its door open: «Сабспейсы» with nothing in the list. */
  room: {
    w: 150,
    h: 101,
    lines: [
      {
        pts: [
          [20, 70],
          [75, 98],
          [132, 72],
          [77, 46],
          [20, 70],
        ],
      },
      {
        pts: [
          [20, 70],
          [20, 18],
          [77, 2],
          [77, 46],
        ],
      },
      {
        pts: [
          [77, 2],
          [132, 20],
          [132, 72],
        ],
      },
      {
        pts: [
          [96, 62],
          [96, 30],
          [114, 36],
          [114, 68],
        ],
      },
      {
        pts: [
          [100, 47],
          [100.6, 47.6],
        ],
      },
    ],
  },
  /** A Матия not drawn yet, only her outline: «Мои Матии» with none. */
  matia: {
    w: 84,
    h: 132,
    lines: [
      // The head, round from the top, the pen a little past where it began.
      { pts: Array.from({ length: 27 }, (_, i): Pt => [42 + 19 * Math.cos(-Math.PI / 2 + (i / 24) * Math.PI * 2), 22 + 18 * Math.sin(-Math.PI / 2 + (i / 24) * Math.PI * 2)]) },
      // The body, a soft box under it.
      {
        pts: [
          [30, 44],
          [54, 44],
          [58, 50],
          [58, 82],
          [54, 88],
          [30, 88],
          [26, 82],
          [26, 50],
          [30, 44],
        ],
      },
      {
        pts: [
          [26, 50],
          [12, 62],
          [10, 80],
        ],
      },
      {
        pts: [
          [58, 50],
          [72, 62],
          [74, 80],
        ],
      },
      {
        pts: [
          [34, 88],
          [32, 126],
        ],
      },
      {
        pts: [
          [50, 88],
          [52, 126],
        ],
      },
      {
        pts: [
          [20, 129],
          [64, 129],
        ],
        soft: true,
      },
    ],
  },
  /** An open book with nothing written yet: a guestbook with no entries. */
  book: {
    w: 96,
    h: 62,
    lines: [
      {
        pts: [
          [48, 14],
          [30, 6],
          [6, 10],
          [6, 54],
          [30, 50],
          [48, 58],
        ],
      },
      {
        pts: [
          [48, 14],
          [66, 6],
          [90, 10],
          [90, 54],
          [66, 50],
          [48, 58],
        ],
      },
      {
        pts: [
          [48, 14],
          [48, 58],
        ],
      },
      {
        pts: [
          [14, 22],
          [36, 20],
        ],
        soft: true,
      },
      {
        pts: [
          [14, 30],
          [32, 29],
        ],
        soft: true,
      },
      {
        pts: [
          [60, 20],
          [82, 22],
        ],
        soft: true,
      },
      {
        pts: [
          [60, 28],
          [78, 30],
        ],
        soft: true,
      },
    ],
  },
} satisfies Record<string, Doodle>;

export type DoodleKind = keyof typeof DOODLES;

/** A small pen drawing beside the words of an empty place; `inline` puts it to the left of them. */
export function EmptyDoodle(props: { kind: DoodleKind; children: ReactNode; inline?: boolean }) {
  const doodle: Doodle = DOODLES[props.kind];
  const paths = useMemo(() => doodle.lines.map((l, i) => ({ d: penStroke(l.pts, `${props.kind}${i}`), soft: l.soft })), [doodle, props.kind]);
  // From 1.12 the author's winter drawing of the same place, at the same size.
  const winter = atLeast(useStore(seasonStore), 'winter') ? seasonArt(`decor/doodle-${props.kind}-winter`) : null;
  return (
    <div className={props.inline ? 'empty-doodle empty-doodle-inline' : 'empty-doodle'}>
      {winter ? <img className="empty-doodle-art" src={winter} width={doodle.w} height={doodle.h} alt="" aria-hidden /> : <svg className="empty-doodle-art" width={doodle.w} height={doodle.h} viewBox={`0 0 ${doodle.w} ${doodle.h}`} aria-hidden>
        {paths.map((p, i) => (
          <path key={i} d={p.d} pathLength={1} data-soft={p.soft || undefined} style={{ ['--i' as string]: i }} />
        ))}
      </svg>}
      <span className="small muted">{props.children}</span>
    </div>
  );
}
