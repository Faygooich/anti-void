import { CAMERA } from '../../config/render';

export interface PointerHandlers {
  onDragStart(): void;
  onDrag(dx: number, dy: number, dt: number): void;
  onDragEnd(): void;
  /** A press that didn't travel: a click at normalised device coordinates. */
  onClick(ndcX: number, ndcY: number): void;
  onWheel(steps: number): void;
  onHover?(ndcX: number, ndcY: number): void;
  /** Two fingers: distance scale since the last move (< 1 = fingers apart = come closer). */
  onPinch?(scale: number): void;
}

/** A finger wobbles more than a mouse: this far and a tap is still a tap. */
const TOUCH_SLOP = 10;

/** Splits canvas pointer input into orbit drags, clicks, wheel zoom and (on touch) pinch zoom. */
export class PointerInput {
  private down: { x: number; y: number; id: number; slop: number } | null = null;
  private last = { x: 0, y: 0, t: 0 };
  private dragging = false;
  /** Fingers on the canvas, for pinch; a mouse never lands here. */
  private fingers = new Map<number, { x: number; y: number }>();
  private pinch: number | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly handlers: PointerHandlers,
  ) {
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', this.onContext);
  }

  private ndc(e: PointerEvent | MouseEvent): [number, number] {
    const r = this.el.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1];
  }

  private fingerSpread(): number {
    const [a, b] = [...this.fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    if (e.pointerType === 'touch') {
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.fingers.size >= 2) {
        // A second finger turns the gesture into a pinch: no drag, no tap.
        if (this.dragging) this.handlers.onDragEnd();
        this.down = null;
        this.dragging = false;
        this.pinch = this.fingerSpread();
        this.el.setPointerCapture(e.pointerId);
        return;
      }
    }
    this.down = { x: e.clientX, y: e.clientY, id: e.pointerId, slop: e.pointerType === 'touch' ? TOUCH_SLOP : CAMERA.clickSlop };
    this.last = { x: e.clientX, y: e.clientY, t: performance.now() };
    this.dragging = false;
    this.el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    if (this.fingers.has(e.pointerId)) {
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch !== null) {
        const spread = this.fingerSpread();
        if (spread > 0 && this.pinch > 0) this.handlers.onPinch?.(this.pinch / spread);
        this.pinch = spread;
        return;
      }
    }
    if (this.down && e.pointerId !== this.down.id) return;
    if (!this.down) {
      const [x, y] = this.ndc(e);
      this.handlers.onHover?.(x, y);
      return;
    }
    if (!this.dragging && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > this.down.slop) {
      this.dragging = true;
      this.el.style.cursor = 'grabbing';
      this.handlers.onDragStart();
    }
    if (this.dragging) {
      const now = performance.now();
      this.handlers.onDrag(e.clientX - this.last.x, e.clientY - this.last.y, (now - this.last.t) / 1000);
      this.last = { x: e.clientX, y: e.clientY, t: now };
    }
  };

  private onUp = (e: PointerEvent) => {
    if (this.fingers.delete(e.pointerId) && this.pinch !== null) {
      // The pinch ends when a finger lifts; the one left behind doesn't start a drag.
      if (this.fingers.size < 2) this.pinch = null;
      return;
    }
    if (!this.down || e.pointerId !== this.down.id) return;
    if (this.dragging) {
      this.handlers.onDragEnd();
    } else if (e.type === 'pointerup' && e.button === 0) {
      const [x, y] = this.ndc(e);
      this.handlers.onClick(x, y);
    }
    this.el.style.cursor = '';
    this.down = null;
    this.dragging = false;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    // Trackpads send many small deltas, mice a few big ones; normalise to "steps".
    const steps = Math.sign(e.deltaY) * Math.min(3, Math.max(0.25, Math.abs(e.deltaY) / 100));
    this.handlers.onWheel(steps);
  };

  private onContext = (e: Event) => e.preventDefault();

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.onDown);
    this.el.removeEventListener('pointermove', this.onMove);
    this.el.removeEventListener('pointerup', this.onUp);
    this.el.removeEventListener('pointercancel', this.onUp);
    this.el.removeEventListener('wheel', this.onWheel);
    this.el.removeEventListener('contextmenu', this.onContext);
  }
}
