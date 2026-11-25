import type { CoordMarker } from '../../game/editor/CoordMarkers';
import type { GameSession, Placement } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { objectFloorPosition, objectWorldPoint } from '../../interaction/context';
import type { InteractionAction } from '../../types/interaction';
import type { SubspaceObject } from '../../types/subspace';
import { ArrivalScheme } from './ArrivalScheme';
import { round } from './SpawnSection';
import { useHeightHandle, type HeightPoint } from './pointHeight';
import { PickButton, useArrivalLabel, useCoordMarkers } from './useCoordMarkers';

/**
 * A click on the floor or on an object's top as the point of an action with a height: where it is
 * across the room, measured from `from`. On an object's top the height comes with it; on the floor it stays as typed.
 */
function spot<A extends { x?: number; y?: number; z?: number }>(a: A, p: Extract<Placement, { kind: 'floor' }>, from: { x: number; y: number; z: number }): A {
  return { ...a, x: round(p.x - from.x), z: round(p.z - from.z), ...(p.y !== undefined ? { y: round(p.y - from.y) } : {}) };
}

type PointAction = Extract<InteractionAction, { type: 'moveMatia' | 'setSpawn' | 'moveObject' | 'goToSubspace' | 'showText' | 'spawnCopy' | 'walkTo' | 'sitOn' }>;

/** The actions whose fields are a place in the room (a line of text or a seat only when set at a point, a spawn unless dropped). */
export function isPointAction(a: InteractionAction): a is PointAction {
  return (
    a.type === 'moveMatia' ||
    a.type === 'moveObject' ||
    a.type === 'goToSubspace' ||
    a.type === 'spawnCopy' ||
    a.type === 'walkTo' ||
    (a.type === 'setSpawn' && a.mode !== 'reset') ||
    ((a.type === 'showText' || a.type === 'sitOn') && !!a.atPoint)
  );
}

/**
 * Under a rule step that sends something somewhere: shows in the room where that is, and lets it
 * be picked with a click. "Move object" is read against the object as it stands now — an offset
 * from its spot, or a spot on its own surface for a poster.
 */
export function ActionPoint(props: { action: PointAction; onChange(a: PointAction): void; game: GameSession; obj: SubspaceObject }) {
  const { t } = useI18n();
  const { action: a, obj, game } = props;
  const arrival = useArrivalLabel(game, a.type === 'goToSubspace' ? a.handle : '');

  let marker: CoordMarker | null = null;
  let what: 'floor' | 'surface' | 'space' = 'floor';
  let pick: (p: Placement) => PointAction | null;
  // A spot in the air (a text, a moved object, a seat) wears an arrow in the room to set its height.
  let height: HeightPoint | null = null;

  const room = game.session.client.state.subspace.room;
  if (a.type === 'moveMatia' || a.type === 'setSpawn') {
    const from = a.relative ? objectFloorPosition(obj, room) : { x: 0, z: 0 };
    const to = { x: from.x + a.x, y: typeof a.y === 'number' ? Math.max(0, a.y) : 0, z: from.z + a.z };
    const label = t(a.type === 'setSpawn' ? 'action_setSpawn' : 'action_moveMatia');
    const tone = a.type === 'setSpawn' ? 'spawn' : 'matia';
    marker = to.y > 0.05 ? { kind: 'space', ...to, label, tone } : { kind: 'floor', x: to.x, z: to.z, label, tone };
    what = 'space';
    // The height is above the floor as typed, never measured from the object.
    pick = (p) => (p.kind === 'floor' ? { ...a, x: round(p.x - from.x), z: round(p.z - from.z) } : null);
    height = { ...to, set: (y) => props.onChange({ ...a, y: round(Math.max(0, y)) }) };
  } else if (a.type === 'showText') {
    const from = a.relative ? objectWorldPoint(obj, room) : { x: 0, y: 0, z: 0 };
    const to = { x: from.x + (a.x ?? 0), y: from.y + (a.y ?? 0), z: from.z + (a.z ?? 0) };
    marker = to.y > 0.05 ? { kind: 'space', ...to, label: t('action_showText'), tone: 'object' } : { kind: 'floor', x: to.x, z: to.z, label: t('action_showText'), tone: 'object' };
    what = 'space';
    pick = (p) => (p.kind === 'floor' ? spot(a, p, from) : null);
    height = { ...to, set: (y) => props.onChange({ ...a, y: round(y - from.y) }) };
  } else if (a.type === 'sitOn') {
    // The seat: from the object (or the room's centre), like a text's point; it never sinks under the floor.
    const from = a.relative !== false ? objectWorldPoint(obj, room) : { x: 0, y: 0, z: 0 };
    const to = { x: from.x + (a.x ?? 0), y: Math.max(0, from.y + (a.y ?? 0)), z: from.z + (a.z ?? 0) };
    marker = { kind: 'space', ...to, label: t('marker_seat'), tone: 'matia' };
    what = 'space';
    pick = (p) => (p.kind === 'floor' ? spot(a, p, from) : null);
    height = { ...to, set: (y) => props.onChange({ ...a, y: round(Math.max(0, y) - from.y) }) };
  } else if (a.type === 'walkTo') {
    const from = a.relative ? objectFloorPosition(obj, room) : { x: 0, z: 0 };
    marker = { kind: 'floor', x: from.x + a.x, z: from.z + a.z, label: t('action_walkTo'), tone: 'matia' };
    pick = (p) => (p.kind === 'floor' ? { ...a, x: round(p.x - from.x), z: round(p.z - from.z) } : null);
  } else if (a.type === 'spawnCopy') {
    // Where the copy appears: on the floor, measured from this object (or from the room's centre).
    const from = a.relative ? objectFloorPosition(obj, room) : { x: 0, z: 0 };
    marker = { kind: 'floor', x: from.x + a.x, z: from.z + a.z, label: t('action_spawnCopy'), tone: 'object' };
    pick = (p) => (p.kind === 'floor' ? { ...a, x: round(p.x - from.x), z: round(p.z - from.z) } : null);
  } else if (a.type === 'goToSubspace') {
    if (a.customArrival && !a.toMenu && !arrival.elsewhere) marker = { kind: 'floor', x: a.x, z: a.z, label: arrival.label, tone: 'arrival' };
    pick = (p) => (p.kind === 'floor' ? { ...a, x: round(p.x), z: round(p.z) } : null);
  } else if (obj.kind !== 'wall') {
    const from = obj.position;
    const to = a.relative ? { x: from.x + a.x, y: from.y + a.y, z: from.z + a.z } : { x: a.x, y: a.y, z: a.z };
    marker = to.y > 0.05 ? { kind: 'space', ...to, label: t('action_moveObject'), tone: 'object' } : { kind: 'floor', x: to.x, z: to.z, label: t('action_moveObject'), tone: 'object' };
    what = 'space';
    const base = a.relative ? from : { x: 0, y: 0, z: 0 };
    pick = (p) => (p.kind === 'floor' ? spot(a, p, base) : null);
    height = { ...to, set: (y) => props.onChange({ ...a, y: round(y - base.y) }) };
  } else {
    // A poster moves over its own surface: x along it, y up it (towards the far wall on the floor).
    const from = obj.local;
    const to = a.relative ? { x: from.x + a.x, y: from.y + a.y } : { x: a.x, y: a.y };
    marker = { kind: 'surface', surface: obj.wallId, part: obj.part ?? 0, ...to, label: t('action_moveObject'), tone: 'object' };
    what = 'surface';
    pick = (p) => {
      const local = p.kind === 'floor' ? { x: p.x, y: -p.z } : p.wallId === obj.wallId && (p.part ?? 0) === (obj.part ?? 0) ? { x: p.x, y: p.y } : null;
      if (!local) return null;
      return { ...a, x: round(a.relative ? local.x - from.x : local.x), y: round(a.relative ? local.y - from.y : local.y) };
    };
  }

  // A coordinate that is a sum in braces has no place to show until the step runs.
  if ((a as { x?: unknown; y?: unknown; z?: unknown }) && [(a as { x?: unknown }).x, (a as { y?: unknown }).y, (a as { z?: unknown }).z].some((v) => typeof v === 'string')) {
    marker = null;
    height = null;
  }
  useCoordMarkers(game, marker ? [marker] : null);
  useHeightHandle(height);
  if (a.type === 'goToSubspace' && (!a.customArrival || a.toMenu)) return null;
  return (
    <>
      <PickButton
        game={game}
        what={what}
        surface={obj.kind === 'wall' ? obj.wallId : undefined}
        part={obj.kind === 'wall' ? (obj.part ?? 0) : undefined}
        tone={marker?.tone ?? 'ghost'}
        onPick={(p) => {
          const next = pick(p);
          if (next) props.onChange(next);
        }}
      />
      {a.type === 'goToSubspace' && arrival.elsewhere && <ArrivalScheme handle={a.handle} x={a.x} z={a.z} onChange={(p) => props.onChange({ ...a, ...p })} />}
    </>
  );
}
