import * as THREE from 'three';
import { useEffect, useRef } from 'react';
import type { GameSession } from '../../game/GameSession';
import { groupsOf } from '../../model/groups';
import { useStore } from '../../ui/hooks';
import { colliderEdit, colliderView } from './colliderView';
import { frameEdges } from './colliderFrame';
import './collider.css';

const tmp = new THREE.Vector3();

/**
 * The colliders in the room as pen frames in ink, the way the transform tool draws its handles:
 * the whole room's when the button is on (the picked object's bolder), the picked object's alone
 * while its collider is edited by hand, and none otherwise. A box is its
 * bottom, its top and four posts; a cylinder two rings and four posts. Drawn through everything.
 */
export function ColliderOverlay(props: { game: GameSession }) {
  const { game } = props;
  const view = useStore(colliderView);
  const svg = useRef<SVGSVGElement>(null);
  const picked = useRef<SVGPathElement>(null);
  const pickedCore = useRef<SVGPathElement>(null);
  const others = useRef<SVGPathElement>(null);

  useEffect(() => {
    const camera = game.engine.camera;
    return game.onFrame(() => {
      const el = svg.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const state = game.session.client.state;
      const e = game.stores.editor.get();
      const mine = new Set<string>();
      if (e.selectedId) mine.add(e.selectedId);
      else if (e.groupId) groupsOf(state.subspace.objects).get(e.groupId)?.members.forEach((o) => mine.add(o.id));
      const roomH = state.subspace.room.height;
      const toScreen = (x: number, y: number, z: number) => {
        tmp.set(x, y, z).project(camera);
        return { x: ((tmp.x + 1) / 2) * rect.width, y: ((1 - tmp.y) / 2) * rect.height, behind: tmp.z > 1 };
      };
      // Hidden unless the room's button is on or the picked object's collider is being edited by hand
      // (editing a zone is not that: it draws its own box).
      const edit = colliderEdit.get();
      const showMine = view.all || (edit.on && !edit.zone);
      if (!showMine) {
        picked.current?.setAttribute('d', '');
        pickedCore.current?.setAttribute('d', '');
        others.current?.setAttribute('d', '');
        return;
      }
      let dMine = '';
      let dOthers = '';
      let n = 0;
      for (const b of game.roomColliders()) {
        const isMine = !!b.id && mine.has(b.id);
        if (!isMine && !view.all) continue;
        const d = frameEdges(b, roomH, toScreen, (n++ % 3) - 1);
        if (d === null) continue;
        if (isMine) dMine += d;
        else dOthers += d;
      }
      picked.current?.setAttribute('d', dMine);
      pickedCore.current?.setAttribute('d', dMine);
      others.current?.setAttribute('d', dOthers);
    });
  }, [game, view.all]);

  return (
    <svg ref={svg} className="collider-overlay" aria-hidden>
      <path ref={others} className="co-others" />
      <path ref={picked} className="co-ink" />
      <path ref={pickedCore} className="co-core" />
    </svg>
  );
}

