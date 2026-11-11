import type { SharedSubspaceState } from '../core/SharedSubspaceState';
import type { Vec2 } from '../types/character';
import type { RoomAmbience, RoomDimensions, RoomSurfaces, SubspaceObject } from '../types/subspace';
import { Emitter, Store } from '../utils/emitter';

/** Edits of one thing closer together than this are one step (a slider drag, a typed word). */
const MERGE_MS = 1000;
/** Steps kept back; the oldest go first. */
const MAX_STEPS = 100;

type Step =
  /** Several edits made as one action (a group moved, deleted, duplicated): undone together. */
  | { kind: 'many'; steps: Step[]; at: number }
  | { kind: 'object'; id: string; before: SubspaceObject | null; after: SubspaceObject | null; at: number }
  | { kind: 'surfaces'; before: RoomSurfaces; after: RoomSurfaces; at: number }
  | { kind: 'spawn'; before: Vec2; after: Vec2; at: number }
  | { kind: 'ambience'; before: RoomAmbience; after: RoomAmbience; at: number }
  /** The room's size and floor plan (its name goes along, as the message carries it). */
  | { kind: 'room'; before: RoomDimensions; after: RoomDimensions; at: number };

/** How a step reaches the authority again (the client's own senders, without recording). */
export interface EditSender {
  createObject(o: SubspaceObject): void;
  updateObject(o: SubspaceObject): void;
  deleteObject(id: string): void;
  setSurfaces(s: RoomSurfaces): void;
  setSpawn(s: Vec2): void;
  setAmbience(a: RoomAmbience): void;
  updateRoom(room: RoomDimensions): void;
}

export type Replayed = { objectId: string | null; exists: boolean };

interface EditHistoryEvents extends Record<string, unknown> {
  /** Right before a step is taken back or redone: forms send what they still hold and let go of it. */
  flush: undefined;
}

/**
 * Ctrl+Z for the room editor: your own edits in this room — objects made, changed and deleted,
 * the room's surfaces, spawn point and ambience. A step puts back what the thing was before you
 * touched it (whoever changed it since); a deleted object comes back with the same id.
 */
export class EditHistory {
  readonly events = new Emitter<EditHistoryEvents>();
  /** How many steps can be undone and redone, for the buttons. */
  readonly depth = new Store({ undo: 0, redo: 0 });
  private undoSteps: Step[] = [];
  private redoSteps: Step[] = [];
  /** The next edit starts a step of its own (after an undo or redo, nothing merges into it). */
  private sealed = false;
  private replaying = false;
  /** Steps of the `together()` call under way. */
  private batch: Step[] | null = null;

  constructor(
    private readonly state: SharedSubspaceState,
    private readonly sender: EditSender,
  ) {}

  objectCreated(o: SubspaceObject): void {
    this.push({ kind: 'object', id: o.id, before: null, after: structuredClone(o), at: Date.now() });
  }

  objectUpdated(o: SubspaceObject): void {
    // Not in the replica yet: its creation is still on the way, so this is part of making it.
    this.push({ kind: 'object', id: o.id, before: clone(this.state.getObject(o.id) ?? null), after: structuredClone(o), at: Date.now() });
  }

  objectDeleted(id: string): void {
    const before = clone(this.state.getObject(id) ?? null);
    if (before) this.push({ kind: 'object', id, before, after: null, at: Date.now() });
  }

  surfacesSet(s: RoomSurfaces): void {
    this.push({ kind: 'surfaces', before: clone(this.state.subspace.surfaces), after: structuredClone(s), at: Date.now() });
  }

  spawnSet(s: Vec2): void {
    this.push({ kind: 'spawn', before: clone(this.state.subspace.spawn), after: { ...s }, at: Date.now() });
  }

  ambienceSet(a: RoomAmbience): void {
    this.push({ kind: 'ambience', before: clone(this.state.subspace.ambience), after: structuredClone(a), at: Date.now() });
  }

  roomSet(r: RoomDimensions): void {
    this.push({ kind: 'room', before: clone(this.state.subspace.room), after: structuredClone(r), at: Date.now() });
  }

  /** Records everything `fn` edits as one step, so one Ctrl+Z takes it all back. */
  together(fn: () => void): void {
    if (this.batch) return fn();
    const batch: Step[] = [];
    this.batch = batch;
    try {
      fn();
    } finally {
      this.batch = null;
    }
    if (batch.length > 1) this.push({ kind: 'many', steps: batch, at: Date.now() });
    else if (batch[0]) this.push(batch[0]);
  }

  /** The whole room was replaced (an import): the old steps mean nothing any more. */
  clear(): void {
    this.undoSteps = [];
    this.redoSteps = [];
    this.publish();
  }

  /** Takes the last step back; says which object it touched (to select it) and whether it is there now. */
  undo(): Replayed | null {
    return this.replay(this.undoSteps, this.redoSteps, 'before');
  }

  redo(): Replayed | null {
    return this.replay(this.redoSteps, this.undoSteps, 'after');
  }

  private replay(from: Step[], to: Step[], side: 'before' | 'after'): Replayed | null {
    // A slider still waiting to send joins the step first, so it is undone too and can't land after.
    this.events.emit('flush', undefined);
    const step = from.pop();
    if (!step) return null;
    to.push(step);
    this.sealed = true;
    this.replaying = true;
    try {
      this.apply(step, side);
    } finally {
      this.replaying = false;
    }
    this.publish();
    // A new floor plan and what it moved: the editor stays where it is (on «Размер»), no object is picked.
    if (step.kind === 'many' && step.steps.some((s) => s.kind === 'room')) return { objectId: null, exists: false };
    const first = step.kind === 'many' ? step.steps.find((s) => s.kind === 'object') : step;
    return first?.kind === 'object' ? { objectId: first.id, exists: first[side] !== null } : { objectId: null, exists: false };
  }

  private apply(step: Step, side: 'before' | 'after'): void {
    switch (step.kind) {
      case 'many': {
        // Back in the reverse order, forward in the order they were made.
        const steps = side === 'before' ? [...step.steps].reverse() : step.steps;
        for (const s of steps) this.apply(s, side);
        return;
      }
      case 'object': {
        const want = step[side];
        const now = this.state.getObject(step.id);
        if (!want) {
          if (now) this.sender.deleteObject(step.id);
        } else if (now) this.sender.updateObject(want);
        else this.sender.createObject(want);
        return;
      }
      case 'surfaces':
        return this.sender.setSurfaces(step[side]);
      case 'spawn':
        return this.sender.setSpawn(step[side]);
      case 'ambience':
        return this.sender.setAmbience(step[side]);
      case 'room':
        return this.sender.updateRoom(step[side]);
    }
  }

  private push(step: Step): void {
    if (this.replaying) return;
    if (this.batch) {
      // The same thing edited twice in one action: its first "before", its last "after".
      const same = this.batch.find((b) => sameTarget(b, step));
      if (same) takeAfter(same, step);
      else this.batch.push(step);
      return;
    }
    this.redoSteps = [];
    const last = this.undoSteps[this.undoSteps.length - 1];
    if (!this.sealed && last && sameTarget(last, step) && step.at - last.at < MERGE_MS && !(last.kind === 'object' && last.after === null)) {
      takeAfter(last, step);
      last.at = step.at;
    } else {
      this.undoSteps.push(step);
      if (this.undoSteps.length > MAX_STEPS) this.undoSteps.shift();
    }
    this.sealed = false;
    this.publish();
  }

  private publish(): void {
    this.depth.set({ undo: this.undoSteps.length, redo: this.redoSteps.length });
  }
}

function sameTarget(a: Step, b: Step): boolean {
  if (a.kind !== b.kind) return false;
  // The same things edited together again (a linked object and its copies, dragging a slider).
  if (a.kind === 'many') {
    const other = (b as typeof a).steps;
    return a.steps.length === other.length && a.steps.every((s, i) => s.kind !== 'many' && sameTarget(s, other[i]!));
  }
  return a.kind !== 'object' || a.id === (b as typeof a).id;
}

/** Two edits of one thing become one: the later one's result goes into the earlier step. */
function takeAfter(into: Step, from: Step): void {
  if (into.kind === 'many' && from.kind === 'many') into.steps.forEach((s, i) => takeAfter(s, from.steps[i]!));
  else if (into.kind !== 'many' && from.kind !== 'many') (into as { after: unknown }).after = (from as { after: unknown }).after;
}

/** The replica may hand out its live objects: a step keeps its own copy. */
const clone = <T>(v: T): T => structuredClone(v);
