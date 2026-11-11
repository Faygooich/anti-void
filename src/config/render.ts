/** World and rendering constants. World units are metres. */
export const ROOM_DEFAULTS = {
  width: 12,
  depth: 12,
  height: 4.5,
} as const;

/** What the editor's «Размер» lets a room's height be (the grid itself is in `model/roomShape.ts`). */
export const ROOM_LIMITS = {
  minHeight: 3,
  maxHeight: 20,
  heightStep: 0.5,
} as const;

/** Floor, wall and ceiling pictures. Tiling is free for the GPU; only the picture's size costs. */
export const SURFACE = {
  minRepeat: 1,
  maxRepeat: 32,
  /** Pictures are scaled down to this many pixels on the longer side before tiling. */
  textureMaxSide: 1024,
  /** All frames of an animated surface picture together stay within this many pixels. */
  animationPixelBudget: 8_000_000,
  /** Speed of a sheet of frames until the editor picks one. */
  defaultFps: 8,
} as const;

export const RENDER = {
  /** Upper bound for devicePixelRatio: sharper sprites without melting laptops. */
  maxPixelRatio: 2,
  background: 0xf4f3f0,
  /**
   * The room is unlit and painted: near-white tones per surface give the box its shape without
   * any light ever greying the white. Walls get a whisper of gradient towards the floor.
   */
  surfaceTones: {
    floor: 0xfbfaf8,
    ceiling: 0xf6f5f2,
    north: 0xf1efeb,
    west: 0xf5f3f0,
    east: 0xeceae6,
    south: 0xf0eeea,
  },
  wallFootShade: 0.955,
  /** Anisotropy for smooth (non pixel-art) sprites viewed at grazing angles. */
  anisotropy: 4,
  /**
   * How long the flash/vignette/mosaic pass outlives its last use, ms: flashes and lightning come
   * in bursts, and rebuilding its buffer and shader for each one is a hitch.
   */
  postKeepMs: 3000,
  /** Slack for requestAnimationFrame jitter under a frame-rate cap, ms: 60 Hz must not drop to 30. */
  frameSlackMs: 2,
  /** Faint outline drawn around the placeholder creature so white stays readable on white. */
  placeholderOutline: 'rgba(120, 112, 104, 0.28)',
  placeholderShade: 'rgba(120, 112, 104, 0.07)',
  /** Dashed edge of a window without a frame, shown only while editing. */
  windowOutline: 'rgba(92, 104, 220, 0.85)',
  contactShadowOpacity: 0.16,
} as const;

export const CAMERA = {
  fov: 30,
  near: 0.1,
  far: 200,
  defaultYaw: Math.PI / 4,
  defaultPitch: 0.72,
  /** Nearly level: the camera can come down to about the Матия's eye height. */
  minPitch: 0.03,
  maxPitch: 1.25,
  defaultDistance: 15,
  minDistance: 6,
  maxDistance: 28,
  editorDistanceBoost: 1.35,
  /**
   * In the editor the camera may pull back this many times the room's size — its longer side and its
   * height together, hypot(side, height) — never less than `maxDistance`, up to `editorMaxDistance`.
   * GameSession.fitEditorCamera pushes the far plane out as far as that needs.
   */
  editorReachPerMetre: 3,
  editorMaxDistance: 260,
  /** Follow target height above Матия's feet. */
  focusHeight: 1,
  dragYawSpeed: 0.006,
  dragPitchSpeed: 0.004,
  keyYawSpeed: 1.6,
  zoomStep: 1.12,
  /** Pixels a pointer may travel before a press becomes a drag instead of a click. */
  clickSlop: 5,
} as const;

/** Looking out of the Матия's own eyes: reached by zooming in past the closest orbit distance. */
export const FIRST_PERSON = {
  fov: 72,
  /** Eyes sit this far up the figure (of its full height, feet to crown). */
  eyeHeight: 0.82,
  /** Wheel steps (or their pinch equivalent) past the closest distance before the camera steps in. */
  enterOverscroll: 1,
  /** Radians per pixel: mouse under pointer lock, and a finger or held mouse dragging. */
  mouseSpeed: 0.0024,
  dragSpeed: 0.005,
  /** Up/down look limit, radians from level. */
  maxPitch: 1.35,
  /** On stepping in, the view tips down this much so the floor ahead is in sight. */
  startPitch: -0.12,
  /** Past this much of the blend the own figure is hidden: the camera is inside the head. */
  hideSelfAt: 0.55,
} as const;

export const OCCLUSION = {
  fadedOpacity: 0.08,
  /** Vertical sample points on Матия (relative to feet) that must stay visible. */
  samples: [0.15, 0.9, 1.7],
  /** Across the figure, metres from its middle to the camera's right (scaled with her height): rays to her sides as well. */
  sides: [-0.3, 0, 0.3],
} as const;
