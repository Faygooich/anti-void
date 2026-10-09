/**
 * A quick pencil loop round a text button of the HUD: hidden at rest, drawn in under the pointer
 * (and kept while the button's menu is open), see `.pencil-loop` in sketch.css. Two hands, so two
 * neighbours are never circled the same way; each loop overshoots where it started, as a pen does.
 */
const LOOPS = [
  'M14 30 C4 24 6 9 30 6 C55 3 90 4 95 17 C99 30 70 36 44 35 C24 34 10 30 9 20 C8 14 16 9 24 8',
  'M88 9 C97 15 97 30 72 34 C50 37 10 36 5 22 C2 11 25 4 52 5 C70 6 90 9 93 19 C95 25 88 29 80 30',
];

export function PencilLoop({ hand = 0 }: { hand?: 0 | 1 }) {
  return (
    <svg className="pencil-loop" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>
      <path pathLength={1} d={LOOPS[hand]} />
    </svg>
  );
}
