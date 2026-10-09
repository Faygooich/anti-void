import type { InteractionAction, ObjectTarget } from '../types/interaction';
import type { SubspaceObject } from '../types/subspace';

/** A signal one object's rule sends and another object's rule listens to. */
export interface SignalEdge {
  from: string;
  to: string;
  name: string;
}

export const edgeKey = (e: SignalEdge) => `${e.from}>${e.to}>${e.name}`;

/** The objects a target reaches, the way the engine picks them. */
function reached(target: ObjectTarget | undefined, fallback: ObjectTarget['kind'], from: SubspaceObject, objects: readonly SubspaceObject[]): readonly SubspaceObject[] {
  const kind = target?.kind ?? fallback;
  switch (kind) {
    case 'self':
      return [from];
    case 'object':
      return objects.filter((o) => o.id === (target as { id: string }).id);
    case 'group':
      return objects.filter((o) => o.group?.id === (target as { id: string }).id);
    case 'tag': {
      const tag = (target as { tag: string }).tag;
      return tag ? objects.filter((o) => o.tags?.includes(tag)) : [];
    }
    case 'all':
      return objects;
  }
}

/** Which signal names each object listens to (its enabled-or-not signal rules alike: the map shows wiring). */
function listeners(objects: readonly SubspaceObject[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const o of objects) {
    for (const r of o.rules) {
      if (r.trigger.type !== 'signal' || !r.trigger.name) continue;
      let names = out.get(o.id);
      if (!names) out.set(o.id, (names = new Set()));
      names.add(r.trigger.name);
    }
  }
  return out;
}

/**
 * Every wire of the room: "Отправить сигнал" to whom it reaches, and the signals a menu's buttons
 * or a question's answer send back to their own object. Only wires that someone listens to.
 */
export function signalEdges(objects: readonly SubspaceObject[]): SignalEdge[] {
  const hears = listeners(objects);
  const edges = new Map<string, SignalEdge>();
  const add = (from: string, to: string, name: string) => {
    if (!name || !hears.get(to)?.has(name)) return;
    const e = { from, to, name };
    edges.set(edgeKey(e), e);
  };
  const walk = (o: SubspaceObject, list: readonly InteractionAction[]) => {
    for (const a of list) {
      if (a.type === 'sendSignal') for (const r of reached(a.target, 'all', o, objects)) add(o.id, r.id, a.name);
      else if (a.type === 'showMenu') for (const b of a.buttons) add(o.id, o.id, b.signal);
      else if (a.type === 'askPlayer') add(o.id, o.id, a.signal);
    }
  };
  for (const o of objects) for (const r of o.rules) walk(o, [...r.actions, ...(r.else ?? [])]);
  return [...edges.values()];
}
