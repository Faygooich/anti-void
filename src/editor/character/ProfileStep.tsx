import { useI18n } from '../../i18n';
import { EMOTE_NAMES } from '../../model/emotes';
import { useApp } from '../../app/App';
import { pickableProfiles, resolveProfile } from '../../model/profiles';
import { useStore } from '../../ui/hooks';
import type { CharacterData, EmoteId } from '../../types/character';
import type { AssetStore } from '../../storage/AssetStore';
import { Button } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { ParticleSlots } from './ParticleSlots';
import { RedrawSettings } from './RedrawSettings';
import type { CharacterUpdate } from './PartPanel';

/** "Какой темперамент у Матии?" — temperament cards; the live preview shows the choice at once. */
export function ProfileStep(props: { character: CharacterData; update: CharacterUpdate; onEmote(id: EmoteId): void; onRedraw(): void; assets: AssetStore }) {
  const { t, lang } = useI18n();
  const backend = useStore(useApp().backend);
  // Admin-only temperaments are listed for admins only (rooms enforce it too).
  const profiles = pickableProfiles(backend?.account.role === 'admin');
  const active = resolveProfile(props.character);
  return (
    <div className="stack">
      <div className="stack-sm">
        <h2 className="h2 field-label">
          {t('characterQuestion')}
          <InfoTip id={['characterHint']} title={t('characterQuestion')} />
        </h2>
      </div>
      <div className="stack-sm stagger">
        {profiles.map((p) => (
          <button
            key={p.id}
            type="button"
            className="profile-card"
            aria-pressed={p.id === active.id}
            onClick={() => props.update((c) => ({ ...c, profileId: p.id }))}
          >
            <strong>{p.name[lang]}</strong>
            <span className="small muted">{p.description[lang]}</span>
          </button>
        ))}
      </div>
      <div className="stack-sm">
        <span className="h3 field-label">
          {t('emotes')}
          <InfoTip id="emotes" title={t('emotes')} />
        </span>
        <div className="row-wrap">
          {active.emotes.map((e) => (
            <Button key={e} size="sm" onClick={() => props.onEmote(e)}>
              {EMOTE_NAMES[e][lang]}
            </Button>
          ))}
        </div>
      </div>
      <ParticleSlots character={props.character} update={props.update} assets={props.assets} />
      <RedrawSettings character={props.character} update={props.update} onPlay={props.onRedraw} />
    </div>
  );
}
