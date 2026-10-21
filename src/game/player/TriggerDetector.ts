import { liveText } from '../liveText';
import { npcListens } from '../../interaction/npcBrain';
import { MOVEMENT } from '../../config/player';
import { objectFloorPosition } from '../../interaction/context';
import { inZone } from '../../interaction/triggers';
import type { PlayerTrigger } from '../../network/protocol';
import type { SubspaceData, SubspaceObject } from '../../types/subspace';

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

  /** Call after the Матия appears somewhere new (arrival, teleport). */
  unsettle(): void {
    this.settled = false;
  }

  update(subspace: Readonly<SubspaceData>, x: number, z: number, touchedIds: readonly string[]): DetectedTrigger[] {
    const out: DetectedTrigger[] = [];
    const nowInside = new Set<string>();
    for (const obj of subspace.objects) {
      for (const rule of obj.rules) {
        if (!rule.enabled) continue;
        const t = rule.trigger;
        if (t.type !== 'zone') continue;
        const p = objectFloorPosition(obj, subspace.room);
        const key = `${obj.id}|${rule.id}`;
        const isIn = inZone(t, x - p.x, z - p.z);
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
      const obj = subspace.objects.find((o) => o.id === id);
      if (obj?.rules.some((r) => r.enabled && r.trigger.type === 'touch')) out.push({ objectId: id, trigger: 'touch' });
    }
    this.touching = nowTouching;
    return dedupe(out);
  }

  /** The closest object within reach with a "Применил предмет" rule for a thing named `item`. */
  nearestUsable(subspace: Readonly<SubspaceData>, x: number, z: number, item: string): SubspaceObject | null {
    let best: SubspaceObject | null = null;
    let bestD: number = MOVEMENT.interactRadius;
    for (const obj of subspace.objects) {
      if (!obj.rules.some((r) => r.enabled && r.trigger.type === 'useItem' && (!r.trigger.item.trim() || liveText.fill(r.trigger.item, obj).trim() === item))) continue;
      const p = objectFloorPosition(obj, subspace.room);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d <= bestD) {
        best = obj;
        bestD = d;
      }
    }
    return best;
  }

  /** The closest object with an `interact` rule within reach, for the E key and its hint. */
  nearestInteractable(subspace: Readonly<SubspaceData>, x: number, z: number): SubspaceObject | null {
    let best: SubspaceObject | null = null;
    let bestD: number = MOVEMENT.interactRadius;
    for (const obj of subspace.objects) {
      // A leaderboard is read with E too.
      if (!obj.board && !npcListens(obj, 'interact') && !obj.rules.some((r) => r.enabled && r.trigger.type === 'interact')) continue;
      const p = objectFloorPosition(obj, subspace.room);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d <= bestD) {
        best = obj;
        bestD = d;
      }
    }
    return best;
  }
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
