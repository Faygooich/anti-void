import { CAMERA } from '../../config/render';

export interface PointerHandlers {
  onDragStart(): void;
  onDrag(dx: number, dy: number, dt: number): void;
  onDragEnd(): void;
  /** A press that didn't travel: a click at normalised device coordinates. */
  /** `alt`: Alt was held (the admin's click-teleport); `add`: Ctrl or ⌘ was (the editor picks one more). */
  onClick(ndcX: number, ndcY: number, alt: boolean, add: boolean): void;
  onWheel(steps: number): void;
  onHover?(ndcX: number, ndcY: number): void;
  /** Two fingers: distance scale since the last move (< 1 = fingers apart = come closer). */
  onPinch?(scale: number): void;
  /**
   * A sliding drag: the right or middle mouse button, Shift with the left one, or two fingers
   * moving together. Pixels since the last move.
   */
  onPan?(dx: number, dy: number): void;
  /** Whether a mouse press may start a pan now (otherwise every button orbits as usual). */
  canPan?(): boolean;
  /** Mouse held by pointer lock: raw movement in pixels. */
  onLook?(dx: number, dy: number): void;
  /** Pointer lock was taken or given back (Esc, leaving first person). */
  onLockChange?(locked: boolean): void;
}

/** A finger wobbles more than a mouse: this far and a tap is still a tap. */
const TOUCH_SLOP = 10;

/** Splits canvas pointer input into orbit drags, clicks, wheel zoom and (on touch) pinch zoom. */
export class PointerInput {
  private down: { x: number; y: number; id: number; slop: number; noClick: boolean; pan: boolean } | null = null;
  private last = { x: 0, y: 0, t: 0 };
  private dragging = false;
  /** Fingers on the canvas, for pinch; a mouse never lands here. */
  private fingers = new Map<number, { x: number; y: number }>();
  private pinch: number | null = null;
  /** Where the two fingers' middle was on the last move. */
  private mid: { x: number; y: number } | null = null;
  /** First person: a mouse click takes the pointer lock, then the mouse turns the head. */
  private lookMode = false;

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
    document.addEventListener('pointerlockchange', this.onLockChange);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.el;
  }

  /** Turns first-person mouse handling on or off; off also gives the cursor back. */
  setLookMode(on: boolean): void {
    this.lookMode = on;
    if (!on && this.locked) document.exitPointerLock();
  }

  private requestLock(): void {
    try {
      // Newer browsers return a promise that rejects (e.g. right after Esc); older ones return nothing.
      const result = this.el.requestPointerLock() as unknown;
      if (result instanceof Promise) result.catch(() => undefined);
    } catch {
      /* no pointer lock here: the drag still turns the head */
    }
  }

  private onLockChange = () => this.handlers.onLockChange?.(this.locked);

  private ndc(e: PointerEvent | MouseEvent): [number, number] {
    const r = this.el.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1];
  }

  /** The middle between the first two fingers, or null with fewer than two. */
  private fingerMid(): { x: number; y: number } | null {
    const [a, b] = [...this.fingers.values()];
    return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
  }

  private fingerSpread(): number {
    const [a, b] = [...this.fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    if (this.locked) return;
    // The middle button would start the browser's autoscroll.
    if (e.button === 1) e.preventDefault();
    // The first click in first person only grabs the mouse; it doesn't press anything. Should the
    // lock be refused, the press still drags the head around like a finger does.
    const grab = this.lookMode && e.pointerType === 'mouse' && e.button === 0 && typeof this.el.requestPointerLock === 'function';
    if (grab) this.requestLock();
    if (e.pointerType === 'touch') {
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.fingers.size >= 2) {
        // A second finger turns the gesture into a pinch: no drag, no tap.
        if (this.dragging) this.handlers.onDragEnd();
        this.down = null;
        this.dragging = false;
        this.pinch = this.fingerSpread();
        this.mid = this.fingerMid();
        this.el.setPointerCapture(e.pointerId);
        return;
      }
    }
    const pan = e.pointerType === 'mouse' && !!this.handlers.canPan?.() && (e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey && !grab));
    this.down = { x: e.clientX, y: e.clientY, id: e.pointerId, slop: e.pointerType === 'touch' ? TOUCH_SLOP : CAMERA.clickSlop, noClick: grab || pan, pan };
    this.last = { x: e.clientX, y: e.clientY, t: performance.now() };
    this.dragging = false;
    this.el.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent) => {
    if (this.locked) {
      this.handlers.onLook?.(e.movementX, e.movementY);
      return;
    }
    if (this.fingers.has(e.pointerId)) {
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch !== null) {
        const spread = this.fingerSpread();
        if (spread > 0 && this.pinch > 0) this.handlers.onPinch?.(this.pinch / spread);
        this.pinch = spread;
        const mid = this.fingerMid();
        if (mid && this.mid) this.handlers.onPan?.(mid.x - this.mid.x, mid.y - this.mid.y);
        this.mid = mid;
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
      if (!this.down.pan) this.handlers.onDragStart();
    }
    if (this.dragging && this.down.pan) {
      this.handlers.onPan?.(e.clientX - this.last.x, e.clientY - this.last.y);
      this.last = { x: e.clientX, y: e.clientY, t: performance.now() };
    } else if (this.dragging) {
      const now = performance.now();
      this.handlers.onDrag(e.clientX - this.last.x, e.clientY - this.last.y, (now - this.last.t) / 1000);
      this.last = { x: e.clientX, y: e.clientY, t: now };
    }
  };

  private onUp = (e: PointerEvent) => {
    if (this.locked) {
      // Held by the lock, the pointer is always "under the crosshair": the middle of the view.
      // (The press that asked for the lock doesn't count.)
      if (e.type === 'pointerup' && e.button === 0 && !this.down?.noClick) this.handlers.onClick(0, 0, e.altKey, e.ctrlKey || e.metaKey);
      if (this.dragging) this.handlers.onDragEnd();
      this.el.style.cursor = '';
      this.down = null;
      this.dragging = false;
      return;
    }
    if (this.fingers.delete(e.pointerId) && this.pinch !== null) {
      // The pinch ends when a finger lifts; the one left behind doesn't start a drag.
      if (this.fingers.size < 2) {
        this.pinch = null;
        this.mid = null;
      }
      return;
    }
    if (!this.down || e.pointerId !== this.down.id) return;
    if (this.dragging) {
      if (!this.down.pan) this.handlers.onDragEnd();
    } else if (e.type === 'pointerup' && e.button === 0 && !this.down.noClick) {
      const [x, y] = this.ndc(e);
      this.handlers.onClick(x, y, e.altKey, e.ctrlKey || e.metaKey);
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
    document.removeEventListener('pointerlockchange', this.onLockChange);
    if (this.locked) document.exitPointerLock();
  }
}
