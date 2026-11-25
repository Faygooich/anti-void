import type { ServerBackend } from '../../backend/ServerBackend';
import { borrowBestGraphics } from '../../game/graphics';
import { PHOTO_FINAL_SCALE, PHOTO_H, PHOTO_W, type PhotoState } from '../../model/groupPhoto';
import type { AssetStore } from '../../storage/AssetStore';
import { PhotoStage } from './PhotoStage';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Time for the room's pictures to come and the light to settle, and the most it may wait. */
const SETTLE_MS = 6000;
const MOST_MS = 40_000;

/**
 * The frozen photo drawn once, in the admin's browser, with the best graphics there are (whatever
 * the admin's own settings), at 3000×2000, and handed to the server as WebP; every player then
 * sees that one picture in the badge. Off screen: the admin sees nothing of it.
 */
export async function renderFinalPhoto(server: ServerBackend, assets: AssetStore, state: PhotoState): Promise<void> {
  const scene = state.scene;
  const host = state.entries[0]?.character;
  if (!scene || !host) return;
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
    await stage.open(scene, host, scene.camera);
    stage.setEntries(state.entries, '');
    const start = performance.now();
    await sleep(SETTLE_MS);
    while (!stage.figuresReady() && performance.now() - start < MOST_MS) await sleep(500);
    const png = await stage.shot(PHOTO_W * PHOTO_FINAL_SCALE, PHOTO_H * PHOTO_FINAL_SCALE);
    await server.photoSetFinal(await toWebp(png));
  } finally {
    stage.dispose();
    giveBack();
    holder.remove();
  }
}

async function toWebp(png: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(png);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  const webp = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.92));
  return webp && webp.type === 'image/webp' ? webp : png;
}
