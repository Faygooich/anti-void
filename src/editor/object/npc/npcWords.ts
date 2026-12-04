import type { MessageKey } from '../../../i18n';
import type { NpcActivity, NpcBrain, NpcState, NpcWhen } from '../../../types/npc';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

const num = (v: number) => String(Math.round(v * 10) / 10);
const OPS: Record<string, string> = {
  eq: '=',
  neq: '≠',
  gt: '>',
  lt: '<',
  gte: '≥',
  lte: '≤',
  contains: '∋',
};

/** What a state's card says under its name: its activity in a few words ("бродит · 3 м · смотрит"). */
export function stateLine(s: NpcState, t: T): string {
  const a = activityLine(s.activity, t);
  return s.lookAtPlayer && s.activity.kind === 'stand' ? `${a} · ${t('npcSumLook')}` : a;
}

export function activityLine(a: NpcActivity, t: T): string {
  switch (a.kind) {
    case 'stand':
      return t('npcSum_stand');
    case 'wander':
      return t('npcSum_wander', { r: num(a.radius) });
    case 'patrol':
      return t('npcSum_patrol', { n: a.stops.length });
    case 'follow':
      return t('npcSum_follow');
    case 'sit':
      return t(a.pose === 'lie' ? 'npcSum_lie' : 'npcSum_sit');
    case 'goTo':
      return t('npcSum_goTo');
  }
}

/** What an arrow says: when it is taken. */
export function whenLine(w: NpcWhen, t: T, brain: NpcBrain): string {
  switch (w.type) {
    case 'playerNear':
      return t('npcW_playerNear', { r: num(w.radius) });
    case 'playerLeft':
      return t('npcW_playerLeft', { r: num(w.radius) });
    case 'click':
      return t('npcW_click');
    case 'interact':
      return t('npcW_interact');
    case 'arrived':
      return t('npcW_arrived');
    case 'after':
      return t('npcW_after', { s: num(w.seconds) });
    case 'signal':
      return t('npcW_signal', { name: w.name || '...' });
    case 'var':
      return t('npcW_var', {
        name: w.name || '...',
        op: OPS[w.op] ?? w.op,
        value: String(w.value),
      });
    case 'clock':
      return t('npcW_clock', {
        time: `${String(w.hours).padStart(2, '0')}:${String(w.minutes).padStart(2, '0')}`,
      });
    case 'dialogueEnd':
      return t('npcW_dialogueEnd', {
        name: brain.dialogues.find((d) => d.id === w.dialogue)?.name ?? '...',
      });
  }
}

/** A new arrow's «when», by kind, with sensible numbers. */
export function newWhen(type: NpcWhen['type'], brain: NpcBrain): NpcWhen {
  switch (type) {
    case 'playerNear':
      return { type, radius: 2 };
    case 'playerLeft':
      return { type, radius: 4 };
    case 'after':
      return { type, seconds: 5 };
    case 'signal':
      return { type, name: '' };
    case 'var':
      return { type, scope: 'subspace', name: '', op: 'eq', value: 1 };
    case 'clock':
      return { type, hours: 12, minutes: 0 };
    case 'dialogueEnd':
      return { type, dialogue: brain.dialogues[0]?.id ?? '' };
    default:
      return { type } as NpcWhen;
  }
}

/** A new activity of a kind, near `at` (where the NPC stands). */
export function newActivity(kind: NpcActivity['kind'], at: { x: number; z: number }): NpcActivity {
  switch (kind) {
    case 'stand':
      return { kind };
    case 'wander':
      return {
        kind,
        center: { x: at.x, z: at.z },
        radius: 3,
        pauseMin: 2,
        pauseMax: 6,
        gait: 'walk',
      };
    case 'patrol':
      return { kind, stops: [], mode: 'loop', gait: 'walk' };
    case 'follow':
      return { kind, distance: 1.2, gait: 'walk', notice: 8 };
    case 'sit':
      return { kind, pose: 'sit', objectId: null, gait: 'walk' };
    case 'goTo':
      return { kind, point: { x: at.x, z: at.z }, gait: 'walk' };
  }
}

export const ACTIVITY_KINDS = ['stand', 'wander', 'patrol', 'follow', 'sit', 'goTo'] as const;
export const WHEN_TYPES = ['interact', 'click', 'playerNear', 'playerLeft', 'arrived', 'after', 'dialogueEnd', 'signal', 'var', 'clock'] as const;
