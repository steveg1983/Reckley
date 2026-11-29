/**
 * THE PLANS DESK'S DECISIONS (owner, 29 Nov 2026: "a little program just like
 * the licence program"). The desk writes the one record the whole app reads a
 * plan from, so what it may do is stated here, case by case.
 */

import { describe, it, expect } from 'vitest';
import { changeFor, describePlan, labelFor, parseDays, DAY_MS, type PlanRow } from '../../scripts/plans-core.mjs';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const inDays = (days: number): string => new Date(NOW + days * DAY_MS).toISOString();

const row = (overrides: Partial<PlanRow>): PlanRow => ({
  tier: 'pro',
  status: 'active',
  stripe_subscription_id: null,
  trial_end: null,
  ...overrides,
});

const complimentary = row({});
const trial = row({ status: 'trialing', trial_end: inDays(12) });
const trialOver = row({ status: 'trialing', trial_end: inDays(-2) });
const bought = row({ tier: 'premium', stripe_subscription_id: 'sub_1' });
const boughtEnded = row({ status: 'cancelled', stripe_subscription_id: 'sub_1' });

describe('how a record is held', () => {
  it('names each kind', () => {
    expect(describePlan(null, NOW).kind).toBe('none');
    expect(describePlan(complimentary, NOW).kind).toBe('complimentary');
    expect(describePlan(trial, NOW)).toMatchObject({ kind: 'trial', daysLeft: 12 });
    expect(describePlan(trialOver, NOW).kind).toBe('trial_ended');
    expect(describePlan(row({ status: 'trialing', trial_end: null }), NOW).kind).toBe('trial_ended');
    expect(describePlan(bought, NOW).kind).toBe('bought');
    expect(describePlan(boughtEnded, NOW).kind).toBe('ended');
  });

  it('says it in words a person reads', () => {
    expect(labelFor(describePlan(null, NOW))).toBe('No plan');
    expect(labelFor(describePlan(complimentary, NOW))).toBe('Pro, complimentary');
    expect(labelFor(describePlan(trial, NOW))).toBe('Pro trial, 12 days left');
    expect(labelFor(describePlan(row({ status: 'trialing', trial_end: inDays(0.5) }), NOW))).toBe('Pro trial, 1 day left');
    expect(labelFor(describePlan(bought, NOW))).toBe('Premium, paid through Stripe');
  });
});

describe('giving a complimentary plan', () => {
  it('writes Pro, active, with no Stripe subscription and no end date', () => {
    for (const from of [null, trial, trialOver, boughtEnded]) {
      const change = changeFor('grant', from, NOW);
      expect(change.write).toMatchObject({
        tier: 'pro',
        status: 'active',
        stripe_subscription_id: null,
        trial_start: null,
        trial_end: null,
      });
      // What it writes reads back as what was meant.
      expect(describePlan({ tier: 'pro', status: 'active', stripe_subscription_id: null, trial_end: null }, NOW).kind).toBe('complimentary');
    }
  });

  it('refuses an account that already has one', () => {
    expect(() => changeFor('grant', complimentary, NOW)).toThrow(/already holds a complimentary plan/);
  });
});

describe('setting a trial', () => {
  it('writes a Pro trial ending that many days from now', () => {
    const change = changeFor('trial', null, NOW, '45');
    expect(change.write).toMatchObject({ tier: 'pro', status: 'trialing', trial_end: inDays(45) });
  });

  it('wants a whole number of days from 1 to 365', () => {
    expect(parseDays('30')).toBe(30);
    for (const bad of ['', '0', '366', '2.5', '-3', 'a month', null]) {
      expect(() => parseDays(bad)).toThrow(/whole number of days/);
    }
  });
});

describe('removing a plan', () => {
  it('removes what the desk or the sign-up gave', () => {
    expect(changeFor('remove', complimentary, NOW)).toEqual({ remove: true });
    expect(changeFor('remove', trial, NOW)).toEqual({ remove: true });
    expect(changeFor('remove', trialOver, NOW)).toEqual({ remove: true });
  });

  it('has nothing to remove from an account with no plan', () => {
    expect(() => changeFor('remove', null, NOW)).toThrow(/nothing to remove/);
  });

  it('leaves the history of a bought plan alone', () => {
    expect(() => changeFor('remove', boughtEnded, NOW)).toThrow(/leaves it alone/);
  });
});

describe('a plan being paid for belongs to Stripe', () => {
  it('is refused every action, in words that say where to go', () => {
    expect(() => changeFor('grant', bought, NOW)).toThrow(/Stripe/);
    expect(() => changeFor('trial', bought, NOW, '30')).toThrow(/Stripe/);
    expect(() => changeFor('remove', bought, NOW)).toThrow(/Stripe/);
  });
});

describe('anything else', () => {
  it('is not an action', () => {
    expect(() => changeFor('delete-everything', complimentary, NOW)).toThrow(/does not know that action/);
  });
});
