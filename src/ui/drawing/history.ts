/** How many steps back a drawing remembers. Kept in this tab's memory only. */
export const DRAWING_HISTORY = 30;

/**
 * Undo/redo over whole snapshots: before each change the caller hands in how things were;
 * undo swaps the current state for the last one saved, redo swaps it back. The oldest snapshot
 * falls off past the limit.
 */
export class SnapshotHistory<T> {
  private back: T[] = [];
  private ahead: T[] = [];

  constructor(private readonly limit: number = DRAWING_HISTORY) {}

  /** Call before a change with the state as it was; a new change forgets what was undone. */
  push(before: T): void {
    this.back.push(before);
    if (this.back.length > this.limit) this.back.shift();
    this.ahead = [];
  }

  /** The state to go back to, or null when there is none. `current` is kept for redo. */
  undo(current: T): T | null {
    const prev = this.back.pop();
    if (prev === undefined) return null;
    this.ahead.push(current);
    return prev;
  }

  redo(current: T): T | null {
    const next = this.ahead.pop();
    if (next === undefined) return null;
    this.back.push(current);
    return next;
  }

  get canUndo(): boolean {
    return this.back.length > 0;
  }

  get canRedo(): boolean {
    return this.ahead.length > 0;
  }

  reset(): void {
    this.back = [];
    this.ahead = [];
  }
}
