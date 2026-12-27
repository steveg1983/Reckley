import { describe, it, expect, vi, afterEach } from 'vitest';
import StripeService from '../stripeService';

const createJsonResponse = (body: unknown, init?: ResponseInit): Response => {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
    ...init
  });
};

describe('StripeService (deterministic)', () => {
  afterEach(() => {
    StripeService.resetForTesting();
  });

  it('creates checkout sessions using injected dependencies', async () => {
    const fetchSpy = vi.fn(async () =>
      createJsonResponse({ data: { sessionId: 'sess_123', url: 'https://checkout' } })
    );

    StripeService.configure({
      fetch: fetchSpy,
      apiBaseUrl: 'https://api.test',
      locationOrigin: 'https://app.test'
    });

    const result = await StripeService.createCheckoutSession('premium', 'token-abc', 'year');

    expect(result).toEqual({ sessionId: 'sess_123', url: 'https://checkout' });
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.test/api/subscriptions/create-checkout',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          planType: 'premium',
          interval: 'year',
          successUrl: 'https://app.test/subscription?success=true',
          cancelUrl: 'https://app.test/subscription'
        })
      })
    );
  });

  it('parses current subscription responses via injected fetch', async () => {
    const payload = {
      success: true,
      data: {
        hasSubscription: true,
        planType: 'premium',
        status: 'active',
        subscriptionId: 'sub_123',
        customerId: 'cus_456',
        currentPeriodStart: '2025-01-01',
        currentPeriodEnd: '2025-02-01',
        trialEnd: null,
        cancelAtPeriodEnd: false
      }
    };

    const fetchSpy = vi.fn(async () => createJsonResponse(payload));

    StripeService.configure({
      fetch: fetchSpy,
      apiBaseUrl: 'https://api.test'
    });

    const subscription = await StripeService.getCurrentSubscription('token-xyz');

    expect(subscription?.stripeSubscriptionId).toBe('sub_123');
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.test/api/subscriptions/status',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer token-xyz' })
      })
    );
  });

  it('asks for a booked change only when told to, and keeps "not known" apart from "none"', async () => {
    const plan = { hasSubscription: true, planType: 'pro', subscriptionId: 'sub_123', status: 'active' };
    const fetchSpy = vi.fn(async () => createJsonResponse({ success: true, data: { ...plan, scheduledChange: null } }));
    StripeService.configure({ fetch: fetchSpy, apiBaseUrl: 'https://api.test' });

    const none = await StripeService.getCurrentSubscription('token-xyz', { withScheduledChange: true });
    expect(fetchSpy).toHaveBeenCalledWith('https://api.test/api/subscriptions/status?upcoming=true', expect.anything());
    expect(none?.scheduledChange).toBeNull();

    fetchSpy.mockResolvedValueOnce(createJsonResponse({ success: true, data: plan }));
    const unknown = await StripeService.getCurrentSubscription('token-xyz', { withScheduledChange: true });
    expect(unknown?.scheduledChange).toBeUndefined();
  });

  it('returns plan metadata with injected price ids', () => {
    StripeService.configure({
      premiumPriceId: 'price_premium',
      proPriceId: 'price_pro'
    });

    const plans = StripeService.getSubscriptionPlans();
    const premium = plans.find(p => p.name === 'Premium' && p.interval === 'month');
    expect(premium?.stripePriceId).toBe('price_premium');
  });
});

describe('StripeService feature limits', () => {
  afterEach(() => {
    StripeService.resetForTesting();
  });

  it('puts no quota on any plan (owner, 29 Nov 2026)', () => {
    // Free's 5 accounts / 100 transactions a month / 3 budgets / 3 goals were
    // displayed and never enforced, and a monthly cap could never have held a
    // Microsoft Money history. No plan carries a count limit now.
    for (const tier of ['free', 'premium', 'pro'] as const) {
      const limits = StripeService.getFeatureLimits(tier);
      expect([limits.accounts, limits.transactions, limits.budgets, limits.goals]).toEqual([-1, -1, -1, -1]);
    }
  });

  it('offers two paid plans, with bank feeds and the Claude connector on Pro alone', () => {
    const plans = StripeService.getSubscriptionPlans();
    const premium = plans.find((p) => p.tier === 'premium');
    const pro = plans.find((p) => p.tier === 'pro');

    expect(premium?.price).toBe(5);
    expect(pro?.price).toBe(8);
    expect(premium?.features.some((f) => /bank feeds/i.test(f))).toBe(false);
    expect(pro?.features.some((f) => /bank feeds/i.test(f))).toBe(true);
    expect(premium?.features.some((f) => /claude/i.test(f))).toBe(false);
    expect(pro?.features.some((f) => /claude/i.test(f))).toBe(true);
  });

  it('reports exactly what each plan declares, so the two cannot drift apart', () => {
    const plans = StripeService.getSubscriptionPlans();

    for (const plan of plans) {
      const limits = StripeService.getFeatureLimits(plan.tier);
      expect(limits.accounts).toBe(plan.accounts);
      expect(limits.transactions).toBe(plan.transactions);
      expect(limits.budgets).toBe(plan.budgets);
      expect(limits.goals).toBe(plan.goals);
    }
  });

  it('gives each plan what it lists, and an account with no plan neither', () => {
    expect(StripeService.hasFeatureAccess('free', 'customReports')).toBe(false);
    expect(StripeService.hasFeatureAccess('premium', 'customReports')).toBe(true);
    expect(StripeService.hasFeatureAccess('pro', 'customReports')).toBe(true);

    // The Claude connector is Pro's (owner, 29 Nov 2026).
    expect(StripeService.hasFeatureAccess('free', 'apiCalls')).toBe(false);
    expect(StripeService.hasFeatureAccess('premium', 'apiCalls')).toBe(false);
    expect(StripeService.hasFeatureAccess('pro', 'apiCalls')).toBe(true);
  });

  it('treats an unlimited allowance as access, not as zero', () => {
    // -1 is the unlimited sentinel; a naive `limit > 0` reads it as "none".
    expect(StripeService.getFeatureLimits('pro').accounts).toBe(-1);
    expect(StripeService.hasFeatureAccess('pro', 'accounts')).toBe(true);
  });

  it('never runs a paid tier out of an unlimited allowance', () => {
    const hugeUsage = 1_000_000;

    expect(StripeService.isWithinLimits('premium', hugeUsage, 'transactions')).toBe(true);
    expect(StripeService.isWithinLimits('pro', hugeUsage, 'accounts')).toBe(true);
  });

});

describe('StripeService — where the API lives', () => {
  afterEach(() => {
    StripeService.resetForTesting();
  });

  it('addresses the API relatively when no base is configured', async () => {
    // The default was 'http://localhost:3000' — a URL meaning "this
    // developer's own machine" in every browser that loaded it, which
    // pointed the whole billing surface at a server the user does not run
    // (measured 28 Aug: zero requests reached the deployment while the
    // owner's Pro plan displayed as Free). A relative path is same-origin
    // in production and proxied in dev.
    const fetchSpy = vi.fn(async () =>
      createJsonResponse({ data: { hasSubscription: false, planType: 'free' } })
    );

    StripeService.configure({ fetch: fetchSpy, apiBaseUrl: '' });
    await StripeService.getCurrentSubscription('token-abc');

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/subscriptions/status',
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer token-abc' }) })
    );
  });

  it('still honours an explicitly configured base', async () => {
    const fetchSpy = vi.fn(async () =>
      createJsonResponse({ data: { hasSubscription: false, planType: 'free' } })
    );

    StripeService.configure({ fetch: fetchSpy, apiBaseUrl: 'https://api.test' });
    await StripeService.getCurrentSubscription('token-abc');

    expect(fetchSpy).toHaveBeenCalledWith('https://api.test/api/subscriptions/status', expect.anything());
  });
});
