/**
 * A room whose files weigh this much is "heavy": it gets a label on its card and a question before
 * entering. The weight is what a player downloads on entering (every file of the room but its
 * music, which comes later), measured on the server.
 */
export const HEAVY_ROOM_BYTES = 100 * 1024 * 1024;

/** Megabytes as shown to players ("~180 МБ"). */
export function roomWeightMb(bytes: number): number {
  return Math.max(1, Math.round(bytes / (1024 * 1024)));
}
