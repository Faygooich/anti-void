import { useRef } from 'react';
import type { GameStores } from '../../../game/GameStores';
import { useAnimationFrame, useStore } from '../../hooks';

/**
 * Names over Матии and speech bubbles over objects. React renders the elements; their
 * positions are written straight to `style.transform` every frame from the projected anchors,
 * so following the 3D world costs no React re-renders.
 */
export function WorldLabels(props: { stores: GameStores }) {
  const players = useStore(props.stores.players);
  const npcs = useStore(props.stores.npcNames);
  const bubbles = useStore(props.stores.bubbles);
  const refs = useRef(new Map<string, HTMLElement>());

  const self = players.find((p) => p.isSelf);
  const selfKey = self ? `player:${self.id}` : null;

  useAnimationFrame(() => {
    // Out in the void the others' names sink into the dark; the own one stays, like the Матия in her fog.
    const light = String(props.stores.voidLight.value);
    for (const [key, el] of refs.current) {
      const p = props.stores.anchors.points.get(key);
      if (!p || !p.visible) {
        el.style.opacity = '0';
        continue;
      }
      el.style.opacity = key === selfKey ? '1' : light;
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
    }
  });

  const bind = (key: string) => (el: HTMLElement | null) => {
    if (el) refs.current.set(key, el);
    // A new bubble in an old one's place may be bound before the old one lets go: keep the new one.
    else if (!refs.current.get(key)?.isConnected) refs.current.delete(key);
  };

  return (
    <div className="labels">
      {players.map((p) => (
        <div key={p.id} ref={bind(`player:${p.id}`)} className="label matia-name" style={{ opacity: 0 }}>
          {p.name}
        </div>
      ))}
      {npcs.map((n) => (
        <div key={n.id} ref={bind(`npc:${n.id}`)} className="label matia-name npc-name" style={{ opacity: 0 }}>
          {n.name}
        </div>
      ))}
      {bubbles.map((b) => (
        <div key={b.id} ref={bind(b.anchor)} className="bubble-wrap" style={{ position: 'absolute', left: 0, top: 0, opacity: 0 }}>
          {/* User text: always a text node, never HTML. */}
          <div className="bubble bubble-inner" style={{ position: 'relative' }}>
            {b.text}
          </div>
        </div>
      ))}
    </div>
  );
}
