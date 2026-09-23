import { useEffect, useRef } from 'react';
import { MOVEMENT } from '../../config/player';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import { Engine } from '../../game/Engine';
import { TextureCache } from '../../game/rendering/TextureCache';
import { resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData, EmoteId } from '../../types/character';
import type { MotionState } from '../../types/player';
import { Spring } from '../../ui/motion/spring';
import { cameraSpring } from '../../ui/motion/tokens';

export type StageDemo = 'idle' | 'walk' | 'run';

/** Seconds between turns while demonstrating a walk, so the paper-flip turn is visible too. */
const TURN_EVERY = 3.2;

/**
 * A small live 3D preview: the same SpriteCharacterRenderer as in the game, on the page
 * background, walking in place when asked. Updates in real time as the character changes.
 */
export function CharacterStage(props: {
  character: CharacterData;
  assets: AssetStore;
  demo: StageDemo;
  emote: { id: EmoteId; nonce: number } | null;
  className?: string;
  /** Show an arrow for the direction the Матия is walking (the editor's facing check). */
  showDirection?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const arrowRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<SpriteCharacterRenderer | null>(null);
  const demoRef = useRef(props.demo);
  demoRef.current = props.demo;
  const initial = useRef(props.character);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new Engine(canvas);
    const textures = new TextureCache(props.assets, engine.maxAnisotropy);
    const renderer = new SpriteCharacterRenderer(textures, initial.current);
    rendererRef.current = renderer;
    engine.scene.add(renderer.root);
    const focus = new Spring(1, cameraSpring);
    let facing: 1 | -1 = 1;
    let turnClock = 0;
    engine.add((dt) => {
      const demo = demoRef.current;
      const profile = resolveProfile(renderer.data);
      const walk = MOVEMENT.walkSpeed * profile.walkSpeed;
      const speed = demo === 'idle' ? 0 : demo === 'walk' ? walk : walk * MOVEMENT.runMultiplier;
      turnClock += dt;
      if (demo !== 'idle' && turnClock > TURN_EVERY) {
        turnClock = 0;
        facing = facing === 1 ? -1 : 1;
      }
      const motion: MotionState = demo === 'idle' ? 'idle' : demo;
      renderer.update(dt, { speed, walkSpeed: walk, motion, grounded: true, facing, cameraYaw: 0, lift: 0 });
      const arrow = arrowRef.current;
      if (arrow) {
        arrow.dataset.dir = facing === 1 ? 'right' : 'left';
        arrow.style.opacity = demo === 'idle' ? '0' : '1';
      }
      // Frame the whole Матия whatever its height; glide when proportions change.
      focus.target = Math.max(0.6, renderer.height);
      const h = focus.update(dt);
      engine.camera.position.set(0, h * 0.62, h * 2.9 + 1.2);
      engine.camera.lookAt(0, h * 0.5, 0);
    });
    engine.start();
    return () => {
      renderer.dispose();
      textures.dispose();
      engine.dispose();
      rendererRef.current = null;
    };
  }, [props.assets]);

  useEffect(() => {
    rendererRef.current?.setCharacter(props.character);
  }, [props.character]);

  useEffect(() => {
    if (props.emote) rendererRef.current?.playEmote(props.emote.id);
  }, [props.emote]);

  return (
    <div className={props.className} style={{ position: 'relative' }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      {props.showDirection && (
        <div ref={arrowRef} className="walk-arrow" aria-hidden>
          <span />
        </div>
      )}
    </div>
  );
}
