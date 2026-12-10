import type { ServerBackend } from '../../backend/ServerBackend';
import { borrowBestGraphics } from '../../game/graphics';
import { photoLightNow } from '../../game/photo/PhotoOverlay';
import { backdropOf, PHOTO_FINAL_SCALE, PHOTO_H, PHOTO_W, photoBackdropKey, type PhotoLight, type PhotoState } from '../../model/groupPhoto';
import type { CharacterData } from '../../types/character';
import type { AssetStore } from '../../storage/AssetStore';
import { PhotoStage } from './PhotoStage';
import { loadPhoto } from './photoStore';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Time for the light to settle; the most it waits for the room's and Матии's pictures; quiet time after the last one. */
const SETTLE_MS = 6000;
const MOST_MS = 120_000;
const QUIET_MS = 1500;

/**
 * The frozen photo drawn once, in the admin's browser, with the best graphics there are (whatever
 * the admin's own settings), at 3000×2000, and handed to the server as WebP; every player then
 * sees that one picture in the badge. Off screen: the admin sees nothing of it.
 */
export async function renderFinalPhoto(server: ServerBackend, assets: AssetStore, state: PhotoState): Promise<void> {
  const scene = state.scene;
  const host = state.entries[0]?.character;
  if (!scene || !host) return;
  const { png } = await drawOffscreen(assets, state, host, true);
  await server.photoSetFinal(await toWebp(png));
}

/**
 * The editor's backdrop: the copy of the room drawn once from the author's camera, with the best
 * graphics and no Матии, at the final picture's size, plus the room's light at that moment. Everyone's
 * editor then shows this picture and draws only the Матии over it (PhotoOverlay), so nobody's
 * device runs the room. Drawn by the admin's browser whenever the copy or the camera is new.
 */
export async function renderBackdrop(server: ServerBackend, assets: AssetStore, state: PhotoState, host: CharacterData): Promise<void> {
  const scene = state.scene;
  if (!scene?.camera) return;
  const key = photoBackdropKey(scene);
  const { png, light } = await drawOffscreen(assets, state, host, false);
  await server.photoSetBackdrop(await toWebp(png, 0.88), key, light);
}

let drawingKey: string | null = null;
/** A key that failed is tried again only after this long (not on every answer from the server). */
const RETRY_MS = 60_000;
const failed = new Map<string, number>();

/**
 * The admin's browser draws the backdrop by itself when the copy of the room or the camera is new
 * (one at a time; a key already being drawn is not drawn twice), then asks for the photo again.
 */
export function ensureBackdrop(server: ServerBackend, assets: AssetStore, state: PhotoState, host: CharacterData): void {
  const scene = state.scene;
  if (state.frozen || !scene?.camera || backdropOf(scene)) return;
  const key = photoBackdropKey(scene);
  if (drawingKey !== null || Date.now() - (failed.get(key) ?? 0) < RETRY_MS) return;
  drawingKey = key;
  void renderBackdrop(server, assets, state, host)
    .catch((err) => {
      failed.set(key, Date.now());
      console.warn('[photo] the backdrop was not drawn:', err instanceof Error ? err.message : err);
    })
    // the camera may have changed meanwhile: the newest photo asks for its own backdrop
    .finally(() => {
      drawingKey = null;
      void loadPhoto(server, true).catch(() => undefined);
    });
}

/** The room from the camera, off screen, with the best graphics; its Матии too when `figures`. */
async function drawOffscreen(assets: AssetStore, state: PhotoState, host: CharacterData, figures: boolean): Promise<{ png: Blob; light: PhotoLight }> {
  const scene = state.scene!;
  const holder = document.createElement('div');
  holder.style.cssText = `position:fixed;left:-${PHOTO_W * 2}px;top:0;width:${PHOTO_W}px;height:${PHOTO_H}px;pointer-events:none;`;
  const zoomed = document.createElement('div');
  zoomed.style.cssText = 'position:absolute;inset:0;';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'width:100%;height:100%;display:block;';
  const layer = document.createElement('div');
  zoomed.appendChild(canvas);
  holder.append(zoomed, layer);
  document.body.appendChild(holder);
  const giveBack = borrowBestGraphics();
  const stage = new PhotoStage(canvas, layer, zoomed, assets, () => undefined);
  try {
    // the whole room: things out of the frame still cast their shadows into it
    await stage.open(scene, host, scene.camera);
    stage.setEntries(figures ? state.entries : [], '');
    const start = performance.now();
    await sleep(SETTLE_MS);
    // every picture in (no white placeholders on the shot), and a moment more for the last to be drawn
    let quietSince = 0;
    while (performance.now() - start < MOST_MS) {
      const busy = stage.roomWaiting() > 0 || (figures && !stage.figuresReady());
      if (busy) quietSince = 0;
      else if (!quietSince) quietSince = performance.now();
      else if (performance.now() - quietSince >= QUIET_MS) break;
      await sleep(300);
    }
    if (stage.roomWaiting() > 0) console.warn(`[photo] ${stage.roomWaiting()} pictures of the room never came; drawn without them`);
    else console.info(`[photo] every picture came in ${Math.round(performance.now() - start)} ms`);
    // the light as the room's own frame left it (another stage on the page writes the same uniforms)
    const light = await new Promise<PhotoLight>((resolve) => {
      const off = stage.game!.onFrame(() => {
        off();
        resolve(photoLightNow());
      });
    });
    const png = await stage.shot(PHOTO_W * PHOTO_FINAL_SCALE, PHOTO_H * PHOTO_FINAL_SCALE);
    return { png, light };
  } finally {
    stage.dispose();
    giveBack();
    holder.remove();
  }
}

async function toWebp(png: Blob, quality = 0.92): Promise<Blob> {
  const bmp = await createImageBitmap(png);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  const webp = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', quality));
  return webp && webp.type === 'image/webp' ? webp : png;
}
