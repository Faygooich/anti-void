import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { EMOTE_NAMES } from '../../model/emotes';
import { pickableProfiles, resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData, EmoteId } from '../../types/character';
import { useStore } from '../../ui/hooks';
import { Button } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { ParticleSlots } from './ParticleSlots';
import type { CharacterUpdate } from './PartPanel';
import { ProportionsPanel } from './ProportionsPanel';
import { RedrawSettings } from './RedrawSettings';

export const WHOLE_TABS = ['proportions', 'character', 'emotes', 'particles', 'contour'] as const;
export type WholeTab = (typeof WHOLE_TABS)[number];

/**
 * The card of «Настройки Матии»: what is not about one part. Its sections are pills on top, one shown
 * at a time.
 */
export function WholePanel(props: {
  character: CharacterData;
  update: CharacterUpdate;
  assets: AssetStore;
  tab: WholeTab;
  onTab(t: WholeTab): void;
  onEmote(id: EmoteId): void;
  onRedraw(): void;
}) {
  const { t, lang } = useI18n();
  const backend = useStore(useApp().backend);
  const { character, update } = props;
  const label: Record<WholeTab, string> = {
    proportions: t('proportions'),
    character: t('med_character'),
    emotes: t('emotes'),
    particles: t('particles'),
    contour: t('med_contour'),
  };
  // Admin-only temperaments are listed for admins only (rooms enforce it too).
  const profiles = pickableProfiles(backend?.account.role === 'admin');
  const active = resolveProfile(character);
  return (
    <div className="stack">
      <h2 className="h2">{t('med_whole')}</h2>
      <div className="part-list" role="tablist">
        {WHOLE_TABS.map((k) => (
          <button key={k} type="button" role="tab" className="part-pill" aria-pressed={props.tab === k} aria-selected={props.tab === k} onClick={() => props.onTab(k)}>
            {label[k]}
          </button>
        ))}
        {props.tab === 'character' && <InfoTip id={['characterHint']} title={t('med_character')} />}
        {props.tab === 'emotes' && <InfoTip id="emotes" title={t('emotes')} />}
      </div>
      {props.tab === 'proportions' && <ProportionsPanel character={character} update={update} />}
      {props.tab === 'character' && (
        <div className="stack-sm stagger">
          {profiles.map((p) => (
            <button key={p.id} type="button" className="profile-card" aria-pressed={p.id === active.id} onClick={() => update((c) => ({ ...c, profileId: p.id }))}>
              <strong>{p.name[lang]}</strong>
              <span className="small muted">{p.description[lang]}</span>
            </button>
          ))}
        </div>
      )}
      {props.tab === 'emotes' && (
        <div className="stack-sm">
          <div className="med-keys">
            {active.emotes.map((e, i) => (
              <Button key={e} size="sm" onClick={() => props.onEmote(e)}>
                <span className="kbd">{(i + 1) % 10}</span>
                {EMOTE_NAMES[e][lang]}
              </Button>
            ))}
          </div>
        </div>
      )}
      {props.tab === 'particles' && <ParticleSlots character={character} update={update} assets={props.assets} />}
      {props.tab === 'contour' && <RedrawSettings character={character} update={update} onPlay={props.onRedraw} />}
    </div>
  );
}
