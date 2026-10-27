import { useEffect, useId, useRef } from 'react';
import { Store } from '../../utils/emitter';

/** A spot in the air that a rule step works with: where it is in the room and how to raise it. */
export interface HeightPoint {
  x: number;
  y: number;
  z: number;
  /** The point's new height, as the arrow is pulled. */
  set(y: number): void;
}

/** The spots wearing a height arrow in the room now, by the form that shows them. */
export const heightPoints = new Store<Record<string, HeightPoint>>({});

/**
 * While the calling form is on screen, its point wears an arrow in the room that pulls it up and
 * down; it follows the form's values and goes away with it. Pass null to show nothing.
 */
export function useHeightHandle(point: HeightPoint | null): void {
  const owner = useId();
  const set = useRef<HeightPoint['set'] | null>(null);
  set.current = point?.set ?? null;
  const key = point ? `${point.x}|${point.y}|${point.z}` : '';
  useEffect(() => {
    heightPoints.update((all) => {
      const next = { ...all };
      if (key) {
        const [x, y, z] = key.split('|').map(Number) as [number, number, number];
        next[owner] = { x, y, z, set: (h) => set.current?.(h) };
      } else delete next[owner];
      return next;
    });
  }, [owner, key]);
  useEffect(
    () => () =>
      heightPoints.update((all) => {
        const next = { ...all };
        delete next[owner];
        return next;
      }),
    [owner],
  );
}
