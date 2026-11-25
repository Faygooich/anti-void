import type { AmbienceParticles } from '../../types/subspace';

/**
 * The New Year 2027 event's snow in the subspaces (31.12 to 2.01; the author, 2026-11-25): snow
 * instead of whatever the room's air carries (rain, leaves, its own picture), as thick as the room's
 * own particles or 60% of the slider, whichever is more, blown by the room's own wind. When the event
 * ends the room's own particles come back as they were (this never touches the saved ambience).
 */
export const SEASON_SNOW_DENSITY = 0.6;

/** The photo room (@garret's) keeps its own look: no snow there. */
export const SNOWLESS_ROOMS: ReadonlySet<string> = new Set(['novyy_god_podgotovka']);

export function seasonParticles(own: AmbienceParticles): AmbienceParticles {
  const had = own.kind !== 'none';
  return {
    kind: 'snow',
    density: Math.max(had ? own.density : 0, SEASON_SNOW_DENSITY),
    color: null,
    speed: had ? own.speed : 1,
    wind: had ? own.wind : 0,
    texture: null,
    size: 1,
  };
}

/** Whether the event's snow falls in a room (by its handle, any case, with or without «@»). */
export function snowsIn(handle: string | null | undefined, event: boolean): boolean {
  if (!event) return false;
  const h = (handle ?? '').replace(/^@/, '').toLowerCase();
  return !SNOWLESS_ROOMS.has(h);
}
