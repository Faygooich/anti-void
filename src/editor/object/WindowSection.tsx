import { useI18n } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import type { SubspaceObject, WallObject } from '../../types/subspace';
import { Section, Toggle } from '../../ui/primitives/controls';
import { ImagePicker } from './ImagePicker';
import type { ObjectUpdate } from './ObjectEditorPanel';

/**
 * Turns a wall object into a window: it cuts a hole in its wall, shaped by an alpha mask. The
 * object's own picture, if any, stays on top as the frame.
 */
export function WindowSection(props: { obj: WallObject; set(o: SubspaceObject): void; update: ObjectUpdate; assets: AssetStore }) {
  const { t } = useI18n();
  const { obj, set, update, assets } = props;
  const cut = obj.cutout;

  const setMask = async (mask: string | null) => {
    update(obj.id, (o) => (o.kind === 'wall' && o.cutout ? { ...o, cutout: { ...o.cutout, mask } } : o));
    // A window without a frame takes the mask's proportions, keeping its height.
    const meta = mask && !obj.sprite.assetId ? await assets.getMeta(mask) : null;
    if (!meta?.width || !meta.height) return;
    update(obj.id, (o) => (o.kind === 'wall' && o.cutout?.mask === mask ? { ...o, size: { w: Number(((o.size.h * meta.width) / meta.height).toFixed(3)), h: o.size.h } } : o));
  };

  const toggle = (on: boolean) => {
    set({ ...obj, cutout: on ? { mask: null, invert: false } : undefined });
  };

  return (
    <Section title={t('windowSection')} defaultOpen={!!cut}>
      <Toggle label={t('windowCut')} checked={!!cut} onChange={toggle} />
      {cut ? (
        <>
          <ImagePicker assetId={cut.mask} onChange={(mask) => void setMask(mask)} assets={assets} label={t('windowMask')} emptyLabel={t('windowNoMask')} />
          <Toggle label={t('windowInvert')} checked={cut.invert} onChange={(invert) => set({ ...obj, cutout: { ...cut, invert } })} />
          <span className="tiny muted">{t('windowMaskHint')}</span>
          <span className="tiny muted">{t('windowFrameHint')}</span>
        </>
      ) : (
        <span className="tiny muted">{t('windowCutHint')}</span>
      )}
    </Section>
  );
}
