import Stripe from 'stripe';
import { getRequiredEnv, getOptionalEnv } from './env.js';

let stripe: Stripe | null = null;

/** Lazily-initialised Stripe client (server-only secret key). */
export const getStripe = (): Stripe => {
  if (!stripe) {
    const key = getRequiredEnv('STRIPE_SECRET_KEY');
    stripe = new Stripe(key, {
      // Pin the API version the integration was written against.
      apiVersion: '2025-08-27.basil',
      typescript: true
    });
  }
  return stripe;
};

export type PaidTier = 'premium' | 'pro';
export type BillingInterval = 'month' | 'year';

/**
 * The four prices, one per plan per interval (owner, 29 Nov 2026: £5 and £8 a
 * month, £50 and £80 a year). The yearly pair joined the monthly pair in the
 * same change that put a yearly price on the pricing screen: the screen that
 * stood there before showed a yearly figure while checkout billed monthly.
 */
const PRICE_ENV: Record<PaidTier, Record<BillingInterval, string>> = {
  premium: { month: 'STRIPE_PRICE_PREMIUM_MONTHLY', year: 'STRIPE_PRICE_PREMIUM_YEARLY' },
  pro: { month: 'STRIPE_PRICE_PRO_MONTHLY', year: 'STRIPE_PRICE_PRO_YEARLY' }
};

/**
 * Server-side price configuration. Prices are NEVER trusted from the client —
 * the client sends only a plan type and an interval; the price ID is resolved
 * here.
 */
export const getPriceIdForTier = (tier: PaidTier, interval: BillingInterval = 'month'): string =>
  getRequiredEnv(PRICE_ENV[tier][interval]);

/** Reverse mapping: price ID → the plan and how often it is billed. */
export const getPlanForPriceId = (priceId: string): { tier: PaidTier; interval: BillingInterval } | null => {
  for (const tier of ['premium', 'pro'] as const) {
    for (const interval of ['month', 'year'] as const) {
      const configured = getOptionalEnv(PRICE_ENV[tier][interval]);
      if (configured && configured === priceId) return { tier, interval };
    }
  }
  return null;
};

/** Reverse mapping: price ID → tier, for webhook processing. */
export const getTierForPriceId = (priceId: string): PaidTier | null => getPlanForPriceId(priceId)?.tier ?? null;

/**
 * Stripe's answer for an id it does not hold. The one place this matters is a
 * customer id written by another Stripe account: a sandbox proof leaves its
 * test customer on the users row, and the live key has never heard of it.
 */
export const isMissingInStripe = (error: unknown): boolean =>
  error instanceof Stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing';

const ENDED_IN_STRIPE: ReadonlySet<Stripe.Subscription.Status> = new Set(['canceled', 'incomplete_expired']);

/**
 * Does this customer still hold a subscription Stripe may bill? Everything
 * short of ended counts, a failed payment included: a second Checkout beside
 * any of them is a second subscription, charged as well as the first.
 */
export const holdsUnendedSubscription = (
  subscriptions: ReadonlyArray<{ status: Stripe.Subscription.Status }>
): boolean => subscriptions.some((subscription) => !ENDED_IN_STRIPE.has(subscription.status));

/**
 * Map Stripe subscription status to the database vocabulary.
 * Note: the DB constraint uses British 'cancelled'; Stripe uses 'canceled'.
 */
export const mapStripeStatus = (status: Stripe.Subscription.Status): string => {
  switch (status) {
    case 'canceled':
      return 'cancelled';
    case 'active':
    case 'incomplete':
    case 'incomplete_expired':
    case 'past_due':
    case 'trialing':
    case 'unpaid':
    case 'paused':
      return status;
    default:
      return 'incomplete';
  }
};
