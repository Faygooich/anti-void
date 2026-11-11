import { useEffect, useId, useRef } from 'react';
import type { CoordMarker, MarkerTone } from '../../game/editor/CoordMarkers';
import type { GameSession, Placement } from '../../game/GameSession';
import type { PickWhat } from '../../game/GameStores';
import { useI18n } from '../../i18n';
import { normalizeHandle } from '../../model/handle';
import type { SurfaceId } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import { Button } from '../../ui/primitives/controls';

/**
 * Shows `markers` in the room while the calling form is on screen: they follow its values and go
 * away with it. Pass null (or []) to show nothing.
 */
export function useCoordMarkers(game: GameSession, markers: CoordMarker[] | null): void {
  const owner = useId();
  const key = JSON.stringify(markers ?? []);
  useEffect(() => {
    game.setMarkers(owner, JSON.parse(key) as CoordMarker[]);
  }, [game, owner, key]);
  useEffect(() => () => game.setMarkers(owner, null), [game, owner]);
}

/**
 * "Pick on the scene": arms a one-shot pick of a spot in the room. `what` limits it to the floor or
 * to one surface; a spot that doesn't fit is ignored and the pick stays armed. A second press
 * cancels, and so does Esc.
 */
export function PickButton(props: {
  game: GameSession;
  what: PickWhat;
  /** For `what: 'surface'`: the one surface that counts. */
  surface?: SurfaceId;
  /** With `surface` a wall: only spots on this stretch of it (a room drawn from cells may have several on one side). */
  part?: number;
  tone: MarkerTone;
  label?: string;
  onPick(p: Placement): void;
}) {
  const { t } = useI18n();
  const id = useId();
  const editor = useStore(props.game.stores.editor);
  const armed = editor.placing && editor.pickId === id;
  // The click comes later: by then the form may have moved on, so the latest callback answers it.
  const onPick = useRef(props.onPick);
  onPick.current = props.onPick;
  // Leaving the form lets go of its pick.
  useEffect(() => () => {
    const e = props.game.stores.editor.get();
    if (e.placing && e.pickId === id) props.game.setPlacing(null);
  }, [props.game, id]);

  const accept = (p: Placement): boolean => {
    if (props.what === 'any') return true;
    if (props.what === 'floor' || props.what === 'space') return p.kind === 'floor';
    return props.surface === 'floor' ? p.kind === 'floor' : p.kind === 'wall' && p.wallId === props.surface && (p.part ?? 0) === (props.part ?? 0);
  };

  const arm = () =>
    props.game.setPlacing(
      (p) => {
        onPick.current(p);
        props.game.setPlacing(null);
      },
      { accept, tone: props.tone, id, what: props.what },
    );

  return (
    <Button size="sm" variant={armed ? 'accent' : 'default'} onClick={() => (armed ? props.game.setPlacing(null) : arm())}>
      {armed ? t('pickCancel') : (props.label ?? t('pickOnScene'))}
    </Button>
  );
}

/** "Arrival", or "Arrival in @handle" when a Blinkie leads to another subspace. */
export function useArrivalLabel(game: GameSession, rawHandle: string): { label: string; elsewhere: boolean } {
  const { t } = useI18n();
  const room = useStore(game.session.client.room);
  const handle = normalizeHandle(rawHandle);
  const elsewhere = !!handle && handle !== room.handle;
  return { label: elsewhere ? t('marker_arrivalTo', { handle: `@${handle}` }) : t('marker_arrival'), elsewhere };
}
