import { useState } from 'react';
import { useApp } from '../app/App';
import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE } from '../config/character';
import { MAX_FONT_BYTES, PIXEL_ART_MAX_SIDE } from '../model/profile';
import type { AssetStore } from '../storage/AssetStore';
import type { LookEditing } from '../ui/looks/LookControls';
import { isUsableFont, registerFileFont } from '../ui/profile/fonts';
import { pickFile } from '../utils/download';
import { inspectImage } from './imageValidation';

/** Where a look in a room takes its pictures and font files from: the room's own files. */
export function useLookEditing(assets: AssetStore): LookEditing {
  const app = useApp();
  const [uploading, setUploading] = useState(false);
  const takeImage = async (file: File) => {
    setUploading(true);
    try {
      const info = await inspectImage(file);
      if (!info.ok) {
        if (info.reason === 'tooBig') app.notify('fileTooBig', { mb: Math.round(MAX_IMAGE_BYTES / 1024 / 1024) }, 'error');
        else if (info.reason === 'tooLarge') app.notify('imageTooLarge', { max: MAX_IMAGE_SIDE }, 'error');
        else app.notify('imageUnreadable', undefined, 'error');
        return null;
      }
      const meta = await assets.importFile(file, file.name, 'image');
      return { id: meta.id, pixelated: Math.max(info.width, info.height) <= PIXEL_ART_MAX_SIDE };
    } finally {
      setUploading(false);
    }
  };
  return {
    uploading,
    assets,
    takeImage,
    async pickImage() {
      const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
      return file ? takeImage(file) : null;
    },
    async pickFont() {
      const file = await pickFile('.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2');
      if (!file) return null;
      if (file.size > MAX_FONT_BYTES) {
        app.notify('fontTooBig', { mb: Math.round(MAX_FONT_BYTES / 1024 / 1024) }, 'error');
        return null;
      }
      setUploading(true);
      try {
        if (!(await isUsableFont(file))) {
          app.notify('fontUnreadable', undefined, 'error');
          return null;
        }
        const meta = await assets.importFile(file, file.name, 'font');
        await registerFileFont(assets, meta.id);
        return meta.id;
      } finally {
        setUploading(false);
      }
    },
  };
}
