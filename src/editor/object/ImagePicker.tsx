import { useState } from 'react';
import { MAX_IMAGE_BYTES } from '../../config/character';
import { useI18n } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import { DropZone } from '../../ui/dnd';
import { DrawButton } from '../../ui/drawing/DrawDialog';
import { Button, Note } from '../../ui/primitives/controls';
import { pickFile } from '../../utils/download';
import { inspectImage } from '../imageValidation';
import { useAssetUrl } from '../useAssetUrl';

/** A picture slot: thumbnail, upload/replace/remove, drop a file onto it. */
export function ImagePicker(props: { assetId: string | null; onChange(id: string | null): void; assets: AssetStore; label: string; emptyLabel: string }) {
  const { t } = useI18n();
  const { assetId, onChange, assets } = props;
  const url = useAssetUrl(assets, assetId);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const uploadFile = async (file: File) => {
    setBusy(true);
    try {
      const info = await inspectImage(file);
      if (!info.ok) return setProblem(info.reason === 'tooBig' ? t('fileTooBig', { mb: Math.round(MAX_IMAGE_BYTES / 1048576) }) : t('imageUnreadable'));
      const meta = await assets.importFile(file, file.name, 'image');
      setProblem(null);
      onChange(meta.id);
    } catch {
      setProblem(t('imageUnreadable'));
    } finally {
      setBusy(false);
    }
  };

  const upload = async () => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (file) await uploadFile(file);
  };

  return (
    <>
      <DropZone className="row" kinds={['image']} disabled={busy} hint={t('dropImage')} onFiles={([f]) => void uploadFile(f!)} onReject={() => setProblem(t('imageUnreadable'))}>
        <div className="thumb">{url ? <img src={url} alt="" /> : <span />}</div>
        <div className="stack-sm grow">
          <span className="small">{assetId ? props.label : props.emptyLabel}</span>
          <div className="row-wrap">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void upload()}>
              {busy ? t('imageProcessing') : assetId ? t('replaceImage') : t('uploadImage')}
            </Button>
            <DrawButton disabled={busy} base={{ assets, assetId }} onFile={(f) => void uploadFile(f)} />
            {assetId && !busy && (
              <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
                {t('removeImage')}
              </Button>
            )}
          </div>
          <span className="tiny muted">{t('orDragHere')}</span>
        </div>
      </DropZone>
      {problem && <Note tone="error">{problem}</Note>}
    </>
  );
}
