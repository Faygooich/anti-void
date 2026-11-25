import type { ServerBackend } from '../../backend/ServerBackend';
import type { PhotoState } from '../../model/groupPhoto';
import { Store } from '../../utils/emitter';

/**
 * The one group photo both ways in lead to (the circle on the home screen and the area in the
 * badge «2027»): the same window, the same data.
 */
export const photoWindowOpen = new Store<boolean>(false);
/** The photo as last heard from the server (null before the first answer). */
export const photoData = new Store<PhotoState | null>(null);

export function openGroupPhoto(): void {
  photoWindowOpen.set(true);
}

let inFlight: Promise<void> | null = null;

/** Asks the server for what changed since the rev we have (`fresh`: everything again). */
export function loadPhoto(b: ServerBackend, fresh = false): Promise<void> {
  if (inFlight && !fresh) return inFlight;
  const since = fresh ? null : (photoData.get()?.rev ?? null);
  const p = b
    .photoState(since)
    .then((s) => {
      if (s) photoData.set(s);
    })
    .finally(() => {
      if (inFlight === p) inFlight = null;
    });
  inFlight = p;
  return p;
}
