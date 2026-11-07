import { useEffect, useRef } from 'react';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import { prefersReducedMotion } from '../motion/spring';
import { HomeMatiaController } from './HomeMatiaController';
import './homeMatia.css';

/**
 * The showcase of «Мои Матии»: the home screen's live Матия «в рамке» (see HomeMatiaController's
 * `boxed`). Left alone she stands, walks, stands and runs, round again, with a gesture of hers now
 * and then. She looks at the cursor, flinches from pokes, likes strokes, stretches when a limb is
 * pulled, can be picked up and thrown against the box's walls, sulks, high-fives. She never leaves the
 * box: no outings, guests, sitting or sleeping. Another Матия chosen is redrawn in her place.
 */
export function ShowcaseMatia(props: { character: CharacterData; assets: AssetStore; className?: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctrlRef = useRef<HomeMatiaController | null>(null);
  const initial = useRef(props.character);

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const ctrl = new HomeMatiaController(canvas, box, props.assets, initial.current, {
      boxed: true,
      greet: true,
      daysAway: null,
      reducedMotion: prefersReducedMotion(),
    });
    ctrlRef.current = ctrl;
    // A handle for the e2e checks (?e2e=1 only).
    if (new URLSearchParams(location.search).has('e2e')) (window as unknown as { __showcaseMatia?: HomeMatiaController }).__showcaseMatia = ctrl;
    return () => {
      ctrl.dispose();
      ctrlRef.current = null;
    };
  }, [props.assets]);

  useEffect(() => {
    ctrlRef.current?.setCharacter(props.character);
  }, [props.character]);

  return (
    <div ref={boxRef} className={`showcase-matia ${props.className ?? ''}`}>
      <canvas ref={canvasRef} />
    </div>
  );
}
