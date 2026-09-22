import { CAMERA } from '../../config/render';

export interface PointerHandlers {
  onDragStart(): void;
  onDrag(dx: number, dy: number, dt: number): void;
  onDragEnd(): void;
  /** A press that didn't travel: a click at normalised device coordinates. */
  onClick(ndcX: number, ndcY: number): void;
  onWheel(steps: number): void;
  onHover?(ndcX: number, ndcY: number): void;
}

/** Splits canvas pointer input into orbit drags, clicks and wheel zoom. */
export class PointerInput {
  private down: { x: number; y: number; id: number } | null = null;
  private last = { x: 0, y: 0, t: 0 };
  private dragging = false;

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

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 2) return;
    this.down = { x: e.clientX, y: e.clientY, id: e.pointerId };
    this.last = { x: e.clientX, y: e.clientY, t: performance.now() };
    this.dragging = false;
    this.el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    if (!this.down) {
      const [x, y] = this.ndc(e);
      this.handlers.onHover?.(x, y);
      return;
    }
    if (!this.dragging && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > CAMERA.clickSlop) {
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
    if (!this.down) return;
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
