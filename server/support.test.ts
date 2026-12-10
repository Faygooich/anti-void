import { describe, expect, it } from 'vitest';
import { supportOrderSchema } from '../src/model/support';
import { AppDatabase } from './db';
import { paymentMode } from './yookassa';

const drawing = 'a'.repeat(64);

describe('«Поддержать игру» orders', () => {
  it('take only the amounts of the receipt: 50 to 2000 by 50', () => {
    const base = { anon: false, hideAmount: false, sticker: null };
    expect(supportOrderSchema.safeParse({ ...base, amount: 50 }).success).toBe(true);
    expect(supportOrderSchema.safeParse({ ...base, amount: 2000 }).success).toBe(true);
    expect(supportOrderSchema.safeParse({ ...base, amount: 75 }).success).toBe(false);
    expect(supportOrderSchema.safeParse({ ...base, amount: 2050 }).success).toBe(false);
    expect(supportOrderSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
    // A sticker the author gave stands for money that came another way: any whole sum (680, 222), still not for paying.
    expect(supportOrderSchema.safeParse({ ...base, amount: 680, grant: 'sg_x' }).success).toBe(true);
    expect(supportOrderSchema.safeParse({ ...base, amount: 222, grant: 'sg_x' }).success).toBe(true);
    expect(supportOrderSchema.safeParse({ ...base, amount: 680 }).success).toBe(false);
    expect(supportOrderSchema.shape.amount.safeParse(222).success).toBe(true);
    expect(supportOrderSchema.shape.amount.safeParse(22.5).success).toBe(false);
  });

  it('put the sticker on the wall once paid, hiding the nick and the amount when asked', async () => {
    const db = new AppDatabase(':memory:');
    const ann = (await db.createUser('ann', 'secret-pass'))!;
    const bob = (await db.createUser('bob', 'secret-pass'))!;
    const a = db.supportOrderAdd(ann.id, { amount: 300, anon: false, hideAmount: false, sticker: { drawing, style: 'cut', spot: { x: 400, y: 200, rot: -4, scale: 1 }, phone: { x: -120, y: 60, rot: -4, scale: 1, zone: 'top' }, mask: '0f'.repeat(72) } });
    const b = db.supportOrderAdd(bob.id, { amount: 1000, anon: true, hideAmount: true, sticker: { drawing, style: 'paper', spot: { x: -400, y: 300, rot: 3, scale: 1.2 }, phone: { x: 40, y: 70, rot: 3, scale: 1, zone: 'bottom' } } });
    db.supportOrderAdd(bob.id, { amount: 50, anon: false, hideAmount: false, sticker: null });
    // Not paid yet: nothing on the wall, nobody waiting.
    expect(db.supportWall()).toEqual([]);
    expect(db.supportWaiting()).toBe(0);

    expect(db.supportOrderPaid(a)).toBe(true);
    expect(db.supportOrderPaid(a)).toBe(false); // a second notification counts nothing
    db.supportOrderPaid(b);
    const wall = db.supportWall();
    expect(wall.map((s) => [s.nick, s.amount])).toEqual([
      ['ann', 300],
      [null, null],
    ]);
    expect(wall[1]).toMatchObject({ x: -400, y: 300, rot: 3, scale: 1.2, style: 'paper', phone: { x: 40, y: 70, zone: 'bottom' } });
    // The drawn shape comes back for the wall's room; a paper slip has none (its whole square counts).
    expect(wall[0]!.mask).toBe('0f'.repeat(72));
    expect(wall[1]!.mask ?? null).toBeNull();
    expect(db.stickerAssetIds()).toContain(drawing);

    // The author's list: both waiting; the badge given to bob takes him off the waiting.
    expect(db.supportWaiting()).toBe(2);
    expect(db.supportOrders()[0]!.badgeGivenAt).toBeNull();
    db.supportBadgeGiven(bob.id);
    expect(db.supportWaiting()).toBe(1);

    // Staff takes ann's sticker off: off the wall, the order and her badge stay.
    expect(db.supportStickerRemove(a)).toBe(true);
    expect(db.supportWall().map((s) => s.id)).toEqual([b]);
    expect(db.supportOrders().find((o) => o.id === a)?.stickerRemoved).toBe(true);
    db.close();
  });

  it('let the author give a sticker: put on once, without paying, waiting for the badge only when asked', async () => {
    const db = new AppDatabase(':memory:');
    const ann = (await db.createUser('ann', 'secret-pass'))!;
    const bob = (await db.createUser('bob', 'secret-pass'))!;
    const draft = { amount: 50, anon: false, hideAmount: false, sticker: { drawing, style: 'cut' as const, spot: { x: 0, y: 100, rot: 0, scale: 1 }, phone: { x: 0, y: 60, rot: 0, scale: 1, zone: 'top' as const } } };
    const g1 = db.supportGrantAdd(ann.id, 500, false);
    const g2 = db.supportGrantAdd(ann.id, 300, true);
    expect(db.supportGrants(ann.id).map((g) => [g.amount, g.badge])).toEqual([
      [500, false],
      [300, true],
    ]);
    expect(db.supportGrants(bob.id)).toEqual([]);
    // Not bob's, and never without a sticker.
    expect(db.supportGrantUse(g1, bob.id, draft)).toBeNull();
    expect(db.supportGrantUse(g1, ann.id, { ...draft, sticker: null })).toBeNull();

    const o1 = db.supportGrantUse(g1, ann.id, draft)!;
    expect(o1).toBeTruthy();
    expect(db.supportGrantUse(g1, ann.id, draft)).toBeNull(); // once only
    // On the wall with the grant's amount, not the receipt's; not on the badge's waiting list.
    expect(db.supportWall().map((s) => [s.id, s.amount, s.nick])).toEqual([[o1, 500, 'ann']]);
    expect(db.supportWaiting()).toBe(0);

    const o2 = db.supportGrantUse(g2, ann.id, { ...draft, sticker: { ...draft.sticker, spot: { ...draft.sticker.spot, x: 600 } } })!;
    expect(db.supportOrders().find((o) => o.id === o2)).toMatchObject({ amount: 300, badgeGivenAt: null });
    expect(db.supportWaiting()).toBe(1);
    expect(db.supportGrants()).toEqual([]);

    // Taken back before it was used.
    const g3 = db.supportGrantAdd(bob.id, 100, false);
    expect(db.supportGrantRevoke(g3)).toBe(true);
    expect(db.supportGrantUse(g3, bob.id, draft)).toBeNull();
    db.close();
  });

  it('pays for real only with both ЮKassa keys; a demo only by its flag', () => {
    expect(paymentMode({})).toBe('off');
    expect(paymentMode({ SUPPORT_DEMO: '1' })).toBe('demo');
    expect(paymentMode({ YOOKASSA_SHOP_ID: '1', SUPPORT_DEMO: '1' })).toBe('demo');
    expect(paymentMode({ YOOKASSA_SHOP_ID: '1', YOOKASSA_SECRET: 'x' })).toBe('live');
  });
});
