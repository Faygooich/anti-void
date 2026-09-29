import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Engine } from '../../game/Engine';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import { TextureCache } from '../../game/rendering/TextureCache';
import { characterAssetIds } from '../../model/character';
import { resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData, EmoteId } from '../../types/character';

/** A narrow field of view, like the home Матия's: sprites stay flat and true to their drawing. */
const FOV = 6;
const PITCH = THREE.MathUtils.degToRad(8);
/** The least room between two Матии, in their heights (more Матии than fit widen the view). */
const MIN_GAP = 0.62;
/** Seconds between a Матия's own little gestures (at random in this range). */
const GESTURE_EVERY: [number, number] = [5, 13];

/**
 * «Мои Матии»: the chosen Матии standing together on one live stage — one WebGL canvas for the
 * whole block. Each breathes and sways in its own temperament and now and then plays one of its
 * gestures; they face the middle of the group. Nothing to click: it is to look at. The stage
 * sleeps while it is out of sight.
 */
export function MatiaStage(props: { matias: readonly CharacterData[]; assets: AssetStore }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const key = props.matias.map((m) => `${m.id}:${m.modifiedAt}`).join('|');

  useEffect(() => {
    const el = canvas.current;
    if (!el || props.matias.length === 0) return;
    const engine = new Engine(el, { transparent: true });
    const textures = new TextureCache(props.assets, engine.maxAnisotropy);
    const cam = engine.camera;
    cam.fov = FOV;
    cam.near = 1;
    cam.far = 5000;

    const n = props.matias.length;
    const actors = props.matias.map((character, i) => {
      const r = new SpriteCharacterRenderer(textures, character);
      r.setDrawOrder(100 + i * 40, 1);
      engine.scene.add(r.root);
      const gestures = (() => {
        const p = resolveProfile(character);
        return (p.idleGags && p.idleGags.length > 0 ? p.idleGags : p.emotes) as EmoteId[];
      })();
      // Left of the middle look right, right of it look left; the middle one picks.
      const side = i - (n - 1) / 2;
      const facing: 1 | -1 = side < 0 ? 1 : side > 0 ? -1 : Math.random() < 0.5 ? 1 : -1;
      return { r, gestures, facing, next: 1.5 + Math.random() * GESTURE_EVERY[1] };
    });

    // Standing in a row, each in the middle of its column — the names under the stage are in
    // equal columns too, so each stands right over its own. The camera frames their height;
    // more Матии than fit side by side widen the view instead.
    const layout = () => {
      const tallest = Math.max(1, ...actors.map((a) => a.r.height));
      const aspect = Math.max(0.2, cam.aspect);
      const viewH = Math.max(tallest * 1.35, (n * tallest * MIN_GAP) / aspect);
      const step = (viewH * aspect) / n;
      actors.forEach((a, i) => a.r.root.position.set((i - (n - 1) / 2) * step, 0, 0));
      const dist = viewH / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
      cam.position.set(0, tallest * 0.5 + Math.sin(PITCH) * dist, Math.cos(PITCH) * dist);
      cam.lookAt(0, tallest * 0.5, 0);
      cam.updateProjectionMatrix();
    };

    engine.add((dt) => {
      for (const a of actors) {
        a.next -= dt;
        if (a.next <= 0 && a.gestures.length > 0 && !a.r.emote) {
          a.r.playEmote(a.gestures[Math.floor(Math.random() * a.gestures.length)]!);
          a.next = GESTURE_EVERY[0] + Math.random() * (GESTURE_EVERY[1] - GESTURE_EVERY[0]);
        }
        a.r.update(dt, { speed: 0, walkSpeed: 1, motion: 'idle', grounded: true, facing: a.facing, cameraYaw: 0, lift: 0 });
      }
    });

    // The pictures first (another player's Матии may not be on this device yet), then the show.
    let alive = true;
    void props.assets
      .ensure(props.matias.flatMap(characterAssetIds))
      .catch(() => undefined)
      .then(() => {
        if (!alive) return;
        for (const a of actors) a.r.setCharacter(a.r.data);
        layout();
      });
    layout();
    const resize = new ResizeObserver(() => layout());
    resize.observe(el);

    // Asleep while nobody can see it.
    const seen = new IntersectionObserver(([e]) => (e?.isIntersecting ? engine.start() : engine.stop()));
    seen.observe(el);

    return () => {
      alive = false;
      seen.disconnect();
      resize.disconnect();
      for (const a of actors) a.r.dispose();
      engine.dispose();
    };
    // The stage is rebuilt when the Матии (or their drawings) change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, props.assets]);

  return (
    <div className="pf-stage">
      <canvas ref={canvas} className="pf-stage-canvas" />
    </div>
  );
}
