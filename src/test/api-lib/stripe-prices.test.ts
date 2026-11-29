/**
 * FOUR PRICES, TWO PLANS (owner, 29 Nov 2026): a month or a year of each. The
 * webhook learns the plan from the price, so a yearly price it could not map
 * would have been filed as the wrong plan or refused.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getPriceIdForTier, getTierForPriceId } from '../../../api/_lib/stripe';

const PRICES: Record<string, string> = {
  STRIPE_PRICE_PREMIUM_MONTHLY: 'price_premium_month',
  STRIPE_PRICE_PRO_MONTHLY: 'price_pro_month',
  STRIPE_PRICE_PREMIUM_YEARLY: 'price_premium_year',
  STRIPE_PRICE_PRO_YEARLY: 'price_pro_year'
};

describe('Stripe prices and the plans they stand for', () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const [name, value] of Object.entries(PRICES)) {
      saved[name] = process.env[name];
      process.env[name] = value;
    }
  });

  afterEach(() => {
    for (const name of Object.keys(PRICES)) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  it('resolves a price for each plan and interval, monthly when none is named', () => {
    expect(getPriceIdForTier('premium')).toBe('price_premium_month');
    expect(getPriceIdForTier('pro', 'month')).toBe('price_pro_month');
    expect(getPriceIdForTier('premium', 'year')).toBe('price_premium_year');
    expect(getPriceIdForTier('pro', 'year')).toBe('price_pro_year');
  });

  it('reads the plan back from any of the four prices', () => {
    expect(getTierForPriceId('price_premium_month')).toBe('premium');
    expect(getTierForPriceId('price_premium_year')).toBe('premium');
    expect(getTierForPriceId('price_pro_month')).toBe('pro');
    expect(getTierForPriceId('price_pro_year')).toBe('pro');
  });

  it('knows no plan for a price it was never given', () => {
    expect(getTierForPriceId('price_something_else')).toBeNull();
  });

  it('never matches an unset price against an empty id', () => {
    delete process.env.STRIPE_PRICE_PRO_YEARLY;
    expect(getTierForPriceId('')).toBeNull();
  });
});
