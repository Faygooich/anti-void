/**
 * How far upright pictures (Матии, NPC, picture objects turned to the camera) lean back from it now,
 * radians. A room seen «сверху» looks down so steeply that an upright picture is nearly edge-on; there
 * they lie back to face the camera, like counters on a map. 0 everywhere else. Set by the camera every
 * frame, read by the views.
 */
export const billboardLean = { value: 0 };
