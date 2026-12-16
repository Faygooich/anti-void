import { describe, expect, it } from 'vitest';
import { STORAGE_MAX_PER_ORDER, STORAGE_MAX_STEPS, storageOrderPrice, storageStepPrice } from './storagePlan';

describe('storage plan', () => {
  it('prices the steps as agreed: ×1.5 from 100 ₽, rounded to 50', () => {
    const prices = Array.from({ length: STORAGE_MAX_STEPS }, (_, i) => storageStepPrice(i + 1));
    expect(prices).toEqual([100, 150, 250, 350, 500, 750, 1150, 1700, 2550, 3850, 5750, 8650, 12950, 19450, 29200, 43800]);
  });

  it('has no step past the ceiling', () => {
    expect(() => storageStepPrice(0)).toThrow();
    expect(() => storageStepPrice(STORAGE_MAX_STEPS + 1)).toThrow();
  });

  it('discounts an order by its size and rounds down to 10 ₽', () => {
    expect(storageOrderPrice(0, 1)).toEqual({ steps: [1], full: 100, discountPercent: 0, total: 100 });
    expect(storageOrderPrice(0, 2)?.total).toBe(230);
    expect(storageOrderPrice(0, 3)?.total).toBe(450);
    expect(storageOrderPrice(0, 4)?.total).toBe(720);
    expect(storageOrderPrice(0, 5)?.total).toBe(1080);
    expect(storageOrderPrice(2, 3)).toEqual({ steps: [3, 4, 5], full: 1100, discountPercent: 10, total: 990 });
    expect(storageOrderPrice(11, 5)?.total).toBe(91240);
  });

  it('refuses orders that are too big or go past the ceiling', () => {
    expect(storageOrderPrice(0, STORAGE_MAX_PER_ORDER + 1)).toBeNull();
    expect(storageOrderPrice(14, 3)).toBeNull();
    expect(storageOrderPrice(STORAGE_MAX_STEPS, 1)).toBeNull();
    expect(storageOrderPrice(0, 0)).toBeNull();
    expect(storageOrderPrice(-1, 1)).toBeNull();
  });

  it('never makes a bigger order cheaper than a smaller one', () => {
    for (let owned = 0; owned < STORAGE_MAX_STEPS; owned++)
      for (let n = 2; n <= STORAGE_MAX_PER_ORDER && owned + n <= STORAGE_MAX_STEPS; n++)
        expect(storageOrderPrice(owned, n)!.total).toBeGreaterThan(storageOrderPrice(owned, n - 1)!.total);
  });
});
