import { useEffect, useState } from 'react';
import { headBox } from '../../app/kolpak';
import { PART_TILT_MAX, UNLOCKED_OFFSET_PX } from '../../config/character';
import { clampedPartOffset, partOffsetLimit } from '../../game/character/layout';
import { useI18n } from '../../i18n';
import { KOLPAK_SIZE, kolpakFit } from '../../model/kolpak';
import type { AssetStore } from '../../storage/AssetStore';
import type { BodyPartData, CharacterData } from '../../types/character';
import { Button, Slider, Toggle } from '../../ui/primitives/controls';
import type { CharacterUpdate } from './PartPanel';

/**
 * The New Year колпак in the Матия editor (model/kolpak.ts): its own element, not the headwear. Shown
 * or hidden, its size (30-250% of the fit to her head), shift and tilt; its picture is the author's
 * and can't be changed, so there is no upload here. «Как было» fits it to her head again.
 */
export function KolpakPanel(props: { character: CharacterData; update: CharacterUpdate; assets: AssetStore }) {
  const { t } = useI18n();
  const { character, update } = props;
  const part = character.parts.kolpak;
  const head = character.parts.head;
  // The fit to her head as it is drawn now: what 100% is and what «Как было» puts back.
  const [fit, setFit] = useState<BodyPartData | null>(null);
  useEffect(() => {
    let live = true;
    void headBox(props.assets, character)
      .catch(() => null)
      .then((box) => live && setFit(kolpakFit(character, box)));
    return () => {
      live = false;
    };
    // only the head's picture and size change the fit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.assets, head.sprite.assetId, head.sprite.frameWidth, head.sprite.frameHeight, head.scale, character.proportions.headSize]);

  const setPart = (patch: Partial<BodyPartData>) => update((c) => ({ ...c, parts: { ...c.parts, kolpak: { ...c.parts.kolpak, ...patch } } }));
  const base = fit?.scale ?? part.scale;
  const size = part.scale / base;
  const open = !!character.unlocked;
  const offsetLimit = open ? { x: UNLOCKED_OFFSET_PX, y: UNLOCKED_OFFSET_PX } : partOffsetLimit(character, 'kolpak');
  const offset = clampedPartOffset(character, 'kolpak');
  const px = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v)} px`;
  const changed = !!fit && (Math.abs(part.scale - fit.scale) > 1e-6 || part.offset.x !== fit.offset.x || part.offset.y !== fit.offset.y || (part.tilt ?? 0) !== 0);

  return (
    <div className="stack">
      <div className="stack-sm">
        <h3 className="h2">{t('part_kolpak')}</h3>
        <span className="tiny muted">{t('kolpakUntil')}</span>
      </div>
      <Toggle label={t('kolpakShown')} checked={part.enabled} onChange={(v) => setPart({ enabled: v })} />
      <Slider
        label={t('kolpakSize')}
        value={Math.min(KOLPAK_SIZE.max, Math.max(KOLPAK_SIZE.min, size))}
        min={KOLPAK_SIZE.min}
        max={KOLPAK_SIZE.max}
        step={0.01}
        format={(v) => `${Math.round(v * 100)}%`}
        onChange={(v) => setPart({ scale: v * base })}
      />
      <div className="stack-sm">
        <span className="h3 field-label">{t('offset')}</span>
        <Slider label="X" value={offset.x} min={-offsetLimit.x} max={offsetLimit.x} step={1} format={px} onChange={(v) => setPart({ offset: { x: v, y: offset.y } })} />
        <Slider label="Y" value={offset.y} min={-offsetLimit.y} max={offsetLimit.y} step={1} format={px} onChange={(v) => setPart({ offset: { x: offset.x, y: v } })} />
      </div>
      <Slider label={t('tilt')} value={part.tilt ?? 0} min={-PART_TILT_MAX} max={PART_TILT_MAX} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => setPart({ tilt: v })} />
      {changed && (
        <div className="row">
          <Button size="sm" variant="ghost" onClick={() => fit && setPart({ scale: fit.scale, offset: { ...fit.offset }, tilt: 0 })}>
            {t('kolpakAsWas')}
          </Button>
        </div>
      )}
    </div>
  );
}
