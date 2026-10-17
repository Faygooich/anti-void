import { useMemo } from 'react';
import { penStroke } from '../sketch/handDrawn';

type Pt = readonly [number, number];
type Line = { pts: readonly Pt[]; soft?: boolean };

/** A small drawing in the pen of the empty-place doodles (ink lines, pencil ones), 32×32 units. */
function PenDrawing(props: { lines: readonly Line[]; seed: string; size: number }) {
  const paths = useMemo(() => props.lines.map((l, i) => ({ d: penStroke(l.pts, `${props.seed}${i}`), soft: l.soft })), [props.lines, props.seed]);
  return (
    <svg className="cap-icon" width={props.size} height={props.size} viewBox="0 0 32 32" aria-hidden>
      {paths.map((p, i) => (
        <path key={i} d={p.d} data-soft={p.soft || undefined} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

const arc = (cx: number, cy: number, r: number, from: number, to: number): Pt[] =>
  Array.from({ length: 7 }, (_, i) => {
    const a = from + ((to - from) * i) / 6;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });

const CROSS: readonly Line[] = [
  {
    pts: [
      [9, 9.5],
      [23, 22.5],
    ],
  },
  {
    pts: [
      [22.5, 9],
      [9.5, 23],
    ],
  },
];

/** The body of a loudspeaker: a box and its cone. */
const SPEAKER: readonly Line[] = [
  {
    pts: [
      [5, 12.5],
      [10, 12.5],
      [16, 7],
      [16, 25],
      [10, 19.5],
      [5, 19.5],
      [5, 12.5],
    ],
  },
];
const WAVES: readonly Line[] = [{ pts: arc(17, 16, 5, -0.85, 0.85) }, { pts: arc(17, 16, 9.5, -0.8, 0.8) }];
const HUSH: readonly Line[] = [
  {
    pts: [
      [20.5, 12.5],
      [27, 19.5],
    ],
  },
  {
    pts: [
      [27, 12.5],
      [20.5, 19.5],
    ],
  },
];

export function CrossIcon(props: { size: number }) {
  return <PenDrawing lines={CROSS} seed="cross" size={props.size} />;
}

/** On: the speaker and its waves; off: the speaker and a small cross. */
export function SpeakerIcon(props: { size: number; muted: boolean }) {
  const lines = useMemo(() => [...SPEAKER, ...(props.muted ? HUSH : WAVES)], [props.muted]);
  return <PenDrawing lines={lines} seed={props.muted ? 'hush' : 'speak'} size={props.size} />;
}
