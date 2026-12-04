/** Edits of the same kind this close together are one step (a slider being dragged). */
export const MERGE_MS = 1000;

/**
 * One step of a drawing's history, recorded after the change was made. `undo` puts things back
 * as they were before it, `redo` makes the change again; `bytes` is what the step holds in memory.
 */
export interface Command {
  bytes: number;
  undo(): void;
  redo(): void;
}

/** How much memory the history may hold, and how many steps it keeps at least and at most. */
export interface HistoryLimits {
  budget: number;
  minSteps: number;
  maxSteps: number;
}

/** Memory for the history: a phone (or a small device) gets half. */
export const HISTORY_BUDGET_PC = 96 * 1024 * 1024;
export const HISTORY_BUDGET_SMALL = 48 * 1024 * 1024;

/**
 * Undo/redo over commands, held in memory (this tab only). The oldest steps fall off once the
 * steps together hold more than the budget, though a few last ones always stay. A step with the
 * same `key` as the one before it, made within `MERGE_MS`, is folded into it: the earlier step
 * already takes things back to before the whole run (commands that fold read their "after" when
 * undone, not when made).
 */
export class History {
  private back: { cmd: Command; key: string | null; at: number }[] = [];
  private ahead: Command[] = [];
  private held = 0;

  constructor(private readonly limits: HistoryLimits = { budget: HISTORY_BUDGET_PC, minSteps: 3, maxSteps: 300 }) {}

  /** A change was made. A new change forgets what was undone. */
  push(cmd: Command, key: string | null = null, now = performance.now()): void {
    for (const c of this.ahead) this.held -= c.bytes;
    this.ahead = [];
    const last = this.back[this.back.length - 1];
    if (key !== null && last && last.key === key && now - last.at < MERGE_MS) {
      last.at = now;
      return;
    }
    this.back.push({ cmd, key, at: now });
    this.held += cmd.bytes;
    this.trim();
  }

  private trim(): void {
    const { budget, minSteps, maxSteps } = this.limits;
    while (this.back.length > minSteps && (this.held > budget || this.back.length > maxSteps)) {
      this.held -= this.back.shift()!.cmd.bytes;
    }
  }

  /** Takes the last step back; false when there is none. */
  undo(): boolean {
    const step = this.back.pop();
    if (!step) return false;
    step.cmd.undo();
    this.ahead.push(step.cmd);
    return true;
  }

  redo(): boolean {
    const cmd = this.ahead.pop();
    if (!cmd) return false;
    cmd.redo();
    this.back.push({ cmd, key: null, at: 0 });
    return true;
  }

  /** The next change starts a step of its own, whatever its key. */
  breakRun(): void {
    const last = this.back[this.back.length - 1];
    if (last) last.key = null;
  }

  get canUndo(): boolean {
    return this.back.length > 0;
  }

  get canRedo(): boolean {
    return this.ahead.length > 0;
  }

  /** The memory the steps hold now, bytes. */
  get bytes(): number {
    return this.held;
  }

  get steps(): number {
    return this.back.length;
  }

  reset(): void {
    this.back = [];
    this.ahead = [];
    this.held = 0;
  }
}
