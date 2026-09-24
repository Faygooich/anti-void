import { EMOTES } from '../../../src/game/character/emotes';
import type { Anchor, EmoteClip } from '../../../src/game/character/keyed/clip';
import { EMOTE_NAMES } from '../../../src/model/emotes';
import type { AnimationProfile, CodeEmoteId, EmoteId } from '../../../src/types/character';
import { CODE_EMOTE_IDS, CODE_MOTION_STYLE_IDS } from '../../../src/types/character';
import type { Channel } from './clipEdit';

type NumKey = {
  [K in keyof AnimationProfile]-?: AnimationProfile[K] extends number ? K : never;
}[keyof AnimationProfile];

/** The numbers of a temperament: slider range (typing can go further, up to the schema's limits). */
export const PROFILE_FIELDS: readonly { key: NumKey; label: string; hint: string; min: number; max: number; hardMin: number; hardMax: number; step: number }[] = [
  { key: 'amplitude', label: 'Амплитуда', hint: 'общий размах всех движений', min: 0, max: 2.5, hardMin: 0, hardMax: 5, step: 0.01 },
  { key: 'idleSpeed', label: 'Скорость idle', hint: 'темп дыхания и покачиваний стоя', min: 0, max: 3, hardMin: 0, hardMax: 10, step: 0.01 },
  { key: 'walkSpeed', label: 'Скорость ходьбы', hint: 'множитель скорости перемещения', min: 0.3, max: 2, hardMin: 0.1, hardMax: 5, step: 0.01 },
  { key: 'stepRate', label: 'Частота шагов', hint: 'множитель частоты шага', min: 0.3, max: 2.5, hardMin: 0.1, hardMax: 5, step: 0.01 },
  { key: 'armSwing', label: 'Мах руками', hint: 'рад, при ходьбе', min: 0, max: 1.5, hardMin: 0, hardMax: 3, step: 0.01 },
  { key: 'armSpread', label: 'Руки в стороны', hint: 'рад, в покое', min: -0.3, max: 0.6, hardMin: -1, hardMax: 2, step: 0.005 },
  { key: 'headMotion', label: 'Движение головы', hint: 'рад, кивки и наклоны', min: 0, max: 0.4, hardMin: 0, hardMax: 2, step: 0.005 },
  { key: 'bodySway', label: 'Покачивание тела', hint: 'рад', min: 0, max: 0.4, hardMin: 0, hardMax: 2, step: 0.005 },
  { key: 'bounce', label: 'Подпрыгивание', hint: 'м за шаг', min: 0, max: 0.3, hardMin: 0, hardMax: 1, step: 0.001 },
  { key: 'lean', label: 'Наклон вперёд', hint: 'рад, в движении', min: -0.3, max: 0.4, hardMin: -1, hardMax: 1, step: 0.005 },
  { key: 'jitter', label: 'Дёрганость', hint: 'нервная дрожь, 0..1', min: 0, max: 1, hardMin: 0, hardMax: 1, step: 0.01 },
  { key: 'inertia', label: 'Инерция', hint: 'как долго качается после остановки', min: 0, max: 1, hardMin: 0, hardMax: 1, step: 0.01 },
  { key: 'idleEmoteChance', label: 'Случайные жесты', hint: 'шанс в секунду стоя', min: 0, max: 0.3, hardMin: 0, hardMax: 1, step: 0.005 },
];

export const TUNING_FIELDS = [
  { key: 'speed', label: 'Скорость', hint: '2 = вдвое быстрее и короче', min: 0.25, max: 3, step: 0.01, def: 1 },
  { key: 'amp', label: 'Сила', hint: 'насколько далеко от исходной позы', min: 0, max: 2, step: 0.01, def: 1 },
] as const;

/** An emote's name: its keyframed clip's, or the code emote's. */
export const emoteName = (id: string, clips: readonly EmoteClip[] = []): string =>
  clips.find((c) => c.id === id)?.name.ru ?? EMOTE_NAMES[id as EmoteId]?.ru ?? id;

/** Temperaments whose emotes (keys 1–4) or idle gags include `id`. */
export function emoteOwners(profiles: readonly AnimationProfile[], id: EmoteId): AnimationProfile[] {
  return profiles.filter((p) => p.emotes.includes(id) || p.idleGags?.includes(id));
}

/** Emotes grouped by the first temperament that has them, in the order of the profile list. */
export function emoteGroups(profiles: readonly AnimationProfile[], clips: readonly EmoteClip[]): { title: string; ids: EmoteId[] }[] {
  const seen = new Set<EmoteId>();
  const groups: { title: string; ids: EmoteId[] }[] = [];
  const all = [...CODE_EMOTE_IDS, ...clips.map((c) => c.id as EmoteId).filter((id) => !(CODE_EMOTE_IDS as readonly string[]).includes(id))] as EmoteId[];
  for (const p of profiles) {
    const ids = [...p.emotes, ...(p.idleGags ?? [])].filter((id) => !seen.has(id));
    ids.forEach((id) => seen.add(id));
    if (ids.length) groups.push({ title: p.name.ru, ids });
  }
  const rest = all.filter((id) => !seen.has(id));
  if (rest.length) groups.push({ title: 'Без темперамента', ids: rest });
  return groups;
}

export const isCodeEmote = (id: string): id is CodeEmoteId => id in EMOTES;
export const codeEmote = (id: CodeEmoteId) => EMOTES[id];

// ─── Keyframe channels ───────────────────────────────────────────────────────────────────────

/** Russian names of the channels, with a hint of the unit. */
export const CHANNEL_LABEL: Record<Channel, string> = {
  armL: 'Рука Л',
  armR: 'Рука П',
  legL: 'Нога Л',
  legR: 'Нога П',
  bodyY: 'Подъём тела, м',
  bodyRot: 'Наклон тела',
  squash: 'Сжатие',
  headRot: 'Наклон головы',
  headY: 'Подъём головы',
  tail: 'Хвост',
  figureRot: 'Наклон фигуры',
  figureY: 'Высота фигуры',
  figurePivot: 'Ось наклона, м',
  plantLegs: 'Ноги на полу',
  spin: 'Разворот',
  legLTurn: 'Переворот ноги Л',
  legRTurn: 'Переворот ноги П',
  legLX: 'Сдвиг ноги Л',
  legRX: 'Сдвиг ноги П',
  armLLayer: 'Слой руки Л',
  armRLayer: 'Слой руки П',
};

/** Timeline groups, top to bottom. */
export const CHANNEL_GROUPS: readonly { title: string; channels: readonly Channel[] }[] = [
  { title: 'Тело', channels: ['bodyRot', 'bodyY', 'squash'] },
  { title: 'Голова', channels: ['headRot', 'headY'] },
  { title: 'Рука Л', channels: ['armL', 'armLLayer'] },
  { title: 'Рука П', channels: ['armR', 'armRLayer'] },
  { title: 'Нога Л', channels: ['legL', 'legLTurn', 'legLX'] },
  { title: 'Нога П', channels: ['legR', 'legRTurn', 'legRX'] },
  { title: 'Фигура', channels: ['figureRot', 'figureY', 'figurePivot', 'plantLegs', 'spin'] },
  { title: 'Хвост', channels: ['tail'] },
];

/** Slider range and step of a scalar channel's value. */
export const CHANNEL_RANGE: Partial<Record<Channel, { min: number; max: number; step: number }>> = {
  bodyY: { min: -1, max: 1.5, step: 0.005 },
  squash: { min: 0.5, max: 1.5, step: 0.005 },
  headY: { min: -0.2, max: 0.2, step: 0.002 },
  figureY: { min: -2.5, max: 1.5, step: 0.01 },
  figurePivot: { min: 0, max: 2, step: 0.01 },
  plantLegs: { min: 0, max: 1, step: 0.01 },
  spin: { min: -1, max: 1, step: 0.01 },
  legLX: { min: -0.4, max: 0.4, step: 0.002 },
  legRX: { min: -0.4, max: 0.4, step: 0.002 },
  armLLayer: { min: -1, max: 1, step: 1 },
  armRLayer: { min: -1, max: 1, step: 1 },
};
export const ANGLE_RANGE = { min: -Math.PI * 1.5, max: Math.PI * 1.5, step: 0.005 };

export const ANCHOR_LABEL: Record<Anchor, string> = {
  face: 'лицо',
  templeL: 'висок Л',
  templeR: 'висок П',
  headTop: 'макушка',
  backOfHead: 'затылок',
  chest: 'грудь',
  hipL: 'бедро Л',
  hipR: 'бедро П',
  smallOfBack: 'за спиной',
  floorL: 'пол под ногой Л',
  floorR: 'пол под ногой П',
};

export const CURVE_LABEL = { smooth: 'плавно', linear: 'линейно', step: 'скачком', easeIn: 'разгон', easeOut: 'торможение' } as const;

/** A code style's name: the temperament that wears it. */
export function codeStyleName(profiles: readonly AnimationProfile[], id: string): string {
  return profiles.find((p) => p.style === id)?.name.ru ?? id;
}

export const CODE_STYLES: readonly string[] = CODE_MOTION_STYLE_IDS;
