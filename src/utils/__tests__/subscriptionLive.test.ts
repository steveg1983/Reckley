import { describe, it, expect } from 'vitest';
import { isAppTrial, isLiveSubscription, trialDaysLeft, TRIAL_DAYS } from '../subscriptionLive';

/**
 * The sign-up trial (owner, 29 Nov 2026): thirty days of Pro, no card. It is a
 * row nothing ends, so its end date is what decides whether it still counts.
 */
const NOW = new Date('2026-12-01T12:00:00Z');
const inDays = (days: number): string => new Date(NOW.getTime() + days * 86_400_000).toISOString();

const appTrial = (trialEnd: string | null) => ({ status: 'trialing', stripeSubscriptionId: null, trialEnd });

describe('whether a subscription row still carries its plan', () => {
  it('the trial is thirty days', () => {
    expect(TRIAL_DAYS).toBe(30);
  });

  it('a sign-up trial counts until its end date and not after', () => {
    expect(isLiveSubscription(appTrial(inDays(12)), NOW)).toBe(true);
    expect(isLiveSubscription(appTrial(inDays(-1)), NOW)).toBe(false);
    // The end instant itself is over.
    expect(isLiveSubscription(appTrial(NOW.toISOString()), NOW)).toBe(false);
  });

  it('a sign-up trial with no end date gives nothing away', () => {
    expect(isLiveSubscription(appTrial(null), NOW)).toBe(false);
    expect(isLiveSubscription(appTrial('not a date'), NOW)).toBe(false);
  });

  it("a trial Stripe runs is Stripe's to end: its status is trusted past the date", () => {
    const stripeTrial = { status: 'trialing', stripeSubscriptionId: 'sub_123', trialEnd: inDays(-3) };
    expect(isAppTrial(stripeTrial)).toBe(false);
    expect(isLiveSubscription(stripeTrial, NOW)).toBe(true);
  });

  it('a bought plan counts while active or being retried, and not once ended', () => {
    const bought = (status: string) => ({ status, stripeSubscriptionId: 'sub_123', trialEnd: null });
    expect(isLiveSubscription(bought('active'), NOW)).toBe(true);
    expect(isLiveSubscription(bought('past_due'), NOW)).toBe(true);
    expect(isLiveSubscription(bought('cancelled'), NOW)).toBe(false);
    expect(isLiveSubscription(bought('incomplete'), NOW)).toBe(false);
  });

  it('a complimentary plan (active, no Stripe subscription) is not a trial and counts', () => {
    const comped = { status: 'active', stripeSubscriptionId: null, trialEnd: null };
    expect(isAppTrial(comped)).toBe(false);
    expect(isLiveSubscription(comped, NOW)).toBe(true);
  });

  it('counts the days left, a part-day as a day, and never below zero', () => {
    expect(trialDaysLeft(inDays(30), NOW)).toBe(30);
    expect(trialDaysLeft(inDays(0.25), NOW)).toBe(1);
    expect(trialDaysLeft(inDays(-4), NOW)).toBe(0);
    expect(trialDaysLeft(null, NOW)).toBe(0);
  });
});
