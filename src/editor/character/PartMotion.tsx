import { useI18n, type MessageKey } from '../../i18n';
import { LAG_S } from '../../game/character/partTune';
import { builtinProfile, motionParts } from '../../model/profileParts';
import { resolveProfile } from '../../model/profiles';
import { PART_TUNE } from '../../model/schemas';
import type { AnimationProfile, BodyPartId, CharacterData, MotionPart, PartNumber, PartTune, TunePart } from '../../types/character';
import { MOTION_PARTS, TUNE_PARTS } from '../../types/character';
import { Section, Slider, Toggle } from '../../ui/primitives/controls';
import { newId } from '../../utils/random';
import type { CharacterUpdate } from './PartPanel';

/** One number of the character a part's card can turn: which motion part, which number, its range and unit. */
interface Knob {
  part: MotionPart;
  key: PartNumber;
  label: MessageKey;
  min: number;
  max: number;
  unit: 'deg' | 'cm' | 'x';
}

const DEG = Math.PI / 180;
const arm: Knob[] = [
  { part: 'idle', key: 'armSpread', label: 'knob_armSpread', min: -10 * DEG, max: 20 * DEG, unit: 'deg' },
  { part: 'walk', key: 'armSwing', label: 'knob_armSwing', min: 0, max: 60 * DEG, unit: 'deg' },
  { part: 'run', key: 'armSwing', label: 'knob_armSwing', min: 0, max: 60 * DEG, unit: 'deg' },
];
const leg: Knob[] = [
  { part: 'walk', key: 'stepRate', label: 'knob_steps', min: 0.5, max: 2, unit: 'x' },
  { part: 'run', key: 'stepRate', label: 'knob_steps', min: 0.5, max: 2, unit: 'x' },
];
/**
 * The temperament's own numbers each part's card turns, in the group of their state. The lean on the
 * run is the torso's «Наклон» now (one slider for one thing).
 */
const KNOBS: Partial<Record<BodyPartId, Knob[]>> = {
  leftArm: arm,
  rightArm: arm,
  leftLeg: leg,
  rightLeg: leg,
  head: [
    { part: 'idle', key: 'headMotion', label: 'knob_headSway', min: 0, max: 12 * DEG, unit: 'deg' },
    { part: 'walk', key: 'headMotion', label: 'knob_headSway', min: 0, max: 12 * DEG, unit: 'deg' },
  ],
  torso: [
    { part: 'walk', key: 'bodySway', label: 'knob_sway', min: 0, max: 10 * DEG, unit: 'deg' },
    { part: 'walk', key: 'bounce', label: 'knob_bounce', min: 0, max: 0.12, unit: 'cm' },
  ],
};

/** «Анимации» → «Части»: the five numbers every part has in every state, and what each is when untouched. */
const TUNES: { key: keyof PartTune; label: MessageKey; neutral: number; step: number }[] = [
  { key: 'amp', label: 'tune_amp', neutral: 1, step: 0.05 },
  { key: 'tilt', label: 'tune_tilt', neutral: 0, step: DEG },
  { key: 'lag', label: 'tune_lag', neutral: 0, step: 0.05 },
  { key: 'jitter', label: 'tune_jitter', neutral: 0, step: 0.05 },
  { key: 'speed', label: 'tune_speed', neutral: 1, step: 0.05 },
];
const STATE_LABEL: Record<MotionPart, MessageKey> = { idle: 'med_stand', walk: 'med_walk', run: 'med_run', jump: 'med_jump' };

const isOwn = (c: CharacterData) => !!c.customProfile && c.customProfile.id === c.profileId;

/**
 * The character made the Матия's own: a built-in one becomes a copy of it (each motion taken from it),
 * so turning its numbers never changes the built-in.
 */
export function ownCharacter(c: CharacterData): CharacterData {
  if (isOwn(c)) return c;
  const base = resolveProfile(c);
  const from = { from: base.id };
  const own: AnimationProfile = { ...base, id: newId('own_'), name: { ru: `${base.name.ru} (свой)`, en: `${base.name.en} (own)` }, parts: { idle: from, walk: from, run: from, jump: from } };
  return { ...c, profileId: own.id, customProfile: own };
}

/** A motion number of the character, written where the animator reads it (the part's tune, or the profile itself). */
function setNumber(p: AnimationProfile, k: Knob, v: number): AnimationProfile {
  const part = p.parts?.[k.part];
  if (!builtinProfile(part?.from)) return { ...p, [k.key]: v };
  return { ...p, parts: { ...p.parts, [k.part]: { ...part!, tune: { ...part!.tune, [k.key]: v } } } };
}

/** One of a part's five numbers in one state; its untouched value takes the key away. */
export function setPartTune(p: AnimationProfile, part: TunePart, state: MotionPart, key: keyof PartTune, v: number, neutral: number): AnimationProfile {
  const states = { ...p.bodyTune?.[part] };
  const one = { ...states[state] };
  if (Math.abs(v - neutral) < 1e-6) delete one[key];
  else one[key] = v;
  if (Object.keys(one).length) states[state] = one;
  else delete states[state];
  const body = { ...p.bodyTune };
  if (Object.keys(states).length) body[part] = states;
  else delete body[part];
  const next: AnimationProfile = { ...p, bodyTune: body };
  if (!Object.keys(body).length) delete next.bodyTune;
  return next;
}

/**
 * «Анимация» of a part: whether it moves at all (this Матия), and, in a group for each state
 * (Стоит / Идёт / Бежит / Прыжок), the temperament's numbers that move it and the part's own five:
 * «Размах», «Наклон», «Задержка», «Дрожь», «Скорость». Opening a group (or turning one of its
 * numbers) has the Матия on the stage do that, so the change is seen at once.
 */
export function PartMotion(props: { character: CharacterData; partId: BodyPartId; update: CharacterUpdate; onState?(state: MotionPart): void }) {
  const { t, lang } = useI18n();
  const { character, partId, update } = props;
  const part = character.parts[partId];
  const knobs = KNOBS[partId] ?? [];
  const tunePart = (TUNE_PARTS as readonly string[]).includes(partId) ? (partId as TunePart) : null;
  const profile = resolveProfile(character);
  const now = motionParts(profile);
  const fmt = (k: Knob) => (v: number) => (k.unit === 'deg' ? `${Math.round(v / DEG)}°` : k.unit === 'cm' ? `${Math.round(v * 100)} ${t('med_cm')}` : `×${v.toFixed(2)}`);
  const fmtTune = (key: keyof PartTune) => (v: number) =>
    key === 'tilt' ? `${Math.round(v / DEG)}°` : key === 'speed' ? `×${v.toFixed(2)}` : key === 'lag' ? `${(v * LAG_S).toFixed(2)} ${t('med_sec')}` : `${Math.round(v * 100)}%`;
  const own = (fn: (p: AnimationProfile) => AnimationProfile) =>
    update((c) => {
      const o = ownCharacter(c);
      return { ...o, customProfile: fn(o.customProfile!) };
    });
  const set = (k: Knob, v: number) => {
    props.onState?.(k.part);
    own((p) => setNumber(p, k, v));
  };
  const setTune = (state: MotionPart, x: (typeof TUNES)[number], v: number) => {
    props.onState?.(state);
    own((p) => setPartTune(p, tunePart!, state, x.key, v, x.neutral));
  };
  const tuned = knobs.some((k) => profile.parts?.[k.part]?.tune?.[k.key] !== undefined) || (!!tunePart && !!profile.bodyTune?.[tunePart]);
  const sources = [...new Set(knobs.map((k) => profile.parts?.[k.part]?.from).filter((x): x is string => !!builtinProfile(x)))];
  const resetTo = sources.length === 1 ? builtinProfile(sources[0])! : null;
  const reset = () =>
    update((c) => {
      const p = c.customProfile;
      if (!p) return c;
      const parts = { ...p.parts };
      for (const k of knobs) {
        const one = parts[k.part];
        if (!one?.tune) continue;
        const tune = { ...one.tune };
        delete tune[k.key];
        parts[k.part] = { ...one, tune };
      }
      const next: AnimationProfile = { ...p, parts };
      if (tunePart && next.bodyTune?.[tunePart]) {
        const body = { ...next.bodyTune };
        delete body[tunePart];
        next.bodyTune = body;
        if (!Object.keys(body).length) delete next.bodyTune;
      }
      return { ...c, customProfile: next };
    });
  const arms = partId === 'leftArm' || partId === 'rightArm';

  return (
    <div className="stack">
      <Toggle label={t('med_animated')} checked={!part.still} onChange={(v) => update((c) => ({ ...c, parts: { ...c.parts, [partId]: { ...c.parts[partId], still: v ? undefined : true } } }))} />
      {arms && <Toggle label={t('med_leftHanded')} checked={!!profile.leftHanded} onChange={(v) => own((p) => ({ ...p, leftHanded: v || undefined }))} />}
      {tunePart && !part.still && (
        <div className="med-tune">
          {MOTION_PARTS.map((state) => {
            const mine = profile.bodyTune?.[tunePart]?.[state];
            const changed = !!mine && Object.keys(mine).length > 0;
            return (
              <Section key={state} title={t(STATE_LABEL[state])} right={changed ? <span className="med-tune-dot" title={t('med_tuneChanged')} aria-label={t('med_tuneChanged')} /> : undefined} onToggle={(open) => open && props.onState?.(state)}>
                <div className="stack-sm">
                  {knobs
                    .filter((k) => k.part === state)
                    .map((k) => (
                      <Slider
                        key={`${k.part}-${k.key}`}
                        label={t(k.label)}
                        value={now[k.part][k.key]}
                        min={k.min}
                        max={k.max}
                        step={(k.max - k.min) / 100}
                        format={fmt(k)}
                        typedScale={k.unit === 'deg' ? 1 / DEG : k.unit === 'cm' ? 100 : undefined}
                        onChange={(v) => set(k, v)}
                      />
                    ))}
                  {TUNES.filter((x) => !(x.key === 'speed' && tunePart === 'hat')).map((x) => (
                    <Slider
                      key={x.key}
                      label={t(x.label)}
                      value={mine?.[x.key] ?? x.neutral}
                      min={PART_TUNE[x.key].min}
                      max={PART_TUNE[x.key].max}
                      step={x.step}
                      format={fmtTune(x.key)}
                      typedScale={x.key === 'lag' ? LAG_S : x.key === 'tilt' ? 1 / DEG : undefined}
                      onChange={(v) => setTune(state, x, v)}
                    />
                  ))}
                </div>
              </Section>
            );
          })}
        </div>
      )}
      {tuned && (
        <button type="button" className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={reset}>
          {resetTo ? t('med_resetTo', { name: resetTo.name[lang] }) : t('med_resetPart')}
        </button>
      )}
    </div>
  );
}
