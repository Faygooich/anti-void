import type { EasingToken, SpringToken } from './tokens';
import { uiMotion } from './uiMotion';

/** Longest physics step; bigger frame gaps (tab switch) are subdivided so springs never explode. */
const MAX_STEP = 1 / 120;
const MAX_FRAME = 0.1;

/** A damped spring on one number. Frame-rate independent. */
export class Spring {
  value: number;
  velocity = 0;
  target: number;

  constructor(
    initial: number,
    private token: SpringToken,
  ) {
    this.value = initial;
    this.target = initial;
  }

  setToken(token: SpringToken): void {
    this.token = token;
  }

  /** Jump without animation. */
  snap(value: number): void {
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }

  /** Add velocity (a "nudge"), e.g. a squash on landing. */
  impulse(v: number): void {
    this.velocity += v;
  }

  update(dt: number): number {
    let remaining = Math.min(dt, MAX_FRAME);
    const { stiffness, damping } = this.token;
    while (remaining > 0) {
      const h = Math.min(remaining, MAX_STEP);
      const accel = stiffness * (this.target - this.value) - damping * this.velocity;
      this.velocity += accel * h;
      this.value += this.velocity * h;
      remaining -= h;
    }
    return this.value;
  }

  get settled(): boolean {
    return Math.abs(this.target - this.value) < 1e-4 && Math.abs(this.velocity) < 1e-4;
  }
}

/**
 * Cubic-bezier evaluator matching CSS `cubic-bezier()`, so JS tweens and CSS transitions
 * share exactly the same curve.
 */
export function bezier([x1, y1, x2, y2]: readonly [number, number, number, number]): (t: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const err = sampleX(t) - x;
      const d = slopeX(t);
      if (Math.abs(err) < 1e-5 || Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    return sampleY(Math.min(1, Math.max(0, t)));
  };
}

/** A one-shot time-based tween along an easing token. */
export class Tween {
  private elapsed = 0;
  private readonly ease: (t: number) => number;
  private readonly duration: number;

  constructor(
    token: EasingToken,
    private readonly from: number,
    private readonly to: number,
    durationMs = token.durationMs,
  ) {
    this.ease = bezier(token.points);
    this.duration = durationMs / 1000;
  }

  update(dt: number): number {
    this.elapsed = Math.min(this.duration, this.elapsed + dt);
    return this.value;
  }

  get value(): number {
    return this.from + (this.to - this.from) * this.ease(this.elapsed / this.duration);
  }

  get done(): boolean {
    return this.elapsed >= this.duration;
  }
}

/** The system's own «reduce motion». The rooms follow only this (not «Анимации интерфейса»). */
export function systemReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Reduced-motion users get the same states with most of the bounce removed: the system's setting,
 * or «Анимации интерфейса» turned off in «Настройки графики».
 */
export function prefersReducedMotion(): boolean {
  return systemReducedMotion() || !uiMotion.get();
}
