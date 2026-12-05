import { liveText } from '../liveText';
import { npcListens } from '../../interaction/npcBrain';
import { MOVEMENT } from '../../config/player';
import { objectFloorPosition, reachDistance, zoneBase } from '../../interaction/context';
import { inZone } from '../../interaction/triggers';
import type { PlayerTrigger } from '../../network/protocol';
import type { SubspaceData, SubspaceObject } from '../../types/subspace';
import type { InteractionRule } from '../../types/interaction';
import { ancestors, byId } from '../../model/tree';

export interface DetectedTrigger {
  objectId: string;
  trigger: PlayerTrigger;
  /** For a zone: the rule whose zone was crossed. */
  ruleId?: string;
}

/**
 * Watches the local Матия against objects' rules and reports zone crossings and contacts
 * (touch). Detection is edge-based: standing inside a zone fires once, not every frame. The
 * authority then checks the distance and evaluates conditions and actions.
 */
export class TriggerDetector {
  private inside = new Set<string>();
  private touching = new Set<string>();
  /**
   * False right after arriving: the first look only notes which zones you are already standing
   * in. Otherwise stepping out of a Blinkie onto another one's "enter area" would bounce you back.
   */
  private settled = false;

  /**
   * Asked every frame: the room's objects by id and those the E key may reach, kept until the room
   * changes (the state replaces its list on every change). Built afresh for each object they cost
   * the square of the objects, several ms a frame in a room of a few hundred.
   */
  private cache: { objects: readonly SubspaceObject[]; all: ReadonlyMap<string, SubspaceObject>; interactable: SubspaceObject[] } | null = null;

  private lookup(objects: readonly SubspaceObject[]): NonNullable<TriggerDetector['cache']> {
    if (this.cache?.objects === objects) return this.cache;
    const all = byId(objects);
    // A leaderboard is read with E too.
    const interactable = objects.filter((o) => o.kind !== 'group' && (!!o.board || npcListens(o, 'interact') || listensUp(o, all, (r) => r.trigger.type === 'interact')));
    this.cache = { objects, all, interactable };
    return this.cache;
  }

  /** Call after the Матия appears somewhere new (arrival, teleport). */
  unsettle(): void {
    this.settled = false;
  }

  update(subspace: Readonly<SubspaceData>, x: number, z: number, touchedIds: readonly string[], y = 0): DetectedTrigger[] {
    const out: DetectedTrigger[] = [];
    const nowInside = new Set<string>();
    for (const obj of subspace.objects) {
      for (const rule of obj.rules) {
        if (!rule.enabled) continue;
        const t = rule.trigger;
        if (t.type !== 'zone') continue;
        const p = objectFloorPosition(obj, subspace.room);
        const key = `${obj.id}|${rule.id}`;
        const isIn = inZone(t, x - p.x, z - p.z, 0, y - zoneBase(obj));
        if (isIn) nowInside.add(key);
        const wasIn = this.inside.has(key);
        if (this.settled && isIn !== wasIn && (t.edge === 'in') === isIn) out.push({ objectId: obj.id, trigger: 'zone', ruleId: rule.id });
      }
    }
    this.inside = nowInside;
    this.settled = true;

    const nowTouching = new Set(touchedIds);
    for (const id of nowTouching) {
      if (this.touching.has(id)) continue;
      const { all } = this.lookup(subspace.objects);
      const obj = all.get(id);
      if (obj && listensUp(obj, all, (r) => r.trigger.type === 'touch')) out.push({ objectId: id, trigger: 'touch' });
    }
    this.touching = nowTouching;
    return dedupe(out);
  }

  /** The closest object within reach with a "Применил предмет" rule for a thing named `item`. */
  nearestUsable(subspace: Readonly<SubspaceData>, x: number, z: number, item: string, y = 0): SubspaceObject | null {
    let best: SubspaceObject | null = null;
    let bestD: number = MOVEMENT.interactRadius;
    const { all } = this.lookup(subspace.objects);
    for (const obj of subspace.objects) {
      if (obj.kind === 'group') continue;
      if (!listensUp(obj, all, (r, at) => r.trigger.type === 'useItem' && (!r.trigger.item.trim() || liveText.fill(r.trigger.item, at).trim() === item))) continue;
      const d = reachDistance(obj, subspace.room, x, y, z);
      if (d <= bestD) {
        best = obj;
        bestD = d;
      }
    }
    return best;
  }

  /** The closest object with an `interact` rule within reach, for the E key and its hint. */
  nearestInteractable(subspace: Readonly<SubspaceData>, x: number, z: number, y = 0): SubspaceObject | null {
    let best: SubspaceObject | null = null;
    let bestD: number = MOVEMENT.interactRadius;
    for (const obj of this.lookup(subspace.objects).interactable) {
      const d = reachDistance(obj, subspace.room, x, y, z);
      if (d <= bestD) {
        best = obj;
        bestD = d;
      }
    }
    return best;
  }
}

/** Whether an object, or a group around it, has an enabled rule pass takes (a group hears what is done to what is in it). */
function listensUp(obj: SubspaceObject, all: ReadonlyMap<string, SubspaceObject>, pass: (r: InteractionRule, at: SubspaceObject) => boolean): boolean {
  if (obj.rules.some((r) => r.enabled && pass(r, obj))) return true;
  if (!obj.parent) return false;
  return ancestors(obj, all).some((g) => g.rules.some((r) => r.enabled && pass(r, g)));
}

function dedupe(list: DetectedTrigger[]): DetectedTrigger[] {
  const seen = new Set<string>();
  return list.filter((t) => {
    const k = `${t.objectId}|${t.trigger}|${t.ruleId ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
