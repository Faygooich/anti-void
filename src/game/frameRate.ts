import { graphicsPref, type FrameRateCap } from './graphics';

/** The cap itself is one of the «Настройки графики» choices (graphics.ts). */
export { FRAME_RATE_CAPS, type FrameRateCap } from './graphics';

/** Shortest time between two drawn frames, ms (0: every animation frame). */
export function frameInterval(cap: FrameRateCap = graphicsPref('fps')): number {
  return cap === 'unlimited' ? 0 : 1000 / Number(cap);
}
