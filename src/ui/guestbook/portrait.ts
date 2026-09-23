import * as THREE from 'three';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import { TextureCache } from '../../game/rendering/TextureCache';
import { characterAssetIds } from '../../model/character';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';

const W = 160;
const H = 200;
/** Textures load asynchronously: keep rendering until they're in (or give up and use what's there). */
const SETTLE_MS = 900;

/**
 * A small transparent PNG of a Матия standing still — the portrait next to a guestbook entry.
 * Rendered offscreen with the same renderer as the game, so it looks exactly like the Матия.
 */
export async function renderPortrait(character: CharacterData, assets: AssetStore): Promise<Blob | null> {
  await assets.ensure(characterAssetIds(character));
  const canvas = document.createElement('canvas');
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    return null; // no WebGL: the entry simply has no portrait
  }
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, W / H, 0.1, 50);
  const textures = new TextureCache(assets, 1);
  const matia = new SpriteCharacterRenderer(textures, character);
  scene.add(matia.root);
  const h = Math.max(0.6, matia.height);
  camera.position.set(0, h * 0.55, h * 2.5 + 0.8);
  camera.lookAt(0, h * 0.5, 0);
  const input = { speed: 0, walkSpeed: 1, motion: 'idle' as const, grounded: true, facing: 1 as const, cameraYaw: 0, lift: 0 };
  const start = performance.now();
  while (performance.now() - start < SETTLE_MS) {
    matia.update(1 / 60, input);
    renderer.render(scene, camera);
    await new Promise((r) => setTimeout(r, 60));
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  matia.dispose();
  textures.dispose();
  renderer.dispose();
  return blob;
}
