/**
 * «Расширение памяти»: an account's free storage limit (STORAGE_QUOTA_BYTES) grows by steps bought one
 * after another. Each step costs more than the one before, there is a hard ceiling, and one order takes
 * a few steps in a row with a discount for taking more. The offer (ui/support/legalTexts.ts) prints its
 * price list from here, so the text and what the server charges never part.
 */

/** What one step adds, MB. */
export const STORAGE_STEP_MB = 100;
/** How many steps an account can ever buy: past this, no money buys more. */
export const STORAGE_MAX_STEPS = 16;
/** How many steps one order may take. */
export const STORAGE_MAX_PER_ORDER = 5;
/** The first step's price, ₽; each next one costs STORAGE_GROWTH times more, rounded to STORAGE_PRICE_ROUND. */
const FIRST_PRICE = 100;
const STORAGE_GROWTH = 1.5;
const STORAGE_PRICE_ROUND = 50;
/** The discount on an order of n steps (index n), percent. */
export const STORAGE_DISCOUNTS: readonly number[] = [0, 0, 5, 10, 15, 20];
/** A discounted total is rounded down to this many roubles. */
const DISCOUNT_ROUND = 10;

/** The price of step k (1-based), ₽. */
export function storageStepPrice(k: number): number {
  if (!Number.isInteger(k) || k < 1 || k > STORAGE_MAX_STEPS) throw new RangeError(`no storage step ${k}`);
  return Math.round((FIRST_PRICE * STORAGE_GROWTH ** (k - 1)) / STORAGE_PRICE_ROUND) * STORAGE_PRICE_ROUND;
}

export interface StorageOrderPrice {
  /** The steps the order buys, 1-based, in order. */
  steps: number[];
  /** Their prices before the discount, ₽. */
  full: number;
  discountPercent: number;
  /** What is paid, ₽. */
  total: number;
}

/**
 * An order of `count` steps for an account that has bought `owned` already: always the next ones.
 * Null when the order is not allowed (too many at once, past the ceiling, nothing to buy).
 */
export function storageOrderPrice(owned: number, count: number): StorageOrderPrice | null {
  if (!Number.isInteger(owned) || !Number.isInteger(count) || owned < 0 || count < 1) return null;
  if (count > STORAGE_MAX_PER_ORDER || owned + count > STORAGE_MAX_STEPS) return null;
  const steps = Array.from({ length: count }, (_, i) => owned + i + 1);
  const full = steps.reduce((sum, k) => sum + storageStepPrice(k), 0);
  const discountPercent = STORAGE_DISCOUNTS[count] ?? 0;
  const total = discountPercent ? Math.floor((full * (100 - discountPercent)) / 100 / DISCOUNT_ROUND) * DISCOUNT_ROUND : full;
  return { steps, full, discountPercent, total };
}
