import type { SubspaceData, SubspaceObject } from '../types/subspace';
import { Emitter } from '../utils/emitter';
import { nowIso } from '../utils/timing';
import type { WorldOp } from './ops';

interface StateEvents extends Record<string, unknown> {
  op: { op: WorldOp; version: number };
  reset: { version: number };
}

/**
 * Shared Subspace State: the world everybody in a room sees. The authority owns the real copy
 * and bumps `version` on each op; replicas apply the same ops in the same order and detect gaps.
 *
 * Deliberately DOM-free: this class runs in the host's tab and inside the Node server.
 */
export class SharedSubspaceState {
  readonly events = new Emitter<StateEvents>();
  private data: SubspaceData;
  private index = new Map<string, SubspaceObject>();
  version: number;

  constructor(subspace: SubspaceData, version = 0) {
    this.data = subspace;
    this.version = version;
    this.reindex();
  }

  get subspace(): Readonly<SubspaceData> {
    return this.data;
  }

  getObject(id: string): SubspaceObject | undefined {
    return this.index.get(id);
  }

  /** Replace everything (initial snapshot or resync). */
  reset(subspace: SubspaceData, version: number): void {
    this.data = subspace;
    this.version = version;
    this.reindex();
    this.events.emit('reset', { version });
  }

  /** Authority path: apply and bump the version. Returns the new version, or null if rejected. */
  commit(op: WorldOp): number | null {
    if (!this.applyInternal(op)) return null;
    this.version += 1;
    this.events.emit('op', { op, version: this.version });
    return this.version;
  }

  /**
   * Replica path: apply an op the authority already versioned. Returns false on a version gap —
   * the caller must then ask for a fresh snapshot instead of drifting.
   */
  applyRemote(op: WorldOp, version: number): boolean {
    if (version <= this.version) return true; // duplicate / already contained in the snapshot
    if (version !== this.version + 1) return false;
    this.applyInternal(op);
    this.version = version;
    this.events.emit('op', { op, version });
    return true;
  }

  private applyInternal(op: WorldOp): boolean {
    const d = this.data;
    switch (op.op) {
      case 'objectCreate':
        if (this.index.has(op.object.id)) return false;
        d.objects = [...d.objects, op.object];
        break;
      case 'objectUpdate': {
        if (!this.index.has(op.object.id)) return false;
        d.objects = d.objects.map((o) => (o.id === op.object.id ? op.object : o));
        break;
      }
      case 'objectDelete':
        if (!this.index.has(op.id)) return false;
        d.objects = d.objects.filter((o) => o.id !== op.id);
        break;
      case 'objectMove': {
        const obj = this.index.get(op.id);
        if (!obj) return false;
        const rest = d.objects.filter((o) => o.id !== op.id);
        rest.splice(Math.min(op.index, rest.length), 0, obj);
        d.objects = rest;
        break;
      }
      case 'varSet':
        d.variables = { ...d.variables, [op.name]: op.value };
        break;
      case 'varDelete': {
        const vars = { ...d.variables };
        delete vars[op.name];
        d.variables = vars;
        break;
      }
      case 'varDefsSet':
        d.varDefs = op.defs;
        break;
      case 'achievementsSet':
        d.achievements = op.achievements;
        break;
      case 'windowLookSet':
        if (op.look) d.windowLook = op.look;
        else delete d.windowLook;
        break;
      case 'logicSet':
        if (op.logic) d.logic = op.logic;
        else delete d.logic;
        break;
      case 'roomUpdate':
        d.name = op.name;
        d.room = { ...op.room };
        break;
      case 'musicSet':
        d.music = op.music;
        break;
      case 'surfacesSet':
        d.surfaces = op.surfaces;
        break;
      case 'spawnSet':
        d.spawn = { ...op.spawn };
        break;
      case 'ambienceSet':
        d.ambience = op.ambience;
        break;
    }
    d.modifiedAt = nowIso();
    this.reindex();
    return true;
  }

  private reindex(): void {
    this.index.clear();
    for (const o of this.data.objects) this.index.set(o.id, o);
  }
}
