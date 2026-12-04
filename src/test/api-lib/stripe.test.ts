import { describe, expect, it } from 'vitest';
import Stripe from 'stripe';
import { holdsUnendedSubscription, isMissingInStripe } from '../../../api/_lib/stripe';

/**
 * TWO QUESTIONS CHECKOUT ASKS BEFORE IT TAKES ANYBODY TO PAY (4 Dec 2026).
 * Until they were asked, a paying account pressing "Upgrade" was given a
 * second subscription beside its first, and a customer id left behind by a
 * sandbox proof made every later checkout fail.
 */
describe('holdsUnendedSubscription', () => {
  it('a customer with no subscriptions holds none', () => {
    expect(holdsUnendedSubscription([])).toBe(false);
  });

  it('only ended subscriptions is the same as none', () => {
    expect(holdsUnendedSubscription([{ status: 'canceled' }, { status: 'incomplete_expired' }])).toBe(false);
  });

  it.each(['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete'] as const)(
    'a subscription that is %s is still one Stripe may bill',
    (status) => {
      expect(holdsUnendedSubscription([{ status: 'canceled' }, { status }])).toBe(true);
    }
  );
});

describe('isMissingInStripe', () => {
  it('knows an id Stripe does not hold', () => {
    const error = new Stripe.errors.StripeInvalidRequestError({
      type: 'invalid_request_error',
      code: 'resource_missing',
      message: 'No such customer'
    });
    expect(isMissingInStripe(error)).toBe(true);
  });

  it('is not fooled by another refusal, or by anything else thrown', () => {
    const other = new Stripe.errors.StripeInvalidRequestError({
      type: 'invalid_request_error',
      code: 'parameter_invalid_empty',
      message: 'no'
    });
    expect(isMissingInStripe(other)).toBe(false);
    expect(isMissingInStripe(new Error('No such customer'))).toBe(false);
    expect(isMissingInStripe(null)).toBe(false);
  });
});
