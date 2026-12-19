import { useState } from 'react';
import { useApp } from '../../app/App';
import { earnedEmotes } from '../../app/earnedEmotes';
import { useI18n } from '../../i18n';
import { EMOTE_NAMES } from '../../model/emotes';
import { isLoopEmote } from '../../game/character/emoteTable';
import { LoopTag } from '../../ui/primitives/LoopTag';
import { isAdminEmote, isEarnedEmote, pickableProfiles } from '../../model/profiles';
import { EMOTE_SPEED } from '../../model/schemas';
import { EMOTE_IDS, type AnimationProfile, type EmoteId } from '../../types/character';
import { useStore } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { Dropdown } from '../../ui/primitives/Dropdown';
import { Button, Slider } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';

/** Keys 1..0. */
export const EMOTE_SLOTS = 10;

/**
 * «Эмоции» of an own temperament, in place of its rows: the keys 1..0 with a tempo each, and every
 * emote there is with a search and a temperament to look through. A press on an emote plays it on the
 * big Матия; «+» puts it on the first free key.
 */
export function TemperEmotes(props: { temper: AnimationProfile; change(fn: (p: AnimationProfile) => AnimationProfile): void; onPlay(id: EmoteId): void; onDone(): void }) {
  const { t, lang } = useI18n();
  const backend = useStore(useApp().backend);
  const earned = useStore(earnedEmotes);
  const admin = backend?.account.role === 'admin';
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState<string>('all');
  const { temper, change } = props;
  const keys = temper.emotes;
  const presets = pickableProfiles(admin);
  // Admin-only ones for admins, earned ones for whoever earned them (rooms drop them from anyone else).
  const allowed = (id: EmoteId) => (admin || !isAdminEmote(id)) && (!isEarnedEmote(id) || earned.includes(id));
  const source = presets.find((p) => p.id === from);
  const pool = source ? [...new Set([...source.emotes, ...(source.idleGags ?? [])])] : EMOTE_IDS;
  const q = query.trim().toLowerCase();
  const list = pool.filter((id) => allowed(id) && (!q || EMOTE_NAMES[id][lang].toLowerCase().includes(q))).sort((a, b) => EMOTE_NAMES[a][lang].localeCompare(EMOTE_NAMES[b][lang], lang));

  const put = (id: EmoteId) => change((p) => (p.emotes.includes(id) || p.emotes.length >= EMOTE_SLOTS ? p : { ...p, emotes: [...p.emotes, id] }));
  const drop = (i: number) =>
    change((p) => {
      const id = p.emotes[i]!;
      const speed = { ...p.emoteSpeed };
      delete speed[id];
      return { ...p, emotes: p.emotes.filter((_, j) => j !== i), emoteSpeed: Object.keys(speed).length ? speed : undefined };
    });
  const swap = (i: number, j: number) =>
    change((p) => {
      if (j < 0 || j >= p.emotes.length) return p;
      const e = [...p.emotes];
      [e[i], e[j]] = [e[j]!, e[i]!];
      return { ...p, emotes: e };
    });
  const tempo = (id: EmoteId, v: number) => change((p) => ({ ...p, emoteSpeed: { ...p.emoteSpeed, [id]: v } }));

  /** ▶ as in «Занятия»: shows the emote on the big Матия. */
  const tryBtn = (id: EmoteId) => (
    <Button size="sm" variant="ghost" className="btn-icon tp-try" title={t('tp_try', { name: EMOTE_NAMES[id][lang] })} aria-label={t('tp_try', { name: EMOTE_NAMES[id][lang] })} onClick={() => props.onPlay(id)}>
      <Icon name="play" size={14} />
    </Button>
  );
  return (
    <div className="stack">
      <div className="row">
        <h2 className="h2 grow">{t('emotes')}</h2>
        <InfoTip id="tpEmotes" title={t('emotes')} />
        <Button size="sm" variant="primary" onClick={props.onDone}>
          {t('tp_done')}
        </Button>
      </div>

      <div className="stack-sm tp-keys">
        {keys.map((id, i) => (
          <div key={id} className="tp-key">
            <div className="row">
              {tryBtn(id)}
              <span className="kbd">{(i + 1) % 10}</span>
              <span className="tp-emote-name grow">{EMOTE_NAMES[id][lang]}</span>
              {isLoopEmote(id) && <LoopTag />}
              <button type="button" className="med-eye" aria-label={t('tp_up')} title={t('tp_up')} disabled={i === 0} onClick={() => swap(i, i - 1)}>
                <Icon name="up" size={14} />
              </button>
              <button type="button" className="med-eye" aria-label={t('tp_down')} title={t('tp_down')} disabled={i === keys.length - 1} onClick={() => swap(i, i + 1)}>
                <Icon name="down" size={14} />
              </button>
              <button type="button" className="med-eye" aria-label={t('tp_takeOff')} title={t('tp_takeOff')} onClick={() => drop(i)}>
                <Icon name="close" size={14} />
              </button>
            </div>
            <Slider
              label={t('tp_tempo')}
              value={temper.emoteSpeed?.[id] ?? 1}
              min={EMOTE_SPEED.min}
              max={EMOTE_SPEED.max}
              step={0.05}
              format={(v) => `${(Math.round(v * 100) / 100).toString().replace('.', lang === 'ru' ? ',' : '.')}x`}
              onChange={(v) => tempo(id, v)}
            />
          </div>
        ))}
        {keys.length < EMOTE_SLOTS && <span className="tiny muted">{t('tp_keysFree', { n: EMOTE_SLOTS - keys.length })}</span>}
      </div>

      <div className="row tp-find">
        <input className="input tp-search" value={query} placeholder={t('tp_search')} aria-label={t('tp_search')} onChange={(e) => setQuery(e.target.value)} />
        <Dropdown<string> value={from} aria-label={t('tp_from')} options={[{ value: 'all', label: t('tp_fromAll') }, ...presets.map((p) => ({ value: p.id, label: p.name[lang] }))]} onChange={setFrom} />
      </div>
      <div className="tp-emotes">
        {list.map((id) => {
          const on = keys.includes(id);
          return (
            <div key={id} className="tp-emote">
              {tryBtn(id)}
              <span className="tp-emote-name grow">{EMOTE_NAMES[id][lang]}</span>
              {isLoopEmote(id) && <LoopTag />}
              <button
                type="button"
                className="med-eye"
                disabled={on || keys.length >= EMOTE_SLOTS}
                aria-label={on ? t('tp_onKey') : t('tp_putOn')}
                title={on ? t('tp_onKey') : keys.length >= EMOTE_SLOTS ? t('tp_keysFull') : t('tp_putOn')}
                onClick={() => put(id)}
              >
                <Icon name={on ? 'check' : 'plus'} size={14} />
              </button>
            </div>
          );
        })}
        {!list.length && <span className="small muted">{t('tp_nothing')}</span>}
      </div>
    </div>
  );
}
