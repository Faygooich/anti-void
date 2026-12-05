import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { SpriteCharacterRenderer } from '../game/character/SpriteCharacterRenderer';
import { syncAmbienceBlock } from '../game/ambience/lightingChunk';
import { TextureCache } from '../game/rendering/TextureCache';
import { characterAssetIds } from '../model/character';
import type { AssetStore } from '../storage/AssetStore';
import type { CharacterData } from '../types/character';

/*
 * A still picture of a whole Матия, standing, for a card in «Мои Матии»: drawn once by the game's own
 * renderer on one hidden canvas (a WebGL context for every card would be too many), kept for the
 * session. A new drawing of her (modifiedAt) is a new picture.
 */

/** The picture's size, px: the cover of a card is 4 wide by 4.13 high. */
const W = 280;
const H = 289;
/** A narrow lens, like the profile's stage: the sprites stay flat and true to their drawing. */
const FOV = 6;
const PITCH = THREE.MathUtils.degToRad(8);
/** How long to wait for her pictures before drawing whatever came. */
const WAIT_MS = 5000;

interface Studio {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  textures: TextureCache;
}
let studio: Studio | null = null;
let studioAssets: AssetStore | null = null;
let queue: Promise<unknown> = Promise.resolve();
const shots = new Map<string, Promise<string | null>>();
const done = new Map<string, string | null>();

const keyOf = (c: CharacterData) => `${c.id}:${c.modifiedAt}`;
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

function open(assets: AssetStore): Studio | null {
  if (studio && studioAssets === assets) return studio;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    gl.setPixelRatio(1);
    gl.setSize(W, H, false);
    gl.outputColorSpace = THREE.SRGBColorSpace;
    gl.localClippingEnabled = true;
    gl.setClearColor(0x000000, 0);
    const camera = new THREE.PerspectiveCamera(FOV, W / H, 1, 5000);
    studio = { gl, scene: new THREE.Scene(), camera, textures: new TextureCache(assets, gl.capabilities.getMaxAnisotropy()) };
    studioAssets = assets;
    return studio;
  } catch {
    return null; // no WebGL: the cards show the face instead
  }
}

async function shoot(character: CharacterData, assets: AssetStore): Promise<string | null> {
  const st = open(assets);
  if (!st) return null;
  await assets.ensure(characterAssetIds(character)).catch(() => undefined);
  const r = new SpriteCharacterRenderer(st.textures, character);
  st.scene.add(r.root);
  try {
    const t0 = performance.now();
    while (!r.picturesReady && performance.now() - t0 < WAIT_MS) await nextFrame();
    // Two seconds of standing still, so a turn (art drawn facing the other way) and the pose have settled.
    for (let i = 0; i < 60; i++) r.update(1 / 30, { speed: 0, walkSpeed: 1, motion: 'idle', grounded: true, facing: 1, cameraYaw: 0, lift: 0 });
    r.root.updateMatrixWorld(true);
    const h = Math.max(0.4, r.height);
    const box = new THREE.Box3().setFromObject(r.root);
    const width = Number.isFinite(box.min.x) ? box.max.x - box.min.x : h * 0.6;
    const cx = Number.isFinite(box.min.x) ? (box.min.x + box.max.x) / 2 : 0;
    const viewH = Math.max(h * 1.12, ((width * 1.08) / W) * H);
    const dist = viewH / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    st.camera.position.set(cx, h * 0.5 + Math.sin(PITCH) * dist, Math.cos(PITCH) * dist);
    st.camera.lookAt(cx, h * 0.5, 0);
    st.camera.updateProjectionMatrix();
    // Its own renderer: the room's light and fog are copied into the shared block for it too.
    syncAmbienceBlock();
    st.gl.render(st.scene, st.camera);
    const blob = await new Promise<Blob | null>((res) => st.gl.domElement.toBlob(res, 'image/png'));
    return blob ? URL.createObjectURL(blob) : null;
  } finally {
    st.scene.remove(r.root);
    r.dispose();
  }
}

/** The whole Матия as a picture (an object URL), drawn one at a time. */
export function matiaShot(character: CharacterData, assets: AssetStore): Promise<string | null> {
  const key = keyOf(character);
  let p = shots.get(key);
  if (!p) {
    p = queue.then(() => shoot(character, assets)).catch(() => null);
    queue = p;
    shots.set(key, p);
    void p.then((url) => done.set(key, url));
  }
  return p;
}

/** The picture of a Матия for her card: null until it is drawn (and if it can't be). */
export function useMatiaShot(character: CharacterData, assets: AssetStore): string | null {
  const key = keyOf(character);
  const [url, setUrl] = useState<string | null>(() => done.get(key) ?? null);
  useEffect(() => {
    let alive = true;
    setUrl(done.get(key) ?? null);
    void matiaShot(character, assets).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
    // The picture follows the drawing (`key`), not every new object of the same Матия.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, assets]);
  return url;
}
