import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../src/model/character';
import { backdropOf, GROUP_PHOTO_MAX, PHOTO_ROOM_HANDLE, photoBackdropKey, restPhotoPose, type PhotoBackdrop, type PhotoPut } from '../src/model/groupPhoto';
import { moscowMidnight } from '../src/model/season';
import { createEmptySubspace } from '../src/model/subspace';
import { AppDatabase } from './db';
import { GroupPhoto, PhotoError } from './groupPhoto';

const OPEN = moscowMidnight('2027-01-01') + 3600_000;

async function setup(now = OPEN) {
  const db = new AppDatabase(':memory:');
  const clock = { t: now };
  const owner = (await db.createUser('garret', 'secret-pass'))!;
  db.createSubspace(owner.id, PHOTO_ROOM_HANDLE, createEmptySubspace('Новый год'));
  const photo = new GroupPhoto(db, () => null, () => clock.t);
  /** A player with a Матия and (unless `badge` is false) the badge «2027». */
  const player = async (name: string, badge = true) => {
    const u = (await db.createUser(name, 'secret-pass'))!;
    const m = createDefaultCharacter('Мотя');
    db.saveMatia(u.id, m);
    if (badge) db.grantBadge(u.id, 'ny2027', 'event', true);
    return { id: u.id, matia: m.id };
  };
  const put = (who: { matia: string }, over: Partial<PhotoPut> = {}): PhotoPut => ({ characterId: who.matia, x: 0, z: 0, facing: 1, pose: restPhotoPose(), baseVersion: null, ...over });
  return { db, clock, photo, player, put };
}

const refused = (fn: () => unknown): string => {
  try {
    fn();
  } catch (err) {
    if (err instanceof PhotoError) return err.code;
    throw err;
  }
  return 'ok';
};

describe('the group photo', () => {
  it('copies the room by itself at the start and lets a badge holder stand on it', async () => {
    const { photo, player, put, db } = await setup();
    const a = await player('alice');
    expect(photo.put(a.id, put(a))).toBe(1);
    const s = photo.state(a.id, null)!;
    expect(s.scene).not.toBeNull();
    expect(s.member).toBe(true);
    expect(s.entries.map((e) => e.username)).toEqual(['alice']);
    expect(photo.state(a.id, s.rev)).toBeNull();
    db.close();
  });

  it('keeps one Матия per player: moving needs the last version, a repeat changes nothing', async () => {
    const { photo, player, put, db } = await setup();
    const a = await player('alice');
    photo.put(a.id, put(a));
    expect(refused(() => photo.put(a.id, put(a, { x: 1 })))).toBe('conflict');
    expect(photo.put(a.id, put(a, { x: 1, baseVersion: 1 }))).toBe(2);
    // the same request again (a retry) answers with the same version
    expect(photo.put(a.id, put(a, { x: 1, baseVersion: 1 }))).toBe(2);
    expect(db.photoEntries()).toHaveLength(1);
    db.close();
  });

  it('never touches another player’s Матия', async () => {
    const { photo, player, put, db } = await setup();
    const a = await player('alice');
    const b = await player('bob');
    photo.put(a.id, put(a, { x: 1 }));
    // bob cannot place alice's Матия, and his own row stays apart
    expect(refused(() => photo.put(b.id, put(a)))).toBe('noMatia');
    photo.put(b.id, put(b, { x: -1 }));
    photo.remove(b.id);
    expect(db.photoEntries().map((e) => [e.username, e.x])).toEqual([['alice', 1]]);
    db.close();
  });

  it('refuses without the badge, off the floor, and past forty', async () => {
    const { photo, player, put, db } = await setup();
    const c = await player('carol', false);
    expect(refused(() => photo.put(c.id, put(c)))).toBe('notMember');
    const a = await player('alice');
    expect(refused(() => photo.put(a.id, put(a, { x: 500 })))).toBe('offFloor');
    for (let i = 0; i < GROUP_PHOTO_MAX; i++) {
      const p = await player(`p${i}`);
      photo.put(p.id, put(p));
    }
    expect(refused(() => photo.put(a.id, put(a)))).toBe('full');
    db.close();
    // forty accounts: their passwords are hashed for real
  }, 60_000);

  it('pulls a pose back into its limits', async () => {
    const { photo, player, db } = await setup();
    const a = await player('alice');
    const { photoPutSchema } = await import('../src/model/groupPhoto');
    const body = photoPutSchema.parse({ characterId: a.matia, x: 0, z: 0, facing: -1, pose: { armR: 99, headRot: -5 }, baseVersion: null });
    photo.put(a.id, body);
    const e = db.photoEntries()[0]!;
    expect(e.pose.armR).toBeCloseTo(1.5 * Math.PI);
    expect(e.pose.headRot).toBeCloseTo(-0.6);
    expect(e.facing).toBe(-1);
    db.close();
  });

  it('is closed before 31.12 and freezes for good at 5.01 00:00', async () => {
    const { photo, player, put, clock, db } = await setup(moscowMidnight('2026-12-30'));
    const a = await player('alice');
    expect(refused(() => photo.put(a.id, put(a)))).toBe('closed');
    clock.t = moscowMidnight('2027-01-04') + 23 * 3600_000;
    photo.put(a.id, put(a, { x: 2 }));
    clock.t = moscowMidnight('2027-01-05');
    const s = photo.state(a.id, null)!;
    expect(s.frozen).toBe(true);
    expect(s.open).toBe(false);
    expect(s.entries.map((e) => e.x)).toEqual([2]);
    expect(refused(() => photo.put(a.id, put(a, { baseVersion: 1 })))).toBe('frozen');
    expect(refused(() => photo.takeScene())).toBe('frozen');
    // the final picture can be set only now
    photo.setFinalImage('a'.repeat(64));
    expect(photo.state(a.id, null)!.finalImage).toBe('a'.repeat(64));
    // a Матия deleted afterwards stays on the photo
    db.deleteMatia(a.id, a.matia);
    expect(photo.state(a.id, null)!.entries).toHaveLength(1);
    db.close();
  });
});

describe('the admin\'s test placing', () => {
  it('puts a Матия before the opening without the badge, seen by the admin only', async () => {
    const { photo, player, put, db } = await setup(moscowMidnight('2026-12-20'));
    const adm = await player('boss', false);
    const a = await player('alice');
    photo.takeScene();
    expect(refused(() => photo.put(adm.id, put(adm)))).toBe('closed');
    expect(photo.put(adm.id, put(adm), true)).toBe(1);
    const s = photo.state(adm.id, null, true)!;
    expect(s.open && s.member).toBe(true);
    expect(s.entries.map((e) => e.username)).toEqual(['boss']);
    expect(photo.state(a.id, null)!.entries).toEqual([]);
    photo.remove(adm.id, true);
    expect(db.photoEntries()).toHaveLength(0);
    db.close();
  });
});

describe('the editor\'s backdrop', () => {
  const light: PhotoBackdrop['light'] = { ambient: [0.4, 0.4, 0.5], lamps: [{ pos: [0, 2, 0], color: [1, 0.8, 0.5], radius: 4 }], fog: { mode: 0, color: [1, 1, 1], center: [0, 0, 0], near: 0, density: 0 }, snow: 1 };
  const image = 'a'.repeat(64);
  const camera = { pos: { x: 0, y: 1.5, z: 5 }, target: { x: 0, y: 1, z: 0 }, fov: 40 };

  it('is kept only for the copy and camera it was drawn for, and dropped by a new camera', async () => {
    const { photo, db } = await setup();
    photo.tick();
    photo.setCamera(camera);
    const scene = db.photoScene()!;
    expect(refused(() => photo.setBackdrop({ image, key: 'old|null', light }))).toBe('conflict');
    photo.setBackdrop({ image, key: photoBackdropKey(scene), light });
    expect(backdropOf(db.photoScene())?.image).toBe(image);
    expect(db.groupPhotoRows().images).toContain(image);
    photo.setCamera({ ...camera, fov: 50 });
    expect(backdropOf(db.photoScene())).toBeNull();
    db.close();
  });
});

