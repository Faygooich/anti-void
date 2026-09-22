/**
 * The single source of motion in Anti-void. UI (CSS variables), the 3D world (springs/tweens)
 * and the camera all read these presets — no component invents its own timing.
 *
 * Target feeling: soft → airy → gentle → alive → calm. Overshoots stay within a few percent;
 * nothing wobbles more than once.
 */

export interface EasingToken {
  /** CSS timing function. */
  css: string;
  /** Control points for the JS evaluator (x1, y1, x2, y2). */
  points: readonly [number, number, number, number];
  durationMs: number;
}

export interface SpringToken {
  stiffness: number;
  /** Damping coefficient. Ratio = damping / (2·√stiffness); < 1 gives a small overshoot. */
  damping: number;
}

const easing = (points: readonly [number, number, number, number], durationMs: number): EasingToken => ({
  css: `cubic-bezier(${points.join(', ')})`,
  points,
  durationMs,
});

/** Plain soft ease-out: hovers, fades, colour changes. */
export const softEase = easing([0.22, 0.8, 0.28, 1], 320);
/** Ease with ~3% overshoot: panels, buttons, toggles settling into place. */
export const gentleBounce = easing([0.34, 1.26, 0.64, 1], 460);
/** Long calm settle, for things landing (objects placed, dialogs arriving). */
export const settle = easing([0.2, 1.1, 0.34, 1], 620);

/** Appearance: rise a few pixels, tiny scale-up, fade in — used by every panel and dialog. */
export const floatIn = {
  distancePx: 8,
  fromScale: 0.985,
  easing: gentleBounce,
} as const;

/** Springs for the world. Damping ratio ≈ 0.75: one soft overshoot, then calm. */
export const softSpring: SpringToken = { stiffness: 140, damping: 18 };
/** Slightly livelier spring for small bodies (squash on landing, object "crouch" on placement). */
export const bodySpring: SpringToken = { stiffness: 220, damping: 16 };
/** Almost critically damped — camera must never make anyone seasick. */
export const cameraSpring: SpringToken = { stiffness: 60, damping: 14.5 };
/** Surfaces fading out of the way of the camera. */
export const fadeSpring: SpringToken = { stiffness: 50, damping: 14 };

/** Upper bounds that keep bounce "marshmallow", not "rubber". */
export const MOTION_LIMITS = {
  maxHoverLiftPx: 1.5,
  maxPressScale: 0.97,
  maxOvershoot: 0.04,
} as const;

/** Publishes the tokens as CSS custom properties so stylesheets never hardcode timing. */
export function applyMotionTokens(root: HTMLElement = document.documentElement): void {
  const vars: Record<string, string> = {
    '--ease-soft': softEase.css,
    '--ease-bounce': gentleBounce.css,
    '--ease-settle': settle.css,
    '--dur-soft': `${softEase.durationMs}ms`,
    '--dur-bounce': `${gentleBounce.durationMs}ms`,
    '--dur-settle': `${settle.durationMs}ms`,
    '--float-distance': `${floatIn.distancePx}px`,
    '--float-scale': String(floatIn.fromScale),
    '--hover-lift': `${MOTION_LIMITS.maxHoverLiftPx}px`,
    '--press-scale': String(MOTION_LIMITS.maxPressScale),
  };
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}
