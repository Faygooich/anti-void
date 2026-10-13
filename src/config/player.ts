/** Local movement tuning. Speeds are multiplied by the Матия's animation profile. */
export const MOVEMENT = {
  walkSpeed: 3.2,
  runMultiplier: 1.8,
  /** Higher = snappier. Exponential smoothing rate for velocity, per second. */
  acceleration: 10,
  deceleration: 7,
  /** ≈1.2 m high (v²/2g): enough to get onto a table or a 1 m crate. */
  jumpVelocity: 6.2,
  gravity: 16,
  radius: 0.35,
  interactRadius: 1.8,
} as const;

export const HUD = {
  idleFadeMs: 4000,
  // Quiet, but the corners still show (0.28 left the grey hints about 1.5:1 on the paper).
  idleOpacity: 0.35,
} as const;
