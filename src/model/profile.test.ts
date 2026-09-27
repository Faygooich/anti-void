import { describe, expect, it } from 'vitest';
import { emptyProfile, profileSchema, readProfile } from './profile';

describe('profile', () => {
  it('fills what is missing and cleans the text', () => {
    expect(readProfile(null)).toEqual(emptyProfile());
    expect(readProfile({ status: 42 })).toEqual(emptyProfile());
    const p = profileSchema.parse({ displayName: '  Фай  \n гуч ', status: 'делаю\nсад', about: 'раз\r\n\r\n\r\n\r\nдва  \nтри' });
    expect(p).toEqual({ displayName: 'Фай гуч', status: 'делаю сад', about: 'раз\n\nдва\nтри' });
  });

  it('cuts to the limits', () => {
    const p = profileSchema.parse({ status: 'а'.repeat(100), about: 'б'.repeat(1500) });
    expect(p.status).toHaveLength(80);
    expect(p.about).toHaveLength(1000);
    expect(profileSchema.safeParse({ about: 'б'.repeat(2001) }).success).toBe(false);
  });
});
