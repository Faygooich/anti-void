import { useI18n, type MessageKey } from '../../i18n';
import { profileParticles, type ParticleKey } from '../../model/particles';
import { resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import { DropZone } from '../../ui/dnd';
import { DrawButton } from '../../ui/drawing/DrawDialog';
import { Button } from '../../ui/primitives/controls';
import { pickFile } from '../../utils/download';
import { inspectImage } from '../imageValidation';
import { useAssetUrl } from '../useAssetUrl';
import type { CharacterUpdate } from './PartPanel';
import { Icon } from '../../ui/icons';

/** What the drawn default of a particle looks like, shown in its empty slot. */
const DRAWN: Record<ParticleKey, string> = { z: 'z', '…': '…', '♥': '♥', '✦': '✦', '!': '!', '?': '?', '♪': '♪', ring: '◯' };
const LABEL: Record<ParticleKey, MessageKey> = {
  z: 'particle_z',
  '…': 'particle_dots',
  '♥': 'particle_heart',
  '✦': 'particle_sparkle',
  '!': 'particle_bang',
  '?': 'particle_question',
  '♪': 'particle_note',
  ring: 'particle_ring',
};

function Slot(props: { k: ParticleKey; assetId: string | null; assets: AssetStore; onChange(id: string | null): void }) {
  const { t } = useI18n();
  const url = useAssetUrl(props.assets, props.assetId);
  const take = async (file: File) => {
    const info = await inspectImage(file);
    if (!info.ok) return;
    props.onChange((await props.assets.importFile(file, file.name, 'image')).id);
  };
  const choose = async () => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (file) await take(file);
  };
  return (
    <DropZone className="particle-slot" kinds={['image']} hint={t('dropImage')} onFiles={([f]) => void take(f!)}>
      <span className="particle-face" aria-hidden>
        {url ? <img src={url} alt="" /> : DRAWN[props.k]}
      </span>
      <span className="small grow">{t(LABEL[props.k])}</span>
      <Button size="sm" onClick={() => void choose()}>
        {t('chooseFile')}
      </Button>
      <DrawButton base={{ assets: props.assets, assetId: props.assetId }} onFile={(f) => void take(f)} />
      {props.assetId && (
        <Button size="sm" variant="ghost" aria-label={t('particleReset')} title={t('particleReset')} onClick={() => props.onChange(null)}>
          <Icon name="close" />
        </Button>
      )}
    </DropZone>
  );
}

/**
 * The temperament's particles — the "z" of the Sleepy one, the Diva's hearts — each with a slot
 * for a picture of the owner's own. Shown only for temperaments that have any.
 */
export function ParticleSlots(props: { character: CharacterData; update: CharacterUpdate; assets: AssetStore }) {
  const { t } = useI18n();
  const keys = profileParticles(resolveProfile(props.character));
  if (!keys.length) return null;
  const set = (k: ParticleKey, id: string | null) =>
    props.update((c) => {
      const next = { ...(c.particles ?? {}) };
      if (id) next[k] = id;
      else delete next[k];
      return { ...c, particles: next };
    });
  return (
    <div className="stack-sm">
      <span className="h3">{t('particles')}</span>
      <span className="small muted">{t('particlesHint')}</span>
      {keys.map((k) => (
        <Slot key={k} k={k} assetId={props.character.particles?.[k] ?? null} assets={props.assets} onChange={(id) => set(k, id)} />
      ))}
    </div>
  );
}
