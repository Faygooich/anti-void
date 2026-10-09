import type { CoordMarker } from '../../game/editor/CoordMarkers';
import type { GameSession, Placement } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { objectFloorPosition, objectWorldPoint } from '../../interaction/context';
import type { InteractionAction } from '../../types/interaction';
import type { SubspaceObject } from '../../types/subspace';
import { round } from './SpawnSection';
import { PickButton, useArrivalLabel, useCoordMarkers } from './useCoordMarkers';

type PointAction = Extract<InteractionAction, { type: 'moveMatia' | 'moveObject' | 'goToSubspace' | 'showText' | 'spawnCopy' | 'walkTo' }>;

/** The actions whose fields are a place in the room (a line of text only when it is shown at a point). */
export function isPointAction(a: InteractionAction): a is PointAction {
  return a.type === 'moveMatia' || a.type === 'moveObject' || a.type === 'goToSubspace' || a.type === 'spawnCopy' || a.type === 'walkTo' || (a.type === 'showText' && !!a.atPoint);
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
  let what: 'floor' | 'surface' = 'floor';
  let pick: (p: Placement) => PointAction | null;

  const room = game.session.client.state.subspace.room;
  if (a.type === 'moveMatia') {
    const from = a.relative ? objectFloorPosition(obj, room) : { x: 0, z: 0 };
    marker = { kind: 'floor', x: from.x + a.x, z: from.z + a.z, label: t('action_moveMatia'), tone: 'matia' };
    pick = (p) => (p.kind === 'floor' ? { ...a, x: round(p.x - from.x), z: round(p.z - from.z) } : null);
  } else if (a.type === 'showText') {
    const from = a.relative ? objectWorldPoint(obj, room) : { x: 0, y: 0, z: 0 };
    const to = { x: from.x + (a.x ?? 0), y: from.y + (a.y ?? 0), z: from.z + (a.z ?? 0) };
    marker = to.y > 0.05 ? { kind: 'space', ...to, label: t('action_showText'), tone: 'object' } : { kind: 'floor', x: to.x, z: to.z, label: t('action_showText'), tone: 'object' };
    // A click on the floor sets where it hangs across the room; the height stays as typed.
    pick = (p) => (p.kind === 'floor' ? { ...a, x: round(p.x - from.x), z: round(p.z - from.z) } : null);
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
    if (a.customArrival && !a.toMenu) marker = { kind: 'floor', x: a.x, z: a.z, label: arrival.label, tone: 'arrival' };
    pick = (p) => (p.kind === 'floor' ? { ...a, x: round(p.x), z: round(p.z) } : null);
  } else if (obj.kind === 'spatial') {
    const from = obj.position;
    const to = a.relative ? { x: from.x + a.x, y: from.y + a.y, z: from.z + a.z } : { x: a.x, y: a.y, z: a.z };
    marker = to.y > 0.05 ? { kind: 'space', ...to, label: t('action_moveObject'), tone: 'object' } : { kind: 'floor', x: to.x, z: to.z, label: t('action_moveObject'), tone: 'object' };
    // A click on the floor sets where it goes across the room; the height stays as typed.
    pick = (p) => (p.kind === 'floor' ? { ...a, x: round(a.relative ? p.x - from.x : p.x), z: round(a.relative ? p.z - from.z : p.z) } : null);
  } else {
    // A poster moves over its own surface: x along it, y up it (towards the far wall on the floor).
    const from = obj.local;
    const to = a.relative ? { x: from.x + a.x, y: from.y + a.y } : { x: a.x, y: a.y };
    marker = { kind: 'surface', surface: obj.wallId, ...to, label: t('action_moveObject'), tone: 'object' };
    what = 'surface';
    pick = (p) => {
      const local = p.kind === 'floor' ? { x: p.x, y: -p.z } : p.wallId === obj.wallId ? { x: p.x, y: p.y } : null;
      if (!local) return null;
      return { ...a, x: round(a.relative ? local.x - from.x : local.x), y: round(a.relative ? local.y - from.y : local.y) };
    };
  }

  useCoordMarkers(game, marker ? [marker] : null);
  if (a.type === 'goToSubspace' && (!a.customArrival || a.toMenu)) return null;
  return (
    <>
      <PickButton
        game={game}
        what={what}
        surface={obj.kind === 'wall' ? obj.wallId : undefined}
        tone={marker?.tone ?? 'ghost'}
        onPick={(p) => {
          const next = pick(p);
          if (next) props.onChange(next);
        }}
      />
      {a.type === 'goToSubspace' && arrival.elsewhere && <span className="tiny muted">{t('arrivalOtherRoomHint')}</span>}
    </>
  );
}
