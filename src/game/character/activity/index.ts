import type { Activity } from '../../../types/character';
import type { EmoteDef } from '../CharacterAnimator';
import { CALM } from './calm';
import { ENERGETIC } from './energetic';
import { NERVOUS } from './nervous';
import { CONFIDENT } from './confident';
import { FUNNY } from './funny';
import { SLEEPY } from './sleepy';
import { DRAINED } from './drained';
import { SLEEPWALKER } from './sleepwalker';
import { TRAGIC } from './tragic';
import { BUTLER } from './butler';
import type { ActivitySet } from './types';

export type { ActivitySet } from './types';

/**
 * Every temperament's activity loops, by profile id. A temperament without a set of its own (a new
 * or a studio one) plays the calm one.
 */
export const ACTIVITY_SETS: Readonly<Record<string, ActivitySet>> = {
  calm: CALM,
  energetic: ENERGETIC,
  nervous: NERVOUS,
  confident: CONFIDENT,
  funny: FUNNY,
  sleepy: SLEEPY,
  drained: DRAINED,
  sleepwalker: SLEEPWALKER,
  tragic: TRAGIC,
  butler: BUTLER,
};

/** The loop a temperament plays while its player is busy with `kind`. */
export function activityClip(profileId: string, kind: Activity): EmoteDef {
  return (ACTIVITY_SETS[profileId] ?? CALM)[kind];
}
