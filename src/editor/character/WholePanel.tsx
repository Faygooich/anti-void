import { useEffect } from 'react';
import { useApp } from '../../app/App';
import { TEMPER_LIBRARY_MAX } from '../../config/character';
import { Icon } from '../../ui/icons';
import { pressKeys } from '../../ui/screens/menuKit';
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
  /** Opens «Темпераменты» on this one ('new': with a new one made). */
  onTempers(first: string): void;
}) {
  const { t, lang } = useI18n();
  const app = useApp();
  const backend = useStore(app.backend);
  const library = useStore(app.tempers);
  useEffect(() => {
    if (!library && props.tab === 'character') void app.loadTempers();
  }, [app, library, props.tab]);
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
  // Her own temperament is hers even before she is saved into the library.
  const worn = character.customProfile && character.customProfile.id === character.profileId ? character.customProfile : null;
  const own = worn ? [worn, ...(library ?? []).filter((p) => p.id !== worn.id)] : (library ?? []);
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
          <div className="row">
            <span className="h3 grow">{t('tp_mine')}</span>
            <Button size="sm" variant="ghost" onClick={() => props.onTempers(active.id)}>
              {t('tp_edit')}
            </Button>
          </div>
          {own.map((p) => (
            <button key={p.id} type="button" className="profile-card" aria-pressed={p.id === active.id} onClick={() => update((c) => ({ ...c, profileId: p.id, customProfile: p }))}>
              <strong>{p.name[lang] || t('tp_noName')}</strong>
            </button>
          ))}
          {own.length < TEMPER_LIBRARY_MAX ? (
            <div className="world-row sub-row sub-new" role="button" tabIndex={0} onClick={() => props.onTempers('new')} onKeyDown={pressKeys(() => props.onTempers('new'))}>
              <span className="world-icon sub-row-sign">
                <Icon name="plus" size={18} />
              </span>
              <strong className="grow">{t('tp_newName')}</strong>
              <span className="tiny muted">{t('tp_count', { n: own.length, max: TEMPER_LIBRARY_MAX })}</span>
            </div>
          ) : (
            <span className="tiny muted">{t('tp_full', { max: TEMPER_LIBRARY_MAX })}</span>
          )}
          <span className="h3 tp-presets-head">{t('tp_presets')}</span>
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
