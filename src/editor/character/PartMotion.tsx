import { useI18n, type MessageKey } from '../../i18n';
import { builtinProfile, motionParts } from '../../model/profileParts';
import { resolveProfile } from '../../model/profiles';
import type { AnimationProfile, BodyPartId, CharacterData, MotionPart, PartNumber } from '../../types/character';
import { Slider, Toggle } from '../../ui/primitives/controls';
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
  { part: 'walk', key: 'armSwing', label: 'knob_armWalk', min: 0, max: 60 * DEG, unit: 'deg' },
  { part: 'run', key: 'armSwing', label: 'knob_armRun', min: 0, max: 60 * DEG, unit: 'deg' },
  { part: 'idle', key: 'armSpread', label: 'knob_armSpread', min: -10 * DEG, max: 20 * DEG, unit: 'deg' },
];
const leg: Knob[] = [
  { part: 'walk', key: 'stepRate', label: 'knob_stepWalk', min: 0.5, max: 2, unit: 'x' },
  { part: 'run', key: 'stepRate', label: 'knob_stepRun', min: 0.5, max: 2, unit: 'x' },
];
/** What each part's card turns. The headwear and the tail follow the others: only on or off. */
const KNOBS: Partial<Record<BodyPartId, Knob[]>> = {
  leftArm: arm,
  rightArm: arm,
  leftLeg: leg,
  rightLeg: leg,
  head: [
    { part: 'idle', key: 'headMotion', label: 'knob_headIdle', min: 0, max: 12 * DEG, unit: 'deg' },
    { part: 'walk', key: 'headMotion', label: 'knob_headWalk', min: 0, max: 12 * DEG, unit: 'deg' },
  ],
  torso: [
    { part: 'walk', key: 'bodySway', label: 'knob_bodySway', min: 0, max: 10 * DEG, unit: 'deg' },
    { part: 'walk', key: 'bounce', label: 'knob_bounce', min: 0, max: 0.12, unit: 'cm' },
    { part: 'run', key: 'lean', label: 'knob_lean', min: -10 * DEG, max: 10 * DEG, unit: 'deg' },
  ],
};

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

/**
 * «Как двигается» of a part: whether it moves at all (this Матия), and the numbers of the character
 * that move it.
 */
export function PartMotion(props: { character: CharacterData; partId: BodyPartId; update: CharacterUpdate }) {
  const { t, lang } = useI18n();
  const { character, partId, update } = props;
  const part = character.parts[partId];
  const knobs = KNOBS[partId] ?? [];
  const profile = resolveProfile(character);
  const now = motionParts(profile);
  const fmt = (k: Knob) => (v: number) => (k.unit === 'deg' ? `${Math.round(v / DEG)}°` : k.unit === 'cm' ? `${Math.round(v * 100)} ${t('med_cm')}` : `×${v.toFixed(2)}`);
  const set = (k: Knob, v: number) =>
    update((c) => {
      const own = ownCharacter(c);
      return { ...own, customProfile: setNumber(own.customProfile!, k, v) };
    });
  const tuned = knobs.some((k) => profile.parts?.[k.part]?.tune?.[k.key] !== undefined);
  const sources = [...new Set(knobs.map((k) => profile.parts?.[k.part]?.from).filter((x): x is string => !!builtinProfile(x)))];
  const resetTo = sources.length === 1 ? builtinProfile(sources[0])! : null;
  const reset = () =>
    update((c) => {
      const p = c.customProfile;
      if (!p?.parts) return c;
      const parts = { ...p.parts };
      for (const k of knobs) {
        const one = parts[k.part];
        if (!one?.tune) continue;
        const tune = { ...one.tune };
        delete tune[k.key];
        parts[k.part] = { ...one, tune };
      }
      return { ...c, customProfile: { ...p, parts } };
    });
  const arms = partId === 'leftArm' || partId === 'rightArm';

  return (
    <div className="stack">
      <Toggle label={t('med_animated')} checked={!part.still} onChange={(v) => update((c) => ({ ...c, parts: { ...c.parts, [partId]: { ...c.parts[partId], still: v ? undefined : true } } }))} />
      {knobs.map((k) => (
        <Slider key={`${k.part}-${k.key}`} label={t(k.label)} value={now[k.part][k.key]} min={k.min} max={k.max} step={(k.max - k.min) / 100} format={fmt(k)} onChange={(v) => set(k, v)} />
      ))}
      {arms && (
        <Toggle
          label={t('med_leftHanded')}
          checked={!!profile.leftHanded}
          onChange={(v) =>
            update((c) => {
              const own = ownCharacter(c);
              return { ...own, customProfile: { ...own.customProfile!, leftHanded: v || undefined } };
            })
          }
        />
      )}
      {tuned && resetTo && (
        <button type="button" className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={reset}>
          {t('med_resetTo', { name: resetTo.name[lang] })}
        </button>
      )}
    </div>
  );
}
