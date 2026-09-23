import { describe, expect, it } from 'vitest';
import { countMatias, MATIA_RU } from '../i18n/matia';
import { en } from '../i18n/en';
import { ru } from '../i18n/ru';
import { createDefaultCharacter } from '../model/character';
import { characterSchema } from '../model/schemas';
import { BUILTIN_PROFILES } from '../model/profiles';
import { animationProfileSchema } from '../model/schemas';
import { Spring } from '../ui/motion/spring';
import { cameraSpring, MOTION_LIMITS, softSpring } from '../ui/motion/tokens';
import { sha256Hex, sha256Js } from './hash';
import { normalizeHandle, suggestHandle } from '../model/handle';

describe('subspace @ids', () => {
  it('accept what people actually type, Telegram-style', () => {
    expect(normalizeHandle(' @My_Room ')).toBe('my_room');
    expect(normalizeHandle('abc')).toBeNull(); // too short
    expect(normalizeHandle('1room')).toBeNull(); // must start with a letter
    expect(normalizeHandle('комната')).toBeNull();
    expect(normalizeHandle('a'.repeat(33))).toBeNull();
  });

  it('suggest readable, free defaults', () => {
    expect(suggestHandle('Комната Матии')).toBe('komnata_matii');
    expect(suggestHandle('ы')).toBe('y_room');
    expect(suggestHandle('room', (h) => h === 'room')).toBe('room_2');
    for (const name of ['', '!!!', '123', 'Очень длинное название комнаты для проверки']) expect(normalizeHandle(suggestHandle(name))).not.toBeNull();
  });
});

describe('Матия in Russian', () => {
  it('declines the singular as specified', () => {
    expect(MATIA_RU.singular).toEqual({ nom: 'Матия', gen: 'Матии', dat: 'Матии', acc: 'Матию', ins: 'Матией', prep: 'Матии' });
    expect(MATIA_RU.plural).toEqual({ nom: 'Матии', gen: 'Матий', dat: 'Матиям', acc: 'Матий', ins: 'Матиями', prep: 'Матиях' });
  });

  it('counts with the right plural form', () => {
    expect(countMatias(1, 'ru')).toBe('1 Матия');
    expect(countMatias(3, 'ru')).toBe('3 Матии');
    expect(countMatias(5, 'ru')).toBe('5 Матий');
    expect(countMatias(12, 'ru')).toBe('12 Матий');
    expect(countMatias(21, 'ru')).toBe('21 Матия');
    expect(countMatias(2, 'en')).toBe('2 Matias');
  });

  it('keeps the brief’s phrases in the UI dictionary', () => {
    expect(ru.createMatia).toBe('Создать Матию');
    expect(ru.loadMatia).toBe('Загрузить Матию');
    expect(ru.editMatia).toBe('Редактор Матии');
    expect(ru.noMatia).toBe('Нет Матии');
    expect(ru.aboutMatia).toBe('Рассказать о Матии');
    expect(Object.keys(en).sort()).toEqual(Object.keys(ru).sort());
  });
});

describe('data model', () => {
  it('the default Матия and every built-in temperament pass validation', () => {
    expect(characterSchema.safeParse(createDefaultCharacter('Матия')).success).toBe(true);
    for (const p of BUILTIN_PROFILES) expect(animationProfileSchema.safeParse(p).success).toBe(true);
  });
});

describe('hashing', () => {
  it('pure-JS SHA-256 (for plain-http LAN pages) matches WebCrypto', async () => {
    for (const len of [0, 3, 55, 56, 64, 1000]) {
      const data = new Uint8Array(len).map((_, i) => (i * 31 + 7) % 256);
      const hex = [...sha256Js(data)].map((b) => b.toString(16).padStart(2, '0')).join('');
      expect(hex).toBe(await sha256Hex(data));
    }
  });
});

describe('motion', () => {
  const overshoot = (token: typeof softSpring) => {
    const s = new Spring(0, token);
    s.target = 1;
    let max = 0;
    for (let i = 0; i < 600; i++) max = Math.max(max, s.update(1 / 60));
    return { max, settled: s.value };
  };

  it('softSpring bounces gently: a little overshoot, never rubbery', () => {
    const { max, settled } = overshoot(softSpring);
    expect(max).toBeGreaterThan(1);
    expect(max - 1).toBeLessThan(MOTION_LIMITS.maxOvershoot);
    expect(settled).toBeCloseTo(1, 3);
  });

  it('the camera spring barely overshoots at all', () => {
    expect(overshoot(cameraSpring).max - 1).toBeLessThan(0.01);
  });
});
