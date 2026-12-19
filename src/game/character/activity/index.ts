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
import { DIVA } from './diva';
import { MIME } from './mime';
import { SLOWMO } from './slowmo';
import { STUDENT } from './student';
import { COUNTER } from './counter';
import { VOID_SPIRIT } from './voidSpirit';
import { FIDGET } from './fidget';
import { GRANDPA } from './grandpa';
import { TSUNDERE } from './tsundere';
import { CERETEEL } from './cereteel';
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
  diva: DIVA,
  mime: MIME,
  slowmo: SLOWMO,
  student: STUDENT,
  counter: COUNTER,
  voidSpirit: VOID_SPIRIT,
  fidget: FIDGET,
  grandpa: GRANDPA,
  tsundere: TSUNDERE,
  cereteel: CERETEEL,
};

/** The loop a temperament plays while its player is busy with `kind`. */
export function activityClip(profileId: string, kind: Activity): EmoteDef {
  return (ACTIVITY_SETS[profileId] ?? CALM)[kind];
}
