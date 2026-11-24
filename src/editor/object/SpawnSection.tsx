import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import type { SpawnPoint } from '../../types/subspace';
import { NumberField, Section } from '../../ui/primitives/controls';
import { debounce } from '../../utils/timing';
import { PickButton, useCoordMarkers } from './useCoordMarkers';
import { shapeOf } from '../../model/roomShape';

/** Same pacing as the other room edits: typing streams, remote echoes of our own edits don't jump back. */
const SEND_DEBOUNCE_MS = 90;
const LOCAL_EDIT_GRACE_MS = 600;

export interface SpawnEdit {
  spawn: SpawnPoint;
  set(spawn: SpawnPoint): void;
}

/**
 * The room's spawn point as the editor sees it: follows the room, applies our own edits at once,
 * and keeps its green marker in the room for as long as the editor is open.
 */
export function useSpawn(game: GameSession): SpawnEdit {
  const { t } = useI18n();
  const client = game.session.client;
  const [spawn, setSpawn] = useState<SpawnPoint>(() => client.state.subspace.spawn);
  const lastLocalEdit = useRef(0);
  const send = useMemo(() => debounce((s: SpawnPoint) => client.setSpawn(s), SEND_DEBOUNCE_MS), [client]);

  useEffect(() => {
    const sync = () => {
      if (Date.now() - lastLocalEdit.current < LOCAL_EDIT_GRACE_MS) return;
      setSpawn(client.state.subspace.spawn);
    };
    const a = client.state.events.on('op', ({ op }) => (op.op === 'spawnSet' || op.op === 'roomUpdate') && sync());
    const b = client.state.events.on('reset', sync);
    // Before an undo: send what is still in flight, then show what the room becomes.
    const c = client.history.events.on('flush', () => {
      send.flush();
      lastLocalEdit.current = 0;
    });
    return () => {
      a();
      b();
      c();
      send.flush();
    };
  }, [client, send]);

  useCoordMarkers(game, [spawn.h ? { kind: 'space', x: spawn.x, y: spawn.h, z: spawn.y, label: t('marker_spawn'), tone: 'spawn' } : { kind: 'floor', x: spawn.x, z: spawn.y, label: t('marker_spawn'), tone: 'spawn' }]);

  return {
    spawn,
    set: (next) => {
      lastLocalEdit.current = Date.now();
      setSpawn(next);
      send(next);
    },
  };
}

/** Room tab: where Матии come in. Typed in, or picked with a click on the floor. */
export function SpawnSection(props: { game: GameSession; edit: SpawnEdit }) {
  const { t } = useI18n();
  const { spawn, set } = props.edit;
  // The room's bounding box (a room drawn from cells needn't sit round the middle); the server keeps the spawn on the floor itself.
  const room = props.game.session.client.state.subspace.room;
  const box = shapeOf(room).box;
  const height = room.height;
  return (
    <Section title={t('section_spawn')} help="spawn" defaultOpen>
      <PickButton game={props.game} what="floor" tone="spawn" label={t('setSpawn')} onPick={(p) => p.kind === 'floor' && set({ ...spawn, x: round(p.x), y: round(p.z) })} />
      <div className="grid-2">
        <NumberField label="X" value={spawn.x} min={box.minX} max={box.maxX} step={0.1} onChange={(x) => set({ ...spawn, x })} />
        <NumberField label="Z" value={spawn.y} min={box.minZ} max={box.maxZ} step={0.1} onChange={(y) => set({ ...spawn, y })} />
        <NumberField label="Y" value={spawn.h ?? 0} min={0} max={height} step={0.1} onChange={(h) => set(withHeight(spawn, h))} />
      </div>
    </Section>
  );
}

/** The height as saved: none at all on the floor, so a room that never used it stays as it was. */
function withHeight(spawn: SpawnPoint, h: number): SpawnPoint {
  const flat: SpawnPoint = { x: spawn.x, y: spawn.y };
  return h > 0 ? { ...flat, h } : flat;
}

/** Picked spots are kept to millimetres so the fields read cleanly. */
export function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}
