import { describe, expect, it } from 'vitest';
import { emptyProfile, profileAssetIds, profileMatiaIds, profileRoomIds, profileSchema, readProfile } from './profile';

describe('profile', () => {
  it('fills what is missing and cleans the text', () => {
    expect(readProfile(null)).toEqual(emptyProfile());
    expect(readProfile({ status: 42 })).toEqual(emptyProfile());
    const p = profileSchema.parse({ displayName: '  Фай  \n гуч ', status: 'делаю\nсад', about: 'раз\r\n\r\n\r\n\r\nдва  \nтри' });
    expect(p).toMatchObject({ displayName: 'Фай гуч', status: 'делаю сад', about: 'раз\n\nдва\nтри' });
  });

  it('keeps looks in range and lists the files it uses', () => {
    const a = 'a'.repeat(64);
    const p = profileSchema.parse({ avatar: { asset: a, zoom: 9, x: -3 }, frame: { asset: 'b'.repeat(64), scale: 0.2 }, background: { kind: 'image', asset: 'c'.repeat(64), color: '#ABCDEF' }, colors: { text: '#FFFFFF', panelOpacity: 2 } });
    expect(p.avatar).toMatchObject({ zoom: 4, x: -1, shape: 'square' });
    expect(p.frame.scale).toBe(1);
    expect(p.background.color).toBe('#abcdef');
    expect(p.colors).toMatchObject({ text: '#ffffff', accent: null, panelOpacity: 1 });
    expect(profileAssetIds(p)).toEqual([a, 'b'.repeat(64), 'c'.repeat(64)]);
    expect(profileSchema.safeParse({ avatar: { asset: '../etc' } }).success).toBe(false);
    expect(profileSchema.safeParse({ colors: { text: 'red; x' } }).success).toBe(false);
  });

  it('knows its fonts, and their files', () => {
    const f = 'e'.repeat(64);
    const p = profileSchema.parse({ fonts: { name: 'p:press-start-2p', about: `f:${f}` } });
    expect(p.fonts).toEqual({ name: 'p:press-start-2p', caption: 'default', status: 'default', heading: 'default', about: `f:${f}`, buttons: 'default' });
    expect(profileAssetIds(p)).toEqual([f]);
    expect(profileSchema.safeParse({ fonts: { name: 'Comic Sans; }' } }).success).toBe(false);
    expect(profileSchema.safeParse({ fonts: { name: 'f:../x' } }).success).toBe(false);
  });

  it('keeps panel looks in range, with their picture', () => {
    const a = 'd'.repeat(64);
    const p = profileSchema.parse({ panels: { style: 'retro', radius: 99, borderWidth: -2, shadow: 'hard', image: { asset: a, slice: 0, width: 500 } } });
    expect(p.panels).toMatchObject({ style: 'retro', radius: 32, borderWidth: 0, shadow: 'hard', blur: true });
    expect(p.panels.image).toMatchObject({ asset: a, slice: 1, width: 96, repeat: 'stretch', fill: true });
    expect(profileAssetIds(p)).toContain(a);
    expect(profileSchema.safeParse({ panels: { style: 'glass' } }).success).toBe(false);
  });

  it('gives a new profile «Набросок» panels with a 2 px line, saved panels keep theirs', () => {
    expect(profileSchema.parse({}).panels).toMatchObject({ style: 'sketch', borderWidth: 2 });
    expect(profileSchema.parse({ panels: { style: 'modern' } }).panels.borderWidth).toBe(0);
  });

  it('has «О себе» as its first block by default, and keeps blocks tidy', () => {
    expect(profileSchema.parse({}).blocks).toEqual([{ id: 'about', type: 'about' }]);
    const p = profileSchema.parse({
      blocks: [
        { id: 'b1', type: 'rooms', title: 'Мои', rooms: [{ id: 's_one' }, { id: 's_one' }, { id: 's_two', note: 'сад' }] },
        { id: 'b1', type: 'rooms' },
        { id: 'about', type: 'about' },
        { id: 'about2', type: 'about' },
      ],
    });
    expect(p.blocks.map((b) => b.id)).toEqual(['b1', 'about']);
    expect(profileRoomIds(p)).toEqual(['s_one', 's_two']);
    expect(profileSchema.safeParse({ blocks: [{ id: 'x', type: 'rooms', rooms: Array.from({ length: 7 }, (_, i) => ({ id: `s_${i}` })) }] }).success).toBe(false);
    expect(profileSchema.safeParse({ blocks: [{ id: 'x', type: 'rooms', rooms: [{ id: '../x' }] }] }).success).toBe(false);
  });

  it('has a stage of chosen Матии', () => {
    const p = profileSchema.parse({ blocks: [{ id: 'm', type: 'matias', matias: [{ id: 'c_one', note: 'первая' }, { id: 'c_one' }, { id: 'c_two' }] }] });
    expect(profileMatiaIds(p)).toEqual(['c_one', 'c_two']);
    expect(profileSchema.safeParse({ blocks: [{ id: 'm', type: 'matias', matias: Array.from({ length: 9 }, (_, i) => ({ id: `c_${i}` })) }] }).success).toBe(false);
  });

  it('has text and picture blocks, and keeps their pictures', () => {
    const a = 'a'.repeat(64);
    const p = profileSchema.parse({
      blocks: [
        { id: 't', type: 'text', title: 'Правила', text: '**важно**\n\n\n\nи всё', align: 'center' },
        { id: 'i', type: 'images', layout: 'strip', height: 9999, images: [{ asset: a, caption: 'закат' }] },
      ],
    });
    expect(p.blocks[0]).toMatchObject({ type: 'text', text: '**важно**\n\nи всё', align: 'center' });
    expect(p.blocks[1]).toMatchObject({ type: 'images', layout: 'strip', height: 640, fit: 'cover' });
    expect(profileAssetIds(p)).toContain(a);
    expect(profileSchema.safeParse({ blocks: [{ id: 'i', type: 'images', images: Array.from({ length: 7 }, () => ({ asset: a })) }] }).success).toBe(false);
    expect(profileSchema.safeParse({ blocks: [{ id: 't', type: 'text', text: 'я'.repeat(4001) }] }).success).toBe(false);
  });

  it('cuts to the limits', () => {
    const p = profileSchema.parse({ status: 'а'.repeat(100), about: 'б'.repeat(1500) });
    expect(p.status).toHaveLength(80);
    expect(p.about).toHaveLength(1000);
    expect(profileSchema.safeParse({ about: 'б'.repeat(2001) }).success).toBe(false);
  });
});
