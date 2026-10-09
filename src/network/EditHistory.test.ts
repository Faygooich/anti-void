import { afterEach, describe, expect, it, vi } from 'vitest';
import { SharedSubspaceState } from '../core/SharedSubspaceState';
import { createEmptySubspace, createSpatialObject } from '../model/subspace';
import type { SubspaceObject } from '../types/subspace';
import { EditHistory } from './EditHistory';

/** A room whose authority answers at once: the replica is what was sent. */
function room() {
  const state = new SharedSubspaceState(createEmptySubspace('test'), 0);
  const sender = {
    createObject: (object: SubspaceObject) => state.commit({ op: 'objectCreate', object }),
    updateObject: (object: SubspaceObject) => state.commit({ op: 'objectUpdate', object }),
    deleteObject: (id: string) => state.commit({ op: 'objectDelete', id }),
    setSurfaces: () => {},
    setSpawn: (spawn: { x: number; y: number }) => state.commit({ op: 'spawnSet', spawn }),
    setAmbience: () => {},
  };
  const history = new EditHistory(state, sender);
  // The client's senders: record, then send.
  const client = {
    create: (o: SubspaceObject) => (history.objectCreated(o), sender.createObject(o)),
    update: (o: SubspaceObject) => (history.objectUpdated(o), sender.updateObject(o)),
    remove: (id: string) => (history.objectDeleted(id), sender.deleteObject(id)),
  };
  return { state, history, client };
}

const moved = (o: SubspaceObject, x: number): SubspaceObject => (o.kind === 'spatial' ? { ...o, position: { ...o.position, x } } : o);
const xOf = (state: SharedSubspaceState, id: string) => {
  const o = state.getObject(id);
  return o?.kind === 'spatial' ? o.position.x : undefined;
};

describe('EditHistory', () => {
  afterEach(() => vi.useRealTimers());

  it('undoes and redoes a change, a deletion and a creation', () => {
    vi.useFakeTimers();
    const { state, history, client } = room();
    const box = createSpatialObject('box', 0, 0);
    client.create(box);
    vi.advanceTimersByTime(2000);
    client.update(moved(box, 2));
    vi.advanceTimersByTime(2000);
    client.remove(box.id);

    expect(history.undo()).toEqual({ objectId: box.id, exists: true });
    expect(xOf(state, box.id)).toBe(2);
    history.undo();
    expect(xOf(state, box.id)).toBe(0);
    history.undo();
    expect(state.getObject(box.id)).toBeUndefined();
    expect(history.undo()).toBeNull();

    history.redo();
    history.redo();
    expect(xOf(state, box.id)).toBe(2);
    expect(history.depth.get()).toEqual({ undo: 2, redo: 1 });
  });

  it('merges quick edits of one object (a slider drag) into one step', () => {
    vi.useFakeTimers();
    const { state, history, client } = room();
    const box = createSpatialObject('box', 0, 0);
    client.create(box);
    vi.advanceTimersByTime(2000);
    for (const x of [0.5, 1, 1.5]) {
      client.update(moved(box, x));
      vi.advanceTimersByTime(100);
    }
    expect(history.depth.get().undo).toBe(2);
    history.undo();
    expect(xOf(state, box.id)).toBe(0);
  });

  it('a new edit after an undo starts its own step and clears redo', () => {
    vi.useFakeTimers();
    const { state, history, client } = room();
    const box = createSpatialObject('box', 0, 0);
    client.create(box);
    vi.advanceTimersByTime(2000);
    client.update(moved(box, 1));
    history.undo();
    client.update(moved(box, 3));
    expect(history.depth.get()).toEqual({ undo: 2, redo: 0 });
    history.undo();
    expect(xOf(state, box.id)).toBe(0);
  });

  it('the same things edited together again, quickly, stay one step', () => {
    vi.useFakeTimers();
    const { state, history, client } = room();
    const a = createSpatialObject('a', 0, 0);
    const b = createSpatialObject('b', 1, 0);
    client.create(a);
    client.create(b);
    vi.advanceTimersByTime(2000);
    for (const x of [2, 3, 4]) {
      history.together(() => {
        client.update(moved(a, x));
        client.update(moved(b, x + 1));
      });
      vi.advanceTimersByTime(100);
    }
    expect(history.depth.get().undo).toBe(3);
    history.undo();
    expect(xOf(state, a.id)).toBe(0);
    expect(xOf(state, b.id)).toBe(1);
  });

  it('takes back everything done together in one step', () => {
    vi.useFakeTimers();
    const { state, history, client } = room();
    const a = createSpatialObject('a', 0, 0);
    const b = createSpatialObject('b', 1, 0);
    client.create(a);
    client.create(b);
    vi.advanceTimersByTime(2000);
    history.together(() => {
      client.remove(a.id);
      client.remove(b.id);
    });
    expect(state.subspace.objects).toHaveLength(0);
    const back = history.undo();
    expect(state.subspace.objects.map((o) => o.id).sort()).toEqual([a.id, b.id].sort());
    expect(back?.exists).toBe(true);
    history.redo();
    expect(state.subspace.objects).toHaveLength(0);
  });
});
